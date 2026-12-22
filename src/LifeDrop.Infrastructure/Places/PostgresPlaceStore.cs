using LifeDrop.Application.Places;
using LifeDrop.Domain.Common;
using Npgsql;
using NpgsqlTypes;

namespace LifeDrop.Infrastructure.Places;

// Every write runs in one transaction with the tenant context set for RLS and appends its audit row in the same
// transaction (plan step 1.23-b). The tree rules (city -> neighbourhood -> street -> alley) are also enforced by a
// database trigger; a violation (SQLSTATE 23514) is reported as InvalidData.
public sealed class PostgresPlaceStore(NpgsqlDataSource dataSource) : IPlaceStore
{
    private const string SelectColumns = """
        p.id, p.parent_id, p.kind, p.name, p.name_ckb, p.name_ar, p.name_en, p.status, p.merged_into,
        (SELECT count(*)::int FROM places c WHERE c.parent_id = p.id AND c.status = 'active' AND c.merged_into IS NULL), p.hide_prices,
        p.province_id, (SELECT pv.name FROM provinces pv WHERE pv.tenant_id = p.tenant_id AND pv.id = p.province_id)
        """;

    public async Task<IReadOnlyList<PlaceDto>> ListAsync(TenantId tenantId, Guid? parentId, string? kind, string? search, bool includeInactive, int limit, Guid? viewerId,
        CancellationToken cancellationToken)
    {
        await using var connection = await dataSource.OpenConnectionAsync(cancellationToken);
        await using var transaction = await BeginTenantTransactionAsync(connection, tenantId, cancellationToken);
        await using var command = new NpgsqlCommand($"""
            SELECT {SelectColumns} FROM places p
            WHERE (@parent::uuid IS NULL OR p.parent_id = @parent)
              AND (@kind::text IS NULL OR p.kind = @kind)
              AND (@all OR (p.status = 'active' AND p.merged_into IS NULL))
              AND (@pattern::text IS NULL OR p.name ILIKE @pattern ESCAPE '\' OR p.name_ckb ILIKE @pattern ESCAPE '\'
                   OR p.name_ar ILIKE @pattern ESCAPE '\' OR p.name_en ILIKE @pattern ESCAPE '\')
              AND (@viewer::uuid IS NULL OR p.kind <> 'city'
                   OR NOT EXISTS (SELECT 1 FROM user_cities uc JOIN places own ON own.tenant_id = uc.tenant_id AND own.id = uc.city_id WHERE uc.user_id = @viewer AND own.province_id IS NOT NULL)
                   OR p.id IN (SELECT uc.city_id FROM user_cities uc WHERE uc.user_id = @viewer)
                   OR p.province_id IN (SELECT own.province_id FROM user_cities uc JOIN places own ON own.tenant_id = uc.tenant_id AND own.id = uc.city_id WHERE uc.user_id = @viewer AND own.province_id IS NOT NULL))
            ORDER BY CASE WHEN p.kind = 'city' THEN {CapitalOrder.Rank("p")} ELSE 5 END, p.name COLLATE "C", p.id
            LIMIT @limit
            """, connection, transaction);
        command.Parameters.Add(new NpgsqlParameter("parent", NpgsqlDbType.Uuid) { Value = (object?)parentId ?? DBNull.Value });
        command.Parameters.Add(new NpgsqlParameter("kind", NpgsqlDbType.Text) { Value = (object?)kind ?? DBNull.Value });
        command.Parameters.AddWithValue("all", includeInactive);
        command.Parameters.Add(new NpgsqlParameter("pattern", NpgsqlDbType.Text) { Value = search is null ? DBNull.Value : "%" + EscapeLike(search) + "%" });
        command.Parameters.AddWithValue("limit", limit);
        command.Parameters.Add(new NpgsqlParameter("viewer", NpgsqlDbType.Uuid) { Value = (object?)viewerId ?? DBNull.Value });
        return await ReadPlacesAsync(command, cancellationToken);
    }

    public async Task<IReadOnlyList<PlaceDto>> ListAllAsync(TenantId tenantId, bool includeInactive, CancellationToken cancellationToken)
    {
        await using var connection = await dataSource.OpenConnectionAsync(cancellationToken);
        await using var transaction = await BeginTenantTransactionAsync(connection, tenantId, cancellationToken);
        await using var command = new NpgsqlCommand($"""
            SELECT {SelectColumns} FROM places p WHERE @all OR (p.status = 'active' AND p.merged_into IS NULL)
            """, connection, transaction);
        command.Parameters.AddWithValue("all", includeInactive);
        return await ReadPlacesAsync(command, cancellationToken);
    }

    public async Task<PlaceResult> CreateAsync(TenantId tenantId, UserId actorId, Guid id, CreatePlaceRequest request, CancellationToken cancellationToken)
    {
        await using var connection = await dataSource.OpenConnectionAsync(cancellationToken);
        await using var transaction = await BeginTenantTransactionAsync(connection, tenantId, cancellationToken);

        if (request.ParentId is { } parentId)
        {
            await using var parent = new NpgsqlCommand("SELECT status, merged_into IS NOT NULL FROM places WHERE id = @id", connection, transaction);
            parent.Parameters.AddWithValue("id", parentId);
            await using var reader = await parent.ExecuteReaderAsync(cancellationToken);
            if (!await reader.ReadAsync(cancellationToken)) return PlaceResult.NotFound;
            if (reader.GetString(0) != "active" || reader.GetBoolean(1)) return PlaceResult.InvalidData;
        }

        if (request.ProvinceId is { } provinceId)
        {
            await using var exists = new NpgsqlCommand("SELECT EXISTS (SELECT 1 FROM provinces WHERE tenant_id = @tenant AND id = @id)", connection, transaction);
            exists.Parameters.AddWithValue("tenant", tenantId.Value);
            exists.Parameters.AddWithValue("id", provinceId);
            if (!(bool)(await exists.ExecuteScalarAsync(cancellationToken))!) return PlaceResult.NotFound;
        }

        // A name that only differs in letters of another keyboard, digits or spaces is the same place (plan step 4.45).
        if (await SimilarExistsAsync(connection, transaction, request.ParentId, request.Kind, request.Name, null, cancellationToken)) return PlaceResult.Duplicate;

        await using var insert = new NpgsqlCommand("""
            INSERT INTO places (id, tenant_id, parent_id, kind, name, name_ckb, name_ar, name_en, created_by, province_id)
            VALUES (@id, @tenant, @parent, @kind, @name, @ckb, @ar, @en, @actor, @province)
            ON CONFLICT (tenant_id, parent_key, kind, name_key) WHERE merged_into IS NULL DO NOTHING
            """, connection, transaction);
        insert.Parameters.AddWithValue("id", id);
        insert.Parameters.AddWithValue("tenant", tenantId.Value);
        insert.Parameters.Add(new NpgsqlParameter("parent", NpgsqlDbType.Uuid) { Value = (object?)request.ParentId ?? DBNull.Value });
        insert.Parameters.AddWithValue("kind", request.Kind);
        AddNames(insert, request.Name, request.NameCkb, request.NameAr, request.NameEn);
        insert.Parameters.AddWithValue("actor", actorId.Value);
        insert.Parameters.Add(new NpgsqlParameter("province", NpgsqlDbType.Uuid) { Value = (object?)request.ProvinceId ?? DBNull.Value });
        try
        {
            if (await insert.ExecuteNonQueryAsync(cancellationToken) == 0) return PlaceResult.Duplicate;
        }
        catch (PostgresException e) when (e.SqlState == PostgresErrorCodes.CheckViolation)
        {
            return PlaceResult.InvalidData;
        }

        await AuditAsync(connection, transaction, tenantId, actorId, "place.created", id.ToString(), cancellationToken);
        await transaction.CommitAsync(cancellationToken);
        return PlaceResult.Success;
    }

    public async Task<PlaceResult> UpdateAsync(TenantId tenantId, UserId actorId, Guid id, UpdatePlaceRequest request, CancellationToken cancellationToken)
    {
        await using var connection = await dataSource.OpenConnectionAsync(cancellationToken);
        await using var transaction = await BeginTenantTransactionAsync(connection, tenantId, cancellationToken);

        if (request.ParentId is { } newParent)
        {
            await using var parent = new NpgsqlCommand("SELECT status, merged_into IS NOT NULL FROM places WHERE id = @id", connection, transaction);
            parent.Parameters.AddWithValue("id", newParent);
            await using var reader = await parent.ExecuteReaderAsync(cancellationToken);
            if (!await reader.ReadAsync(cancellationToken)) return PlaceResult.NotFound;
            if (reader.GetString(0) != "active" || reader.GetBoolean(1)) return PlaceResult.InvalidData;
        }

        string? currentKind;
        Guid? currentParent;
        await using (var current = new NpgsqlCommand("SELECT kind, parent_id FROM places WHERE id = @id AND merged_into IS NULL", connection, transaction))
        {
            current.Parameters.AddWithValue("id", id);
            await using var currentReader = await current.ExecuteReaderAsync(cancellationToken);
            if (!await currentReader.ReadAsync(cancellationToken)) return PlaceResult.NotFound;
            currentKind = currentReader.GetString(0);
            currentParent = currentReader.IsDBNull(1) ? null : currentReader.GetGuid(1);
        }
        if (await SimilarExistsAsync(connection, transaction, request.ParentId ?? currentParent, currentKind, request.Name, id, cancellationToken)) return PlaceResult.Duplicate;

        await using var update = new NpgsqlCommand("""
            UPDATE places SET name = @name, name_ckb = @ckb, name_ar = @ar, name_en = @en, status = @status,
                parent_id = COALESCE(@parent, parent_id), updated_at = now()
            WHERE id = @id AND merged_into IS NULL
            """, connection, transaction);
        update.Parameters.AddWithValue("id", id);
        AddNames(update, request.Name, request.NameCkb, request.NameAr, request.NameEn);
        update.Parameters.AddWithValue("status", request.Status);
        update.Parameters.Add(new NpgsqlParameter("parent", NpgsqlDbType.Uuid) { Value = (object?)request.ParentId ?? DBNull.Value });
        try
        {
            if (await update.ExecuteNonQueryAsync(cancellationToken) == 0) return PlaceResult.NotFound;
        }
        catch (PostgresException e) when (e.SqlState == PostgresErrorCodes.UniqueViolation)
        {
            return PlaceResult.Duplicate;
        }
        catch (PostgresException e) when (e.SqlState == PostgresErrorCodes.CheckViolation)
        {
            return PlaceResult.InvalidData;
        }

        await AuditAsync(connection, transaction, tenantId, actorId, "place.updated", id.ToString(), cancellationToken);
        await transaction.CommitAsync(cancellationToken);
        return PlaceResult.Success;
    }

    public async Task<PlaceResult> MergeAsync(TenantId tenantId, UserId actorId, Guid id, Guid intoPlaceId, CancellationToken cancellationToken)
    {
        await using var connection = await dataSource.OpenConnectionAsync(cancellationToken);
        await using var transaction = await BeginTenantTransactionAsync(connection, tenantId, cancellationToken);

        var source = await ReadForUpdateAsync(connection, transaction, id, cancellationToken);
        if (source is null) return PlaceResult.NotFound;
        if (source.Value.Merged) return PlaceResult.Conflict;
        var target = await ReadForUpdateAsync(connection, transaction, intoPlaceId, cancellationToken);
        if (target is null) return PlaceResult.NotFound;
        if (target.Value.Merged || target.Value.Status == "inactive") return PlaceResult.Conflict;
        if (target.Value.Kind != source.Value.Kind) return PlaceResult.InvalidData;

        // Plan step 5.79: a city also hands over what is set for the city itself, in this same transaction (a refusal leaves everything as it was).
        if (source.Value.Kind == "city")
        {
            var settings = await MergeCitySettingsAsync(connection, transaction, tenantId, id, intoPlaceId, cancellationToken);
            if (settings != PlaceResult.Success) return settings;
        }

        try
        {
            // Places below and customers move to the kept place; a name that already exists below it is a conflict.
            await using (var children = new NpgsqlCommand("UPDATE places SET parent_id = @into, updated_at = now() WHERE parent_id = @id AND merged_into IS NULL", connection, transaction))
            {
                children.Parameters.AddWithValue("into", intoPlaceId);
                children.Parameters.AddWithValue("id", id);
                await children.ExecuteNonQueryAsync(cancellationToken);
            }
        }
        catch (PostgresException e) when (e.SqlState == PostgresErrorCodes.UniqueViolation)
        {
            return PlaceResult.Conflict;
        }
        await using (var customers = new NpgsqlCommand("UPDATE customers SET place_id = @into WHERE place_id = @id", connection, transaction))
        {
            customers.Parameters.AddWithValue("into", intoPlaceId);
            customers.Parameters.AddWithValue("id", id);
            await customers.ExecuteNonQueryAsync(cancellationToken);
        }
        await using (var retire = new NpgsqlCommand("UPDATE places SET merged_into = @into, status = 'inactive', updated_at = now() WHERE id = @id", connection, transaction))
        {
            retire.Parameters.AddWithValue("into", intoPlaceId);
            retire.Parameters.AddWithValue("id", id);
            await retire.ExecuteNonQueryAsync(cancellationToken);
        }

        await AuditAsync(connection, transaction, tenantId, actorId, "place.merged", id.ToString(), cancellationToken);
        await transaction.CommitAsync(cancellationToken);
        return PlaceResult.Success;
    }

    // What is set for a city itself (not for its customers) follows the customers when the city is merged into another: the warehouse of the city, the prices of the city, the targets of the city, the
    // cities of visitors, the province, and the location of the warehouses. Where both cities have their own and they cannot both stand, the merge is refused with the reason.
    private static async Task<PlaceResult> MergeCitySettingsAsync(NpgsqlConnection connection, NpgsqlTransaction transaction, TenantId tenantId, Guid id, Guid into, CancellationToken cancellationToken)
    {
        async Task<object?> ScalarAsync(string sql)
        {
            await using var command = new NpgsqlCommand(sql, connection, transaction);
            command.Parameters.AddWithValue("tenant", tenantId.Value);
            command.Parameters.AddWithValue("id", id);
            command.Parameters.AddWithValue("into", into);
            return await command.ExecuteScalarAsync(cancellationToken);
        }
        async Task RunAsync(string sql) => await ScalarAsync(sql);

        // Refusals first, so nothing is changed before one is found.
        string? sourceWarehouse = null, targetWarehouse = null;
        await using (var command = new NpgsqlCommand("""
            SELECT (SELECT warehouse_id::text FROM city_warehouses WHERE tenant_id = @tenant AND city_id = @id), (SELECT warehouse_id::text FROM city_warehouses WHERE tenant_id = @tenant AND city_id = @into)
            """, connection, transaction))
        {
            command.Parameters.AddWithValue("tenant", tenantId.Value);
            command.Parameters.AddWithValue("id", id);
            command.Parameters.AddWithValue("into", into);
            await using var reader = await command.ExecuteReaderAsync(cancellationToken);
            await reader.ReadAsync(cancellationToken);
            sourceWarehouse = reader.IsDBNull(0) ? null : reader.GetString(0);
            targetWarehouse = reader.IsDBNull(1) ? null : reader.GetString(1);
        }
        if (sourceWarehouse is not null && targetWarehouse is not null && sourceWarehouse != targetWarehouse) return PlaceResult.BlockedWarehouse;
        if (await ScalarAsync("""
            SELECT 1 FROM city_prices s JOIN city_prices t ON t.tenant_id = s.tenant_id AND t.product_id = s.product_id AND t.city_id = @into
            WHERE s.tenant_id = @tenant AND s.city_id = @id AND s.valid_from <= coalesce(t.valid_to, 'infinity'::date) AND coalesce(s.valid_to, 'infinity'::date) >= t.valid_from LIMIT 1
            """) is not null) return PlaceResult.BlockedPrices;
        if (await ScalarAsync("""
            SELECT 1 FROM city_targets s JOIN city_targets t ON t.tenant_id = s.tenant_id AND t.product_id = s.product_id AND t.month = s.month AND t.city_id = @into
            WHERE s.tenant_id = @tenant AND s.city_id = @id LIMIT 1
            """) is not null) return PlaceResult.BlockedTargets;
        Guid? sourceProvince, targetProvince;
        bool sourceHide, targetHide;
        await using (var command = new NpgsqlCommand("SELECT province_id, hide_prices FROM places WHERE tenant_id = @tenant AND id = @place", connection, transaction))
        {
            command.Parameters.AddWithValue("tenant", tenantId.Value);
            command.Parameters.AddWithValue("place", id);
            await using var reader = await command.ExecuteReaderAsync(cancellationToken);
            await reader.ReadAsync(cancellationToken);
            (sourceProvince, sourceHide) = (reader.IsDBNull(0) ? null : reader.GetGuid(0), reader.GetBoolean(1));
        }
        await using (var command = new NpgsqlCommand("SELECT province_id, hide_prices FROM places WHERE tenant_id = @tenant AND id = @place", connection, transaction))
        {
            command.Parameters.AddWithValue("tenant", tenantId.Value);
            command.Parameters.AddWithValue("place", into);
            await using var reader = await command.ExecuteReaderAsync(cancellationToken);
            await reader.ReadAsync(cancellationToken);
            (targetProvince, targetHide) = (reader.IsDBNull(0) ? null : reader.GetGuid(0), reader.GetBoolean(1));
        }
        if (sourceHide != targetHide) return PlaceResult.BlockedPriceVisibility;
        if (sourceProvince is not null && targetProvince is not null && sourceProvince != targetProvince) return PlaceResult.BlockedProvince;

        // Nothing stands in the way: hand everything over.
        if (sourceWarehouse is not null) await RunAsync(targetWarehouse is null
            ? "UPDATE city_warehouses SET city_id = @into WHERE tenant_id = @tenant AND city_id = @id"
            : "DELETE FROM city_warehouses WHERE tenant_id = @tenant AND city_id = @id");   // the same warehouse is already on the kept city
        await RunAsync("UPDATE city_prices SET city_id = @into WHERE tenant_id = @tenant AND city_id = @id");
        await RunAsync("UPDATE city_targets SET city_id = @into WHERE tenant_id = @tenant AND city_id = @id");
        await RunAsync("INSERT INTO user_cities (tenant_id, user_id, city_id) SELECT tenant_id, user_id, @into FROM user_cities WHERE tenant_id = @tenant AND city_id = @id ON CONFLICT DO NOTHING");
        await RunAsync("DELETE FROM user_cities WHERE tenant_id = @tenant AND city_id = @id");
        await RunAsync("UPDATE warehouses SET city_id = @into WHERE tenant_id = @tenant AND city_id = @id");
        if (sourceProvince is not null && targetProvince is null) await RunAsync($"UPDATE places SET province_id = '{sourceProvince}' WHERE tenant_id = @tenant AND id = @into");
        return PlaceResult.Success;
    }

    public async Task<ImportPlacesResult> ImportAsync(TenantId tenantId, UserId actorId, IReadOnlyList<ImportPlaceRow> rows, CancellationToken cancellationToken)
    {
        await using var connection = await dataSource.OpenConnectionAsync(cancellationToken);
        await using var transaction = await BeginTenantTransactionAsync(connection, tenantId, cancellationToken);

        // Parents are created first (cities, then neighbourhoods, streets, alleys); every level is found by name below its parent.
        var rank = new Dictionary<string, int> { ["city"] = 0, ["neighbourhood"] = 1, ["street"] = 2, ["alley"] = 3 };
        var known = new Dictionary<string, Guid>();
        var provinceIds = new Dictionary<string, Guid>();
        int created = 0, skipped = 0;

        async Task<(Guid Id, bool Created)> EnsureAsync(Guid? parentId, string kind, string name, ImportPlaceRow? names)
        {
            var key = $"{parentId}|{kind}|{name.ToLowerInvariant()}";
            if (known.TryGetValue(key, out var cached)) return (cached, false);

            // The place that exists under another spelling is the one to use (plan step 4.45).
            await using (var similar = new NpgsqlCommand("""
                SELECT id FROM places WHERE parent_key = COALESCE(@parent, '00000000-0000-0000-0000-000000000000'::uuid)
                  AND kind = @kind AND merged_into IS NULL AND place_name_norm(name) = place_name_norm(@name) ORDER BY created_at, id LIMIT 1
                """, connection, transaction))
            {
                similar.Parameters.Add(new NpgsqlParameter("parent", NpgsqlDbType.Uuid) { Value = (object?)parentId ?? DBNull.Value });
                similar.Parameters.AddWithValue("kind", kind);
                similar.Parameters.AddWithValue("name", name);
                if (await similar.ExecuteScalarAsync(cancellationToken) is Guid same)
                {
                    known[key] = same;
                    return (same, false);
                }
            }

            await using var insert = new NpgsqlCommand("""
                INSERT INTO places (tenant_id, parent_id, kind, name, name_ckb, name_ar, name_en, status, created_by)
                VALUES (@tenant, @parent, @kind, @name, @ckb, @ar, @en, @status, @actor)
                ON CONFLICT (tenant_id, parent_key, kind, name_key) WHERE merged_into IS NULL DO NOTHING
                RETURNING id
                """, connection, transaction);
            insert.Parameters.AddWithValue("tenant", tenantId.Value);
            insert.Parameters.Add(new NpgsqlParameter("parent", NpgsqlDbType.Uuid) { Value = (object?)parentId ?? DBNull.Value });
            insert.Parameters.AddWithValue("kind", kind);
            AddNames(insert, name, names?.NameCkb, names?.NameAr, names?.NameEn);
            insert.Parameters.AddWithValue("status", names is { Active: false } ? "inactive" : "active");
            insert.Parameters.AddWithValue("actor", actorId.Value);
            var inserted = await insert.ExecuteScalarAsync(cancellationToken);
            if (inserted is Guid newId)
            {
                known[key] = newId;
                return (newId, true);
            }

            await using var find = new NpgsqlCommand("""
                SELECT id FROM places WHERE parent_key = COALESCE(@parent, '00000000-0000-0000-0000-000000000000'::uuid)
                  AND kind = @kind AND name_key = lower(btrim(@name)) AND merged_into IS NULL
                """, connection, transaction);
            find.Parameters.Add(new NpgsqlParameter("parent", NpgsqlDbType.Uuid) { Value = (object?)parentId ?? DBNull.Value });
            find.Parameters.AddWithValue("kind", kind);
            find.Parameters.AddWithValue("name", name);
            var existing = (Guid)(await find.ExecuteScalarAsync(cancellationToken))!;
            known[key] = existing;
            return (existing, false);
        }

        foreach (var row in rows.OrderBy(r => rank[r.Kind]))
        {
            Guid? parent = null;
            if (row.City is not null)
            {
                var city = await EnsureAsync(null, "city", row.City, null);
                if (city.Created) created++;
                parent = city.Id;
            }
            if (row.Neighbourhood is not null)
            {
                var neighbourhood = await EnsureAsync(parent, "neighbourhood", row.Neighbourhood, null);
                if (neighbourhood.Created) created++;
                parent = neighbourhood.Id;
            }
            if (row.Street is not null)
            {
                var street = await EnsureAsync(parent, "street", row.Street, null);
                if (street.Created) created++;
                parent = street.Id;
            }
            var place = await EnsureAsync(parent, row.Kind, row.Name, row);
            if (place.Created) created++;
            else skipped++;
            // The province of a city that is NEW in this file (an existing city is never overwritten); a province that does not exist yet is created.
            if (place.Created && row.Kind == "city" && !string.IsNullOrWhiteSpace(row.Province))
            {
                var provinceName = row.Province.Trim();
                if (!provinceIds.TryGetValue(provinceName.ToLowerInvariant(), out var provinceId))
                {
                    await using var province = new NpgsqlCommand("""
                        INSERT INTO provinces (tenant_id, name, created_by) VALUES (@tenant, @name, @actor)
                        ON CONFLICT (tenant_id, lower(btrim(name))) DO UPDATE SET name = provinces.name RETURNING id
                        """, connection, transaction);
                    province.Parameters.AddWithValue("tenant", tenantId.Value);
                    province.Parameters.AddWithValue("name", provinceName);
                    province.Parameters.AddWithValue("actor", actorId.Value);
                    provinceId = (Guid)(await province.ExecuteScalarAsync(cancellationToken))!;
                    provinceIds[provinceName.ToLowerInvariant()] = provinceId;
                }
                await using var setProvince = new NpgsqlCommand("UPDATE places SET province_id = @province WHERE tenant_id = @tenant AND id = @id", connection, transaction);
                setProvince.Parameters.AddWithValue("province", provinceId);
                setProvince.Parameters.AddWithValue("tenant", tenantId.Value);
                setProvince.Parameters.AddWithValue("id", place.Id);
                await setProvince.ExecuteNonQueryAsync(cancellationToken);
            }
        }

        await AuditAsync(connection, transaction, tenantId, actorId, "places.imported", Guid.NewGuid().ToString(), cancellationToken);
        await transaction.CommitAsync(cancellationToken);
        return new ImportPlacesResult(created, skipped);
    }

    private static async Task<(string Kind, string Status, bool Merged)?> ReadForUpdateAsync(NpgsqlConnection connection, NpgsqlTransaction transaction,
        Guid id, CancellationToken cancellationToken)
    {
        await using var command = new NpgsqlCommand("SELECT kind, status, merged_into IS NOT NULL FROM places WHERE id = @id FOR UPDATE", connection, transaction);
        command.Parameters.AddWithValue("id", id);
        await using var reader = await command.ExecuteReaderAsync(cancellationToken);
        return await reader.ReadAsync(cancellationToken) ? (reader.GetString(0), reader.GetString(1), reader.GetBoolean(2)) : null;
    }

    private static async Task<IReadOnlyList<PlaceDto>> ReadPlacesAsync(NpgsqlCommand command, CancellationToken cancellationToken)
    {
        await using var reader = await command.ExecuteReaderAsync(cancellationToken);
        var items = new List<PlaceDto>();
        while (await reader.ReadAsync(cancellationToken))
            items.Add(new PlaceDto(reader.GetGuid(0), reader.IsDBNull(1) ? null : reader.GetGuid(1), reader.GetString(2), reader.GetString(3),
                Text(reader, 4), Text(reader, 5), Text(reader, 6), reader.GetString(7), reader.IsDBNull(8) ? null : reader.GetGuid(8), reader.GetInt32(9), reader.GetBoolean(10),
                reader.IsDBNull(11) ? null : reader.GetGuid(11), reader.IsDBNull(12) ? null : reader.GetString(12)));
        return items;
    }

    // Plan step 5.78: provinces. A province is not a place: it is a small list of its own that cities point to.
    public async Task<IReadOnlyList<ProvinceDto>> ListProvincesAsync(TenantId tenantId, CancellationToken cancellationToken)
    {
        await using var connection = await dataSource.OpenConnectionAsync(cancellationToken);
        await using var transaction = await BeginTenantTransactionAsync(connection, tenantId, cancellationToken);
        await using var command = new NpgsqlCommand($"""
            SELECT pv.id, pv.name, pv.name_ckb, pv.name_ar, pv.name_en,
                   (SELECT count(*)::int FROM places c WHERE c.tenant_id = pv.tenant_id AND c.province_id = pv.id AND c.merged_into IS NULL)
            FROM provinces pv ORDER BY {CapitalOrder.Rank("pv")}, pv.name COLLATE "C", pv.id
            """, connection, transaction);
        var items = new List<ProvinceDto>();
        await using var reader = await command.ExecuteReaderAsync(cancellationToken);
        while (await reader.ReadAsync(cancellationToken)) items.Add(new ProvinceDto(reader.GetGuid(0), reader.GetString(1), Text(reader, 2), Text(reader, 3), Text(reader, 4), reader.GetInt32(5)));
        return items;
    }

    public async Task<PlaceResult> CreateProvinceAsync(TenantId tenantId, UserId actorId, Guid id, SaveProvinceRequest request, CancellationToken cancellationToken)
    {
        await using var connection = await dataSource.OpenConnectionAsync(cancellationToken);
        await using var transaction = await BeginTenantTransactionAsync(connection, tenantId, cancellationToken);
        await using var insert = new NpgsqlCommand("""
            INSERT INTO provinces (id, tenant_id, name, name_ckb, name_ar, name_en, created_by) VALUES (@id, @tenant, @name, @ckb, @ar, @en, @actor)
            ON CONFLICT DO NOTHING
            """, connection, transaction);
        insert.Parameters.AddWithValue("id", id);
        insert.Parameters.AddWithValue("tenant", tenantId.Value);
        AddNames(insert, request.Name, request.NameCkb, request.NameAr, request.NameEn);
        insert.Parameters.AddWithValue("actor", actorId.Value);
        if (await insert.ExecuteNonQueryAsync(cancellationToken) == 0) return PlaceResult.Duplicate;
        await AuditAsync(connection, transaction, tenantId, actorId, "province.created", id.ToString(), cancellationToken);
        await transaction.CommitAsync(cancellationToken);
        return PlaceResult.Success;
    }

    public async Task<PlaceResult> UpdateProvinceAsync(TenantId tenantId, UserId actorId, Guid id, SaveProvinceRequest request, CancellationToken cancellationToken)
    {
        await using var connection = await dataSource.OpenConnectionAsync(cancellationToken);
        await using var transaction = await BeginTenantTransactionAsync(connection, tenantId, cancellationToken);
        try
        {
            await using var update = new NpgsqlCommand("UPDATE provinces SET name = @name, name_ckb = @ckb, name_ar = @ar, name_en = @en, updated_at = now() WHERE tenant_id = @tenant AND id = @id", connection, transaction);
            update.Parameters.AddWithValue("id", id);
            update.Parameters.AddWithValue("tenant", tenantId.Value);
            AddNames(update, request.Name, request.NameCkb, request.NameAr, request.NameEn);
            if (await update.ExecuteNonQueryAsync(cancellationToken) == 0) return PlaceResult.NotFound;
        }
        catch (PostgresException e) when (e.SqlState == PostgresErrorCodes.UniqueViolation)
        {
            return PlaceResult.Duplicate;
        }
        await AuditAsync(connection, transaction, tenantId, actorId, "province.updated", id.ToString(), cancellationToken);
        await transaction.CommitAsync(cancellationToken);
        return PlaceResult.Success;
    }

    public async Task<PlaceResult> DeleteProvinceAsync(TenantId tenantId, UserId actorId, Guid id, CancellationToken cancellationToken)
    {
        await using var connection = await dataSource.OpenConnectionAsync(cancellationToken);
        await using var transaction = await BeginTenantTransactionAsync(connection, tenantId, cancellationToken);
        await using (var inUse = new NpgsqlCommand("SELECT EXISTS (SELECT 1 FROM places WHERE tenant_id = @tenant AND province_id = @id)", connection, transaction))
        {
            inUse.Parameters.AddWithValue("tenant", tenantId.Value);
            inUse.Parameters.AddWithValue("id", id);
            if ((bool)(await inUse.ExecuteScalarAsync(cancellationToken))!) return PlaceResult.InUse;
        }
        await using var delete = new NpgsqlCommand("DELETE FROM provinces WHERE tenant_id = @tenant AND id = @id", connection, transaction);
        delete.Parameters.AddWithValue("tenant", tenantId.Value);
        delete.Parameters.AddWithValue("id", id);
        if (await delete.ExecuteNonQueryAsync(cancellationToken) == 0) return PlaceResult.NotFound;
        await AuditAsync(connection, transaction, tenantId, actorId, "province.deleted", id.ToString(), cancellationToken);
        await transaction.CommitAsync(cancellationToken);
        return PlaceResult.Success;
    }

    public async Task<PlaceResult> SetCityProvinceAsync(TenantId tenantId, UserId actorId, Guid cityId, Guid? provinceId, CancellationToken cancellationToken)
    {
        await using var connection = await dataSource.OpenConnectionAsync(cancellationToken);
        await using var transaction = await BeginTenantTransactionAsync(connection, tenantId, cancellationToken);
        string? kind;
        await using (var find = new NpgsqlCommand("SELECT kind FROM places WHERE tenant_id = @tenant AND id = @id", connection, transaction))
        {
            find.Parameters.AddWithValue("tenant", tenantId.Value);
            find.Parameters.AddWithValue("id", cityId);
            kind = await find.ExecuteScalarAsync(cancellationToken) as string;
        }
        if (kind is null) return PlaceResult.NotFound;
        if (kind != "city") return PlaceResult.InvalidData;
        if (provinceId is { } pid)
        {
            await using var exists = new NpgsqlCommand("SELECT EXISTS (SELECT 1 FROM provinces WHERE tenant_id = @tenant AND id = @id)", connection, transaction);
            exists.Parameters.AddWithValue("tenant", tenantId.Value);
            exists.Parameters.AddWithValue("id", pid);
            if (!(bool)(await exists.ExecuteScalarAsync(cancellationToken))!) return PlaceResult.NotFound;
        }
        await using var set = new NpgsqlCommand("UPDATE places SET province_id = @province WHERE tenant_id = @tenant AND id = @id", connection, transaction);
        set.Parameters.AddWithValue("tenant", tenantId.Value);
        set.Parameters.AddWithValue("id", cityId);
        set.Parameters.Add(new NpgsqlParameter("province", NpgsqlDbType.Uuid) { Value = (object?)provinceId ?? DBNull.Value });
        await set.ExecuteNonQueryAsync(cancellationToken);
        await AuditAsync(connection, transaction, tenantId, actorId, "place.province_set", cityId.ToString(), cancellationToken);
        await transaction.CommitAsync(cancellationToken);
        return PlaceResult.Success;
    }

    // Is there another active place of this kind under this parent whose name is the same once the letters of other keyboards, digits and spaces are normalised.
    private static async Task<bool> SimilarExistsAsync(NpgsqlConnection connection, NpgsqlTransaction transaction, Guid? parentId, string kind, string name, Guid? excludeId, CancellationToken cancellationToken)
    {
        await using var command = new NpgsqlCommand("""
            SELECT EXISTS (SELECT 1 FROM places WHERE parent_key = COALESCE(@parent, '00000000-0000-0000-0000-000000000000'::uuid) AND kind = @kind AND merged_into IS NULL
                           AND (@exclude::uuid IS NULL OR id <> @exclude) AND place_name_norm(name) = place_name_norm(@name))
            """, connection, transaction);
        command.Parameters.Add(new NpgsqlParameter("parent", NpgsqlDbType.Uuid) { Value = (object?)parentId ?? DBNull.Value });
        command.Parameters.AddWithValue("kind", kind);
        command.Parameters.AddWithValue("name", name);
        command.Parameters.Add(new NpgsqlParameter("exclude", NpgsqlDbType.Uuid) { Value = (object?)excludeId ?? DBNull.Value });
        return (bool)(await command.ExecuteScalarAsync(cancellationToken))!;
    }

    // name, ckb, ar, en parameters shared by the insert and update statements.
    private static void AddNames(NpgsqlCommand command, string name, string? ckb, string? ar, string? en)
    {
        command.Parameters.AddWithValue("name", name);
        command.Parameters.Add(new NpgsqlParameter("ckb", NpgsqlDbType.Text) { Value = (object?)ckb ?? DBNull.Value });
        command.Parameters.Add(new NpgsqlParameter("ar", NpgsqlDbType.Text) { Value = (object?)ar ?? DBNull.Value });
        command.Parameters.Add(new NpgsqlParameter("en", NpgsqlDbType.Text) { Value = (object?)en ?? DBNull.Value });
    }

    private static string? Text(NpgsqlDataReader reader, int ordinal) => reader.IsDBNull(ordinal) ? null : reader.GetString(ordinal);

    private static string EscapeLike(string value) => value.Replace("\\", "\\\\").Replace("%", "\\%").Replace("_", "\\_");

    private static async Task<NpgsqlTransaction> BeginTenantTransactionAsync(NpgsqlConnection connection, TenantId tenantId, CancellationToken cancellationToken)
    {
        var transaction = await connection.BeginTransactionAsync(cancellationToken);
        await using var setTenant = new NpgsqlCommand("SELECT set_config('app.current_tenant', @tenant, true)", connection, transaction);
        setTenant.Parameters.AddWithValue("tenant", tenantId.Value.ToString());
        await setTenant.ExecuteNonQueryAsync(cancellationToken);
        return transaction;
    }

    private static async Task AuditAsync(NpgsqlConnection connection, NpgsqlTransaction transaction, TenantId tenantId, UserId actorId,
        string action, string entityId, CancellationToken cancellationToken)
    {
        await using var audit = new NpgsqlCommand("""
            INSERT INTO audit_logs (id, tenant_id, actor_id, action, entity_id, occurred_at)
            VALUES (gen_random_uuid(), @tenant, @actor, @action, @entity, now())
            """, connection, transaction);
        audit.Parameters.AddWithValue("tenant", tenantId.Value);
        audit.Parameters.AddWithValue("actor", actorId.Value);
        audit.Parameters.AddWithValue("action", action);
        audit.Parameters.AddWithValue("entity", entityId);
        await audit.ExecuteNonQueryAsync(cancellationToken);
    }
}
