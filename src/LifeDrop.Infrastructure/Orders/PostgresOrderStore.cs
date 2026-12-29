using System;
using System.Collections.Generic;
using System.Text.Json;
using System.Threading;
using System.Threading.Tasks;
using LifeDrop.Application.Accounting;
using LifeDrop.Application.Catalog;
using LifeDrop.Application.Orders;
using LifeDrop.Application.Roles;
using LifeDrop.Domain.Common;
using LifeDrop.Infrastructure.Accounting;
using LifeDrop.Infrastructure.Stock;
using Npgsql;
using NpgsqlTypes;

namespace LifeDrop.Infrastructure.Orders;

public sealed class PostgresOrderStore(NpgsqlDataSource dataSource) : IOrderStore
{
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);

    public static string FormatNumber(long number) => $"O-{number:D6}";

    public async Task<IReadOnlyList<WarehouseDto>> ListWarehousesAsync(TenantId tenantId, bool includeInactive, CancellationToken cancellationToken)
    {
        await using var connection = await dataSource.OpenConnectionAsync(cancellationToken);
        await using var transaction = await BeginAsync(connection, tenantId, null, cancellationToken);
        await using var command = new NpgsqlCommand("""
            SELECT w.id, w.code, w.name, w.status, w.kind, w.city_id, pl.name, w.address, w.phone, w.customer_id, c.name, w.intake_policy FROM warehouses w
            LEFT JOIN places pl ON pl.tenant_id = w.tenant_id AND pl.id = w.city_id
            LEFT JOIN customers c ON c.tenant_id = w.tenant_id AND c.id = w.customer_id
            WHERE w.tenant_id = @tenant AND (@all OR w.status = 'active') ORDER BY w.code COLLATE "C"
            """, connection, transaction);
        command.Parameters.AddWithValue("tenant", tenantId.Value);
        command.Parameters.AddWithValue("all", includeInactive);
        var items = new List<WarehouseDto>();
        await using var reader = await command.ExecuteReaderAsync(cancellationToken);
        while (await reader.ReadAsync(cancellationToken)) items.Add(new WarehouseDto(reader.GetGuid(0), reader.GetString(1), reader.GetString(2), reader.GetString(3), reader.GetString(4),
            reader.IsDBNull(5) ? null : reader.GetGuid(5), reader.IsDBNull(6) ? null : reader.GetString(6), reader.IsDBNull(7) ? null : reader.GetString(7), reader.IsDBNull(8) ? null : reader.GetString(8),
            reader.IsDBNull(9) ? null : reader.GetGuid(9), reader.IsDBNull(10) ? null : reader.GetString(10), IntakePolicy: reader.GetString(11)));
        return items;
    }

    // Plan step 5.59: the warehouses an order of this person may go to: active, and without a city, or in one of his cities (all when he has no city).
    public async Task<IReadOnlyList<WarehouseDto>> ListWarehousesForUserAsync(TenantId tenantId, Guid userId, CancellationToken cancellationToken)
    {
        await using var connection = await dataSource.OpenConnectionAsync(cancellationToken);
        await using var transaction = await BeginAsync(connection, tenantId, null, cancellationToken);
        await using var command = new NpgsqlCommand($"""
            SELECT w.id, w.code, w.name, w.status, w.kind, w.city_id, pl.name, w.address, w.phone, w.customer_id, c.name, w.intake_policy FROM warehouses w
            LEFT JOIN places pl ON pl.tenant_id = w.tenant_id AND pl.id = w.city_id
            LEFT JOIN customers c ON c.tenant_id = w.tenant_id AND c.id = w.customer_id
            WHERE w.tenant_id = @tenant AND w.status = 'active' AND {AllowedCities}
            ORDER BY w.kind COLLATE "C", w.code COLLATE "C"
            """, connection, transaction);
        command.Parameters.AddWithValue("tenant", tenantId.Value);
        command.Parameters.AddWithValue("user", userId);
        var items = new List<WarehouseDto>();
        await using var reader = await command.ExecuteReaderAsync(cancellationToken);
        while (await reader.ReadAsync(cancellationToken)) items.Add(new WarehouseDto(reader.GetGuid(0), reader.GetString(1), reader.GetString(2), reader.GetString(3), reader.GetString(4),
            reader.IsDBNull(5) ? null : reader.GetGuid(5), reader.IsDBNull(6) ? null : reader.GetString(6), reader.IsDBNull(7) ? null : reader.GetString(7), reader.IsDBNull(8) ? null : reader.GetString(8),
            reader.IsDBNull(9) ? null : reader.GetGuid(9), reader.IsDBNull(10) ? null : reader.GetString(10), IntakePolicy: reader.GetString(11)));
        return items;
    }

    private const string AllowedCities = """
        (w.city_id IS NULL OR NOT EXISTS (SELECT 1 FROM user_cities uc WHERE uc.tenant_id = w.tenant_id AND uc.user_id = @user)
         OR EXISTS (SELECT 1 FROM user_cities uc WHERE uc.tenant_id = w.tenant_id AND uc.user_id = @user AND uc.city_id = w.city_id)
         -- plan step 5.85: and every warehouse or dealer in a city of the same province as one of his cities
         OR EXISTS (SELECT 1 FROM user_cities uc JOIN places own ON own.tenant_id = uc.tenant_id AND own.id = uc.city_id
                    JOIN places there ON there.tenant_id = w.tenant_id AND there.id = w.city_id
                    WHERE uc.tenant_id = w.tenant_id AND uc.user_id = @user AND own.province_id IS NOT NULL AND own.province_id = there.province_id))
        """;

    // Plan step 5.67: the city of a customer is the place of kind city at or above his place; the warehouse that serves it (active, company) is the one for his orders.
    public async Task<Guid?> CityWarehouseOfCustomerAsync(TenantId tenantId, Guid customerId, CancellationToken cancellationToken)
    {
        await using var connection = await dataSource.OpenConnectionAsync(cancellationToken);
        await using var transaction = await BeginAsync(connection, tenantId, null, cancellationToken);
        await using var command = new NpgsqlCommand("""
            WITH RECURSIVE up AS (
                SELECT p.id, p.parent_id, 0 AS depth FROM customers c JOIN places p ON p.tenant_id = c.tenant_id AND p.id = c.place_id WHERE c.tenant_id = @tenant AND c.id = @customer
                UNION ALL
                SELECT p.id, p.parent_id, up.depth + 1 FROM places p JOIN up ON p.tenant_id = @tenant AND p.id = up.parent_id)
            SELECT cw.warehouse_id FROM up
            JOIN city_warehouses cw ON cw.tenant_id = @tenant AND cw.city_id = up.id
            JOIN warehouses w ON w.tenant_id = cw.tenant_id AND w.id = cw.warehouse_id AND w.status = 'active' AND w.kind = 'company'
            ORDER BY up.depth LIMIT 1
            """, connection, transaction);
        command.Parameters.AddWithValue("tenant", tenantId.Value);
        command.Parameters.AddWithValue("customer", customerId);
        return await command.ExecuteScalarAsync(cancellationToken) as Guid?;
    }

    public async Task<IReadOnlyList<CityWarehouseDto>> ListCityWarehousesAsync(TenantId tenantId, CancellationToken cancellationToken)
    {
        await using var connection = await dataSource.OpenConnectionAsync(cancellationToken);
        await using var transaction = await BeginAsync(connection, tenantId, null, cancellationToken);
        await using var command = new NpgsqlCommand($"""
            SELECT cw.city_id, p.name, cw.warehouse_id, w.name FROM city_warehouses cw
            JOIN places p ON p.tenant_id = cw.tenant_id AND p.id = cw.city_id
            JOIN warehouses w ON w.tenant_id = cw.tenant_id AND w.id = cw.warehouse_id
            WHERE cw.tenant_id = @tenant ORDER BY {LifeDrop.Infrastructure.Places.CapitalOrder.Rank("p")}, p.name COLLATE "C", cw.city_id
            """, connection, transaction);
        command.Parameters.AddWithValue("tenant", tenantId.Value);
        var items = new List<CityWarehouseDto>();
        await using var reader = await command.ExecuteReaderAsync(cancellationToken);
        while (await reader.ReadAsync(cancellationToken)) items.Add(new CityWarehouseDto(reader.GetGuid(0), reader.GetString(1), reader.GetGuid(2), reader.GetString(3)));
        return items;
    }

    public async Task<OrderResult> ReplaceWarehouseCitiesAsync(TenantId tenantId, UserId actorId, Guid warehouseId, IReadOnlyList<Guid> cityIds, CancellationToken cancellationToken)
    {
        await using var connection = await dataSource.OpenConnectionAsync(cancellationToken);
        await using var transaction = await BeginAsync(connection, tenantId, actorId, cancellationToken);
        string? kind;
        await using (var find = new NpgsqlCommand("SELECT kind FROM warehouses WHERE tenant_id = @tenant AND id = @id", connection, transaction))
        {
            find.Parameters.AddWithValue("tenant", tenantId.Value);
            find.Parameters.AddWithValue("id", warehouseId);
            kind = await find.ExecuteScalarAsync(cancellationToken) as string;
        }
        if (kind is null) return OrderResult.NotFound;
        if (kind != "company") return OrderResult.InvalidData;
        await using (var delete = new NpgsqlCommand("DELETE FROM city_warehouses WHERE tenant_id = @tenant AND warehouse_id = @id", connection, transaction))
        {
            delete.Parameters.AddWithValue("tenant", tenantId.Value);
            delete.Parameters.AddWithValue("id", warehouseId);
            await delete.ExecuteNonQueryAsync(cancellationToken);
        }
        foreach (var city in cityIds)
        {
            // A city has one warehouse: it moves here from the one that had it.
            await using var upsert = new NpgsqlCommand("""
                INSERT INTO city_warehouses (tenant_id, city_id, warehouse_id) VALUES (@tenant, @city, @id)
                ON CONFLICT (tenant_id, city_id) DO UPDATE SET warehouse_id = EXCLUDED.warehouse_id, created_at = now()
                """, connection, transaction);
            upsert.Parameters.AddWithValue("tenant", tenantId.Value);
            upsert.Parameters.AddWithValue("city", city);
            upsert.Parameters.AddWithValue("id", warehouseId);
            await upsert.ExecuteNonQueryAsync(cancellationToken);
        }
        await AuditAsync(connection, transaction, tenantId, actorId, "warehouse.cities_set", warehouseId, cancellationToken);
        await transaction.CommitAsync(cancellationToken);
        return OrderResult.Success;
    }

    // The place of kind city at or above the customer's place (null when he has none).
    private const string CustomerCity = """
        (WITH RECURSIVE up AS (
            SELECT p.id, p.parent_id, p.kind FROM customers cc JOIN places p ON p.tenant_id = cc.tenant_id AND p.id = cc.place_id WHERE cc.tenant_id = @tenant AND cc.id = @customer
            UNION ALL
            SELECT p.id, p.parent_id, p.kind FROM places p JOIN up ON p.tenant_id = @tenant AND p.id = up.parent_id)
         SELECT id FROM up WHERE kind = 'city' LIMIT 1)
        """;

    public async Task<IReadOnlyList<WarehouseDto>?> ListWholesalersOfCustomerCityAsync(TenantId tenantId, Guid customerId, CancellationToken cancellationToken)
    {
        await using var connection = await dataSource.OpenConnectionAsync(cancellationToken);
        await using var transaction = await BeginAsync(connection, tenantId, null, cancellationToken);
        await using var command = new NpgsqlCommand($"""
            SELECT {CustomerCity}, w.id, w.code, w.name, w.status, w.kind, w.city_id, pl.name, w.address, w.phone, w.customer_id, c.name
            FROM (SELECT 1) one
            LEFT JOIN warehouses w ON w.tenant_id = @tenant AND w.status = 'active' AND w.kind = 'wholesaler' AND w.city_id = {CustomerCity}
            LEFT JOIN places pl ON pl.tenant_id = w.tenant_id AND pl.id = w.city_id
            LEFT JOIN customers c ON c.tenant_id = w.tenant_id AND c.id = w.customer_id
            ORDER BY w.code COLLATE "C"
            """, connection, transaction);
        command.Parameters.AddWithValue("tenant", tenantId.Value);
        command.Parameters.AddWithValue("customer", customerId);
        var items = new List<WarehouseDto>();
        await using var reader = await command.ExecuteReaderAsync(cancellationToken);
        while (await reader.ReadAsync(cancellationToken))
        {
            if (reader.IsDBNull(0)) return null;
            if (reader.IsDBNull(1)) continue;
            items.Add(new WarehouseDto(reader.GetGuid(1), reader.GetString(2), reader.GetString(3), reader.GetString(4), reader.GetString(5),
                reader.IsDBNull(6) ? null : reader.GetGuid(6), reader.IsDBNull(7) ? null : reader.GetString(7), reader.IsDBNull(8) ? null : reader.GetString(8), reader.IsDBNull(9) ? null : reader.GetString(9),
                reader.IsDBNull(10) ? null : reader.GetGuid(10), reader.IsDBNull(11) ? null : reader.GetString(11)));
        }
        return items;
    }

    public async Task<bool> WarehouseAllowedForOrderAsync(TenantId tenantId, Guid userId, Guid warehouseId, Guid? cityWarehouse, bool anyWarehouse, Guid? customerId, CancellationToken cancellationToken)
    {
        await using var connection = await dataSource.OpenConnectionAsync(cancellationToken);
        await using var transaction = await BeginAsync(connection, tenantId, null, cancellationToken);
        // A warehouse that does not exist is answered later by the order itself (NotFound); only a real one that is not allowed is refused here.
        await using var command = new NpgsqlCommand($"""
            SELECT NOT EXISTS (SELECT 1 FROM warehouses w WHERE w.tenant_id = @tenant AND w.id = @warehouse)
                OR EXISTS (SELECT 1 FROM warehouses w WHERE w.tenant_id = @tenant AND w.id = @warehouse AND (
                    (w.kind = 'company' AND (@any OR w.id = @cityWarehouse OR (@cityWarehouse IS NULL AND {AllowedCities})))
                    OR (w.kind <> 'company' AND ({AllowedCities} OR (@customer::uuid IS NOT NULL AND w.status = 'active' AND w.city_id IS NOT NULL AND w.city_id = {CustomerCity})))))
            """, connection, transaction);
        command.Parameters.AddWithValue("tenant", tenantId.Value);
        command.Parameters.AddWithValue("user", userId);
        command.Parameters.AddWithValue("warehouse", warehouseId);
        command.Parameters.AddWithValue("any", anyWarehouse);
        command.Parameters.Add(new NpgsqlParameter("customer", NpgsqlTypes.NpgsqlDbType.Uuid) { Value = (object?)customerId ?? DBNull.Value });
        command.Parameters.Add(new NpgsqlParameter("cityWarehouse", NpgsqlTypes.NpgsqlDbType.Uuid) { Value = (object?)cityWarehouse ?? DBNull.Value });
        return (bool)(await command.ExecuteScalarAsync(cancellationToken))!;
    }

    public async Task<IReadOnlyList<Guid>> ListUserCitiesAsync(TenantId tenantId, Guid userId, CancellationToken cancellationToken)
    {
        await using var connection = await dataSource.OpenConnectionAsync(cancellationToken);
        await using var transaction = await BeginAsync(connection, tenantId, null, cancellationToken);
        await using var command = new NpgsqlCommand("SELECT city_id FROM user_cities WHERE tenant_id = @tenant AND user_id = @user ORDER BY city_id", connection, transaction);
        command.Parameters.AddWithValue("tenant", tenantId.Value);
        command.Parameters.AddWithValue("user", userId);
        var ids = new List<Guid>();
        await using var reader = await command.ExecuteReaderAsync(cancellationToken);
        while (await reader.ReadAsync(cancellationToken)) ids.Add(reader.GetGuid(0));
        return ids;
    }

    public async Task<bool> ReplaceUserCitiesAsync(TenantId tenantId, UserId actorId, Guid userId, IReadOnlyList<Guid> cityIds, CancellationToken cancellationToken)
    {
        await using var connection = await dataSource.OpenConnectionAsync(cancellationToken);
        await using var transaction = await BeginAsync(connection, tenantId, actorId, cancellationToken);
        if (!await ExistsAsync(connection, transaction, "SELECT 1 FROM users WHERE tenant_id = @tenant AND id = @id", tenantId, userId, cancellationToken)) return false;
        await using (var delete = new NpgsqlCommand("DELETE FROM user_cities WHERE tenant_id = @tenant AND user_id = @user", connection, transaction))
        {
            delete.Parameters.AddWithValue("tenant", tenantId.Value);
            delete.Parameters.AddWithValue("user", userId);
            await delete.ExecuteNonQueryAsync(cancellationToken);
        }
        foreach (var city in cityIds)
        {
            await using var insert = new NpgsqlCommand("INSERT INTO user_cities (tenant_id, user_id, city_id) VALUES (@tenant, @user, @city)", connection, transaction);
            insert.Parameters.AddWithValue("tenant", tenantId.Value);
            insert.Parameters.AddWithValue("user", userId);
            insert.Parameters.AddWithValue("city", city);
            await insert.ExecuteNonQueryAsync(cancellationToken);
        }
        await AuditAsync(connection, transaction, tenantId, actorId, "user.cities_set", userId, cancellationToken);
        await transaction.CommitAsync(cancellationToken);
        return true;
    }

    // The customer a wholesaler warehouse is: must exist, be of type wholesaler, not archived, and not be the customer of another warehouse.
    public async Task<OrderResult> CheckWholesalerCustomerAsync(TenantId tenantId, Guid customerId, Guid? exceptWarehouse, CancellationToken cancellationToken)
    {
        await using var connection = await dataSource.OpenConnectionAsync(cancellationToken);
        await using var transaction = await BeginAsync(connection, tenantId, null, cancellationToken);
        await using var command = new NpgsqlCommand("""
            SELECT c.type, c.archived_at IS NOT NULL, EXISTS (SELECT 1 FROM warehouses w WHERE w.tenant_id = c.tenant_id AND w.customer_id = c.id AND w.id IS DISTINCT FROM @except)
            FROM customers c WHERE c.tenant_id = @tenant AND c.id = @id
            """, connection, transaction);
        command.Parameters.AddWithValue("tenant", tenantId.Value);
        command.Parameters.AddWithValue("id", customerId);
        command.Parameters.Add(new NpgsqlParameter("except", NpgsqlTypes.NpgsqlDbType.Uuid) { Value = (object?)exceptWarehouse ?? DBNull.Value });
        await using var reader = await command.ExecuteReaderAsync(cancellationToken);
        if (!await reader.ReadAsync(cancellationToken)) return OrderResult.NotFound;
        if (reader.GetString(0) != "Wholesaler" || reader.GetBoolean(1)) return OrderResult.InvalidData;
        return reader.GetBoolean(2) ? OrderResult.Conflict : OrderResult.Success;
    }

    public async Task<Guid?> CreateWarehouseAsync(TenantId tenantId, UserId actorId, SaveWarehouseRequest warehouse, CancellationToken cancellationToken)
    {
        await using var connection = await dataSource.OpenConnectionAsync(cancellationToken);
        await using var transaction = await BeginAsync(connection, tenantId, actorId, cancellationToken);
        var id = Guid.NewGuid();
        await using (var insert = new NpgsqlCommand("""
            INSERT INTO warehouses (id, tenant_id, code, name, status, kind, created_by, city_id, address, phone, customer_id) VALUES (@id, @tenant, @code, @name, @status, @kind, @actor, @city, @address, @phone, @customer)
            ON CONFLICT (tenant_id, code) DO NOTHING
            """, connection, transaction))
        {
            insert.Parameters.AddWithValue("id", id);
            insert.Parameters.AddWithValue("tenant", tenantId.Value);
            insert.Parameters.AddWithValue("code", warehouse.Code!);
            insert.Parameters.AddWithValue("name", warehouse.Name!);
            insert.Parameters.AddWithValue("status", warehouse.Status ?? "active");
            insert.Parameters.AddWithValue("kind", warehouse.Kind ?? "company");
            insert.Parameters.AddWithValue("actor", actorId.Value);
            AddPlace(insert, warehouse);
            if (await insert.ExecuteNonQueryAsync(cancellationToken) == 0) return null;
        }
        await AuditAsync(connection, transaction, tenantId, actorId, "warehouse.created", id, cancellationToken);
        await transaction.CommitAsync(cancellationToken);
        return id;
    }

    public async Task<bool> UpdateWarehouseAsync(TenantId tenantId, UserId actorId, Guid warehouseId, SaveWarehouseRequest warehouse, CancellationToken cancellationToken)
    {
        await using var connection = await dataSource.OpenConnectionAsync(cancellationToken);
        await using var transaction = await BeginAsync(connection, tenantId, actorId, cancellationToken);
        await using (var update = new NpgsqlCommand("""
            UPDATE warehouses SET name = @name, status = @status, city_id = @city, address = @address, phone = @phone, customer_id = CASE WHEN kind = 'wholesaler' THEN @customer END, intake_policy = COALESCE(@policy, intake_policy), updated_at = now() WHERE tenant_id = @tenant AND id = @id
            """, connection, transaction))
        {
            update.Parameters.AddWithValue("tenant", tenantId.Value);
            update.Parameters.AddWithValue("id", warehouseId);
            update.Parameters.AddWithValue("name", warehouse.Name!);
            update.Parameters.AddWithValue("status", warehouse.Status ?? "active");
            update.Parameters.AddWithValue("policy", (object?)warehouse.IntakePolicy ?? DBNull.Value);
            AddPlace(update, warehouse);
            if (await update.ExecuteNonQueryAsync(cancellationToken) == 0) return false;
        }
        await AuditAsync(connection, transaction, tenantId, actorId, "warehouse.updated", warehouseId, cancellationToken);
        await transaction.CommitAsync(cancellationToken);
        return true;
    }

    // City, address and phone of a warehouse (all optional).
    private static void AddPlace(NpgsqlCommand command, SaveWarehouseRequest warehouse)
    {
        command.Parameters.Add(new NpgsqlParameter("city", NpgsqlTypes.NpgsqlDbType.Uuid) { Value = (object?)warehouse.CityId ?? DBNull.Value });
        command.Parameters.Add(new NpgsqlParameter("address", NpgsqlTypes.NpgsqlDbType.Text) { Value = (object?)warehouse.Address ?? DBNull.Value });
        command.Parameters.Add(new NpgsqlParameter("phone", NpgsqlTypes.NpgsqlDbType.Text) { Value = (object?)warehouse.Phone ?? DBNull.Value });
        command.Parameters.Add(new NpgsqlParameter("customer", NpgsqlTypes.NpgsqlDbType.Uuid) { Value = (object?)warehouse.CustomerId ?? DBNull.Value });
    }

    public async Task<bool> CityExistsAsync(TenantId tenantId, Guid cityId, CancellationToken cancellationToken)
    {
        await using var connection = await dataSource.OpenConnectionAsync(cancellationToken);
        await using var transaction = await BeginAsync(connection, tenantId, null, cancellationToken);
        return await ExistsAsync(connection, transaction, "SELECT 1 FROM places WHERE tenant_id = @tenant AND id = @id AND kind = 'city' AND merged_into IS NULL", tenantId, cityId, cancellationToken);
    }

    public async Task<IReadOnlyList<StockMovementRowDto>> ListMovementsAsync(TenantId tenantId, Guid? onlyStaffOf, DateOnly? from, DateOnly? to, CancellationToken cancellationToken)
    {
        await using var connection = await dataSource.OpenConnectionAsync(cancellationToken);
        await using var transaction = await BeginAsync(connection, tenantId, null, cancellationToken);
        // A movement's day is its Iraq day. Opening = everything before from; In and Out = the movements of the period.
        await using var command = new NpgsqlCommand("""
            WITH days AS (
                SELECT m.warehouse_id, m.product_id, m.quantity, (m.created_at AT TIME ZONE 'Asia/Baghdad')::date AS day
                FROM stock_movements m
                WHERE m.tenant_id = @tenant
                  AND (@staff::uuid IS NULL OR EXISTS (SELECT 1 FROM warehouse_staff ws WHERE ws.tenant_id = m.tenant_id AND ws.warehouse_id = m.warehouse_id AND ws.user_id = @staff)))
            SELECT w.id, w.code, w.name, p.id, p.code, p.name, p.unit,
                   coalesce(sum(d.quantity) FILTER (WHERE @from::date IS NOT NULL AND d.day < @from::date), 0) AS opening,
                   coalesce(sum(d.quantity) FILTER (WHERE d.quantity > 0 AND (@from::date IS NULL OR d.day >= @from::date) AND (@to::date IS NULL OR d.day <= @to::date)), 0) AS incoming,
                   coalesce(sum(d.quantity) FILTER (WHERE d.quantity < 0 AND (@from::date IS NULL OR d.day >= @from::date) AND (@to::date IS NULL OR d.day <= @to::date)), 0) AS outgoing
            FROM days d
            JOIN warehouses w ON w.tenant_id = @tenant AND w.id = d.warehouse_id
            JOIN products p ON p.tenant_id = @tenant AND p.id = d.product_id
            GROUP BY w.id, w.code, w.name, p.id, p.code, p.name, p.unit
            HAVING coalesce(sum(d.quantity) FILTER (WHERE @from::date IS NOT NULL AND d.day < @from::date), 0) <> 0
                OR count(*) FILTER (WHERE (@from::date IS NULL OR d.day >= @from::date) AND (@to::date IS NULL OR d.day <= @to::date)) > 0
            ORDER BY w.code COLLATE "C", p.code COLLATE "C"
            LIMIT 20000
            """, connection, transaction);
        command.Parameters.AddWithValue("tenant", tenantId.Value);
        command.Parameters.Add(new NpgsqlParameter("staff", NpgsqlTypes.NpgsqlDbType.Uuid) { Value = (object?)onlyStaffOf ?? DBNull.Value });
        command.Parameters.Add(new NpgsqlParameter<DateTime?>("from", from?.ToDateTime(TimeOnly.MinValue)) { NpgsqlDbType = NpgsqlTypes.NpgsqlDbType.Date });
        command.Parameters.Add(new NpgsqlParameter<DateTime?>("to", to?.ToDateTime(TimeOnly.MinValue)) { NpgsqlDbType = NpgsqlTypes.NpgsqlDbType.Date });
        var rows = new List<StockMovementRowDto>();
        await using var reader = await command.ExecuteReaderAsync(cancellationToken);
        while (await reader.ReadAsync(cancellationToken))
        {
            var opening = reader.GetDecimal(7);
            var incoming = reader.GetDecimal(8);
            var outgoing = reader.GetDecimal(9);
            rows.Add(new StockMovementRowDto(reader.GetGuid(0), reader.GetString(1), reader.GetString(2), reader.GetGuid(3), reader.GetString(4), reader.GetString(5), reader.GetString(6),
                opening, incoming, outgoing, opening + incoming + outgoing));
        }
        return rows;
    }

    public async Task<IReadOnlyList<DailyCashRowDto>> DailyCashAsync(TenantId tenantId, DateOnly from, DateOnly to, CancellationToken cancellationToken)
    {
        // Each figure is grouped by its Iraq day and currency. Sales count on the day they were finalized; payments on the day they were recorded.
        var days = new SortedDictionary<(DateOnly Day, string Currency), (decimal Cash, decimal Credit, decimal Received, decimal PaidOut)>(
            Comparer<(DateOnly Day, string Currency)>.Create((a, b) => a.Day != b.Day ? a.Day.CompareTo(b.Day) : string.CompareOrdinal(a.Currency, b.Currency)));
        await using var connection = await dataSource.OpenConnectionAsync(cancellationToken);
        await using var transaction = await BeginAsync(connection, tenantId, null, cancellationToken);
        await using (var sales = new NpgsqlCommand("""
            SELECT (o.finalized_at AT TIME ZONE 'Asia/Baghdad')::date, o.currency, o.payment_type, sum(coalesce(o.gross_total, o.total))
            FROM orders o
            WHERE o.tenant_id = @tenant AND o.finalized_at IS NOT NULL AND o.status <> 'cancelled'
              AND (o.finalized_at AT TIME ZONE 'Asia/Baghdad')::date BETWEEN @from::date AND @to::date
            GROUP BY 1, 2, 3
            """, connection, transaction))
        {
            sales.Parameters.AddWithValue("tenant", tenantId.Value);
            sales.Parameters.Add(new NpgsqlParameter<DateTime>("from", from.ToDateTime(TimeOnly.MinValue)) { NpgsqlDbType = NpgsqlTypes.NpgsqlDbType.Date });
            sales.Parameters.Add(new NpgsqlParameter<DateTime>("to", to.ToDateTime(TimeOnly.MinValue)) { NpgsqlDbType = NpgsqlTypes.NpgsqlDbType.Date });
            await using var reader = await sales.ExecuteReaderAsync(cancellationToken);
            while (await reader.ReadAsync(cancellationToken))
            {
                var key = (reader.GetFieldValue<DateOnly>(0), reader.GetString(1));
                var entry = days.GetValueOrDefault(key);
                var amount = reader.GetDecimal(3);
                if (reader.GetString(2) == "cash") entry.Cash += amount; else entry.Credit += amount;
                days[key] = entry;
            }
        }
        await using (var money = new NpgsqlCommand("""
            SELECT (p.created_at AT TIME ZONE 'Asia/Baghdad')::date, p.currency, p.direction, sum(p.amount)
            FROM payments p
            WHERE p.tenant_id = @tenant
              AND ((p.direction = 'in' AND p.status IN ('collected', 'confirmed')) OR (p.direction = 'out' AND p.status = 'confirmed'))
              AND (p.created_at AT TIME ZONE 'Asia/Baghdad')::date BETWEEN @from::date AND @to::date
            GROUP BY 1, 2, 3
            """, connection, transaction))
        {
            money.Parameters.AddWithValue("tenant", tenantId.Value);
            money.Parameters.Add(new NpgsqlParameter<DateTime>("from", from.ToDateTime(TimeOnly.MinValue)) { NpgsqlDbType = NpgsqlTypes.NpgsqlDbType.Date });
            money.Parameters.Add(new NpgsqlParameter<DateTime>("to", to.ToDateTime(TimeOnly.MinValue)) { NpgsqlDbType = NpgsqlTypes.NpgsqlDbType.Date });
            await using var reader = await money.ExecuteReaderAsync(cancellationToken);
            while (await reader.ReadAsync(cancellationToken))
            {
                var key = (reader.GetFieldValue<DateOnly>(0), reader.GetString(1));
                var entry = days.GetValueOrDefault(key);
                var amount = reader.GetDecimal(3);
                if (reader.GetString(2) == "in") entry.Received += amount; else entry.PaidOut += amount;
                days[key] = entry;
            }
        }
        return days.Select(kv => new DailyCashRowDto(kv.Key.Day, kv.Key.Currency, kv.Value.Cash, kv.Value.Credit, kv.Value.Received, kv.Value.PaidOut)).ToList();
    }

    public async Task<IReadOnlyList<ExpiringBatchDto>> ListExpiringAsync(TenantId tenantId, Guid? onlyStaffOf, int days, CancellationToken cancellationToken)
    {
        await using var connection = await dataSource.OpenConnectionAsync(cancellationToken);
        await using var transaction = await BeginAsync(connection, tenantId, null, cancellationToken);
        // Today is the Iraq day. The no-expiry batch (NOBATCH, 9999-12-31) is left out: it has no date to warn about.
        await using var command = new NpgsqlCommand("""
            SELECT w.id, w.code, w.name, p.id, p.code, p.name, p.unit, b.batch_number, b.expiry_date, b.quantity,
                   (b.expiry_date - (now() AT TIME ZONE 'Asia/Baghdad')::date)::int AS days_left
            FROM stock_batches b
            JOIN warehouses w ON w.tenant_id = b.tenant_id AND w.id = b.warehouse_id AND w.status = 'active' AND w.kind = 'company'
            JOIN products p ON p.tenant_id = b.tenant_id AND p.id = b.product_id
            WHERE b.tenant_id = @tenant AND b.quantity > 0 AND b.expiry_date < DATE '9999-12-31'
              AND b.expiry_date <= (now() AT TIME ZONE 'Asia/Baghdad')::date + @days::int
              AND (@staff::uuid IS NULL OR EXISTS (SELECT 1 FROM warehouse_staff ws WHERE ws.tenant_id = w.tenant_id AND ws.warehouse_id = w.id AND ws.user_id = @staff))
            ORDER BY b.expiry_date, w.code COLLATE "C", p.code COLLATE "C", b.batch_number COLLATE "C"
            LIMIT 20000
            """, connection, transaction);
        command.Parameters.AddWithValue("tenant", tenantId.Value);
        command.Parameters.AddWithValue("days", days);
        command.Parameters.Add(new NpgsqlParameter("staff", NpgsqlTypes.NpgsqlDbType.Uuid) { Value = (object?)onlyStaffOf ?? DBNull.Value });
        var rows = new List<ExpiringBatchDto>();
        await using var reader = await command.ExecuteReaderAsync(cancellationToken);
        while (await reader.ReadAsync(cancellationToken))
            rows.Add(new ExpiringBatchDto(reader.GetGuid(0), reader.GetString(1), reader.GetString(2), reader.GetGuid(3), reader.GetString(4), reader.GetString(5), reader.GetString(6),
                reader.GetString(7), reader.GetFieldValue<DateOnly>(8), reader.GetDecimal(9), reader.GetInt32(10)));
        return rows;
    }

    public async Task<IReadOnlyList<WarehouseStockDto>> ListStockAsync(TenantId tenantId, Guid? onlyStaffOf, CancellationToken cancellationToken)
    {
        await using var connection = await dataSource.OpenConnectionAsync(cancellationToken);
        await using var transaction = await BeginAsync(connection, tenantId, null, cancellationToken);
        await using var command = new NpgsqlCommand("""
            SELECT w.id, w.code, w.name, w.city_id, pl.name, p.id, p.code, p.name, p.unit, coalesce(s.quantity, 0), s.quantity IS NOT NULL, p.expiry_date, p.min_stock,
                   coalesce((SELECT sum(oi.quantity) FROM order_items oi JOIN orders o ON o.tenant_id = oi.tenant_id AND o.id = oi.order_id WHERE o.tenant_id = w.tenant_id AND o.warehouse_id = w.id AND oi.product_id = p.id AND o.status IN ('placed', 'preparing', 'ready')), 0),
                   (SELECT ph.photo_key FROM product_photos ph WHERE ph.tenant_id = p.tenant_id AND ph.product_id = p.id),
                   coalesce((SELECT d.quantity FROM warehouse_damaged_stock d WHERE d.tenant_id = w.tenant_id AND d.warehouse_id = w.id AND d.product_id = p.id), 0), p.barcode
            FROM warehouses w
            JOIN products p ON p.tenant_id = w.tenant_id
            LEFT JOIN warehouse_stock s ON s.tenant_id = w.tenant_id AND s.warehouse_id = w.id AND s.product_id = p.id
            LEFT JOIN places pl ON pl.tenant_id = w.tenant_id AND pl.id = w.city_id
            WHERE w.tenant_id = @tenant AND w.status = 'active' AND w.kind = 'company' AND p.status = 'active'
              AND (@staff::uuid IS NULL OR EXISTS (SELECT 1 FROM warehouse_staff ws WHERE ws.tenant_id = w.tenant_id AND ws.warehouse_id = w.id AND ws.user_id = @staff))
            ORDER BY w.code COLLATE "C", p.code COLLATE "C"
            LIMIT 20000
            """, connection, transaction);
        command.Parameters.AddWithValue("tenant", tenantId.Value);
        command.Parameters.Add(new NpgsqlParameter("staff", NpgsqlTypes.NpgsqlDbType.Uuid) { Value = (object?)onlyStaffOf ?? DBNull.Value });
        var items = new List<WarehouseStockDto>();
        await using var reader = await command.ExecuteReaderAsync(cancellationToken);
        while (await reader.ReadAsync(cancellationToken))
            items.Add(new WarehouseStockDto(reader.GetGuid(0), reader.GetString(1), reader.GetString(2), reader.IsDBNull(3) ? null : reader.GetGuid(3), reader.IsDBNull(4) ? null : reader.GetString(4),
                reader.GetGuid(5), reader.GetString(6), reader.GetString(7), reader.GetString(8), reader.GetDecimal(9), reader.GetBoolean(10),
                reader.IsDBNull(11) ? null : reader.GetFieldValue<DateOnly>(11), reader.IsDBNull(12) ? null : reader.GetDecimal(12), reader.GetDecimal(13), reader.IsDBNull(14) ? null : reader.GetString(14), reader.GetDecimal(15), reader.IsDBNull(16) ? null : reader.GetString(16)));
        return items;
    }

    public async Task<OrderResult> SetStockAsync(TenantId tenantId, UserId actorId, Guid warehouseId, Guid productId, decimal quantity, Guid? onlyStaffOf, CancellationToken cancellationToken, string? batchNumber = null, DateOnly? expiryDate = null,
        WorkApproval? approval = null, decimal? countedFrom = null)
    {
        // A count is never negative (the application layer refuses it too); stock_move would only clamp it, so it is refused here.
        if (quantity < 0) return OrderResult.InvalidData;
        await using var connection = await dataSource.OpenConnectionAsync(cancellationToken);
        await using var transaction = await BeginAsync(connection, tenantId, actorId, cancellationToken);
        // Plan step 5.132: the change goes through stock_move, so the batches and the history follow the count (a rise is a batch without a number, a fall leaves first-expiry-first).
        await using (var allowed = new NpgsqlCommand("""
            SELECT 1 FROM warehouses w JOIN products p ON p.tenant_id = w.tenant_id
            WHERE w.tenant_id = @tenant AND w.id = @warehouse AND w.status = 'active' AND w.kind = 'company' AND p.id = @product AND p.status = 'active'
              AND (@staff::uuid IS NULL OR EXISTS (SELECT 1 FROM warehouse_staff ws WHERE ws.tenant_id = w.tenant_id AND ws.warehouse_id = w.id AND ws.user_id = @staff))
            """, connection, transaction))
        {
            allowed.Parameters.AddWithValue("tenant", tenantId.Value);
            allowed.Parameters.AddWithValue("warehouse", warehouseId);
            allowed.Parameters.AddWithValue("product", productId);
            allowed.Parameters.Add(new NpgsqlParameter("staff", NpgsqlTypes.NpgsqlDbType.Uuid) { Value = (object?)onlyStaffOf ?? DBNull.Value });
            if (await allowed.ExecuteScalarAsync(cancellationToken) is null) return OrderResult.NotFound;
        }
        await using (var create = new NpgsqlCommand("""
            INSERT INTO warehouse_stock (tenant_id, warehouse_id, product_id, quantity, updated_by) VALUES (@tenant, @warehouse, @product, 0, @actor)
            ON CONFLICT (tenant_id, warehouse_id, product_id) DO NOTHING
            """, connection, transaction))
        {
            create.Parameters.AddWithValue("tenant", tenantId.Value);
            create.Parameters.AddWithValue("warehouse", warehouseId);
            create.Parameters.AddWithValue("product", productId);
            create.Parameters.AddWithValue("actor", actorId.Value);
            await create.ExecuteNonQueryAsync(cancellationToken);
        }
        decimal current;
        await using (var lockRow = new NpgsqlCommand("""
            SELECT quantity FROM warehouse_stock WHERE tenant_id = @tenant AND warehouse_id = @warehouse AND product_id = @product FOR UPDATE
            """, connection, transaction))
        {
            lockRow.Parameters.AddWithValue("tenant", tenantId.Value);
            lockRow.Parameters.AddWithValue("warehouse", warehouseId);
            lockRow.Parameters.AddWithValue("product", productId);
            current = (decimal)(await lockRow.ExecuteScalarAsync(cancellationToken))!;
        }
        // Step 5.170: a correction of the stock may need an approval. What was sold or received since the count stays: only the difference that was found is added.
        if (approval is null && quantity != current && await WorkRequests.NeedsAsync(transaction, tenantId, "stock_correction", null, actorId, cancellationToken)) return OrderResult.ApprovalRequired;
        if (approval is not null)
        {
            if (!await WorkRequests.ApproveAsync(transaction, tenantId, approval, cancellationToken)) return OrderResult.Conflict;
            quantity = current + quantity - (countedFrom ?? current);
            if (quantity < 0) return OrderResult.Conflict;
        }
        // Plan step 5.140b: a warehouse with the require_batch policy takes in a product that tracks expiry only with its batch and expiry day.
        if (quantity > current)
        {
            await using var policy = new NpgsqlCommand(@"SELECT w.intake_policy, p.tracks_expiry FROM warehouses w JOIN products p ON p.tenant_id = w.tenant_id AND p.id = @product WHERE w.tenant_id = @tenant AND w.id = @warehouse", connection, transaction);
            policy.Parameters.AddWithValue("tenant", tenantId.Value);
            policy.Parameters.AddWithValue("warehouse", warehouseId);
            policy.Parameters.AddWithValue("product", productId);
            await using var read = await policy.ExecuteReaderAsync(cancellationToken);
            var requireBatch = await read.ReadAsync(cancellationToken) && read.GetString(0) == "require_batch" && read.GetBoolean(1);
            await read.CloseAsync();
            if (requireBatch && batchNumber is null) return OrderResult.InvalidData;
        }
        await StockMoves.MoveAsync(connection, transaction, tenantId, actorId, warehouseId, productId, quantity - current, StockMoves.Kind.Count, create: true,
            refType: "count", refId: null, batch: batchNumber, expiry: expiryDate, note: null, cancellationToken);
        await AuditAsync(connection, transaction, tenantId, actorId, "warehouse.stock_set", warehouseId, cancellationToken);
        await transaction.CommitAsync(cancellationToken);
        return OrderResult.Success;
    }

    public async Task<OrderResult> WriteOffAsync(TenantId tenantId, UserId actorId, Guid warehouseId, Guid productId, decimal quantity, string reason, string? note, Guid? onlyStaffOf, CancellationToken cancellationToken, WorkApproval? approval = null)
    {
        await using var connection = await dataSource.OpenConnectionAsync(cancellationToken);
        await using var transaction = await BeginAsync(connection, tenantId, actorId, cancellationToken);
        decimal current;
        // The row of the stock is locked so two write-offs cannot take the same goods; a warehouse worker only reaches the warehouses they work in.
        await using (var lockRow = new NpgsqlCommand("""
            SELECT s.quantity FROM warehouse_stock s JOIN warehouses w ON w.tenant_id = s.tenant_id AND w.id = s.warehouse_id
            WHERE s.tenant_id = @tenant AND s.warehouse_id = @warehouse AND s.product_id = @product AND w.status = 'active' AND w.kind = 'company'
              AND (@staff::uuid IS NULL OR EXISTS (SELECT 1 FROM warehouse_staff ws WHERE ws.tenant_id = w.tenant_id AND ws.warehouse_id = w.id AND ws.user_id = @staff))
            FOR UPDATE OF s
            """, connection, transaction))
        {
            lockRow.Parameters.AddWithValue("tenant", tenantId.Value);
            lockRow.Parameters.AddWithValue("warehouse", warehouseId);
            lockRow.Parameters.AddWithValue("product", productId);
            lockRow.Parameters.Add(new NpgsqlParameter("staff", NpgsqlTypes.NpgsqlDbType.Uuid) { Value = (object?)onlyStaffOf ?? DBNull.Value });
            if (await lockRow.ExecuteScalarAsync(cancellationToken) is not decimal found) return OrderResult.NotFound;
            current = found;
        }
        if (quantity > current) return OrderResult.Conflict;
        if (approval is null ? await WorkRequests.NeedsAsync(transaction, tenantId, "stock_correction", null, actorId, cancellationToken) : !await WorkRequests.ApproveAsync(transaction, tenantId, approval, cancellationToken))
            return approval is null ? OrderResult.ApprovalRequired : OrderResult.Conflict;
        // Plan step 5.132: the goods leave the counted stock first-expiry-first; "damaged" is kind damage, "expired" is kind writeoff.
        await StockMoves.MoveAsync(connection, transaction, tenantId, actorId, warehouseId, productId, -quantity,
            reason == "damaged" ? StockMoves.Kind.Damage : StockMoves.Kind.Writeoff, create: false, refType: "writeoff", refId: null, batch: null, expiry: null, note: note, cancellationToken);
        await using (var move = new NpgsqlCommand("""
            INSERT INTO warehouse_damaged_stock (tenant_id, warehouse_id, product_id, quantity, updated_by) VALUES (@tenant, @warehouse, @product, @qty, @actor)
            ON CONFLICT (tenant_id, warehouse_id, product_id) DO UPDATE SET quantity = warehouse_damaged_stock.quantity + EXCLUDED.quantity, updated_at = now(), updated_by = EXCLUDED.updated_by;
            INSERT INTO warehouse_writeoffs (tenant_id, warehouse_id, product_id, quantity, reason, note, created_by) VALUES (@tenant, @warehouse, @product, @qty, @reason, @note, @actor);
            """, connection, transaction))
        {
            move.Parameters.AddWithValue("tenant", tenantId.Value);
            move.Parameters.AddWithValue("warehouse", warehouseId);
            move.Parameters.AddWithValue("product", productId);
            move.Parameters.AddWithValue("actor", actorId.Value);
            move.Parameters.Add(new NpgsqlParameter("qty", NpgsqlTypes.NpgsqlDbType.Numeric) { Value = quantity });
            move.Parameters.AddWithValue("reason", reason);
            move.Parameters.Add(new NpgsqlParameter("note", NpgsqlTypes.NpgsqlDbType.Text) { Value = (object?)note ?? DBNull.Value });
            await move.ExecuteNonQueryAsync(cancellationToken);
        }
        await AuditAsync(connection, transaction, tenantId, actorId, "warehouse.write_off", warehouseId, cancellationToken);
        await transaction.CommitAsync(cancellationToken);
        return OrderResult.Success;
    }

    public async Task<OrderResult> SetDamagedAsync(TenantId tenantId, UserId actorId, Guid warehouseId, Guid productId, decimal quantity, Guid? onlyStaffOf, CancellationToken cancellationToken)
    {
        await using var connection = await dataSource.OpenConnectionAsync(cancellationToken);
        await using var transaction = await BeginAsync(connection, tenantId, actorId, cancellationToken);
        await using (var upsert = new NpgsqlCommand("""
            INSERT INTO warehouse_damaged_stock (tenant_id, warehouse_id, product_id, quantity, updated_by)
            SELECT w.tenant_id, w.id, p.id, @qty, @actor FROM warehouses w JOIN products p ON p.tenant_id = w.tenant_id
            WHERE w.tenant_id = @tenant AND w.id = @warehouse AND w.status = 'active' AND w.kind = 'company' AND p.id = @product
              AND (@staff::uuid IS NULL OR EXISTS (SELECT 1 FROM warehouse_staff ws WHERE ws.tenant_id = w.tenant_id AND ws.warehouse_id = w.id AND ws.user_id = @staff))
            ON CONFLICT (tenant_id, warehouse_id, product_id) DO UPDATE SET quantity = EXCLUDED.quantity, updated_at = now(), updated_by = EXCLUDED.updated_by
            """, connection, transaction))
        {
            upsert.Parameters.AddWithValue("tenant", tenantId.Value);
            upsert.Parameters.AddWithValue("warehouse", warehouseId);
            upsert.Parameters.AddWithValue("product", productId);
            upsert.Parameters.AddWithValue("actor", actorId.Value);
            upsert.Parameters.Add(new NpgsqlParameter("qty", NpgsqlTypes.NpgsqlDbType.Numeric) { Value = quantity });
            upsert.Parameters.Add(new NpgsqlParameter("staff", NpgsqlTypes.NpgsqlDbType.Uuid) { Value = (object?)onlyStaffOf ?? DBNull.Value });
            if (await upsert.ExecuteNonQueryAsync(cancellationToken) == 0) return OrderResult.NotFound;
        }
        await AuditAsync(connection, transaction, tenantId, actorId, "warehouse.damaged_set", warehouseId, cancellationToken);
        await transaction.CommitAsync(cancellationToken);
        return OrderResult.Success;
    }

    public async Task<(OrderResult Result, CreatedOrderDto? Order)> CreateAsync(TenantId tenantId, UserId actorId, NewOrder order, CancellationToken cancellationToken)
    {
        await using var connection = await dataSource.OpenConnectionAsync(cancellationToken);
        await using var transaction = await BeginAsync(connection, tenantId, actorId, cancellationToken);

        // A retry of the same send gives back the order that exists.
        await using (var again = new NpgsqlCommand("""
            SELECT id, number, currency, total, created_by, customer_id FROM orders WHERE tenant_id = @tenant AND client_ref = @ref
            """, connection, transaction))
        {
            again.Parameters.AddWithValue("tenant", tenantId.Value);
            again.Parameters.AddWithValue("ref", order.ClientRef);
            await using var reader = await again.ExecuteReaderAsync(cancellationToken);
            if (await reader.ReadAsync(cancellationToken))
            {
                return reader.GetGuid(4) == actorId.Value && reader.GetGuid(5) == order.CustomerId
                    ? (OrderResult.Success, new CreatedOrderDto(reader.GetGuid(0), FormatNumber(reader.GetInt64(1)), reader.GetString(2), reader.GetDecimal(3), true))
                    : (OrderResult.Conflict, null);
            }
        }

        string? warehouseStatus;
        await using (var warehouse = new NpgsqlCommand("SELECT status FROM warehouses WHERE tenant_id = @tenant AND id = @id", connection, transaction))
        {
            warehouse.Parameters.AddWithValue("tenant", tenantId.Value);
            warehouse.Parameters.AddWithValue("id", order.WarehouseId);
            warehouseStatus = await warehouse.ExecuteScalarAsync(cancellationToken) as string;
        }
        if (warehouseStatus is null) return (OrderResult.NotFound, null);
        if (warehouseStatus != "active") return (OrderResult.InvalidData, null);

        // A product counted in the chosen warehouse: its stock there minus the open orders of that warehouse is what is free; an order for more is placed anyway and the sender is warned
        // (owner request 2026-11-13). A product nobody counted in that warehouse has no limit. Stock lives only in the warehouses (plan step 5.53): nothing is taken here, the hand-over takes it.
        var warnings = new List<string>();
        foreach (var taken in order.Lines.GroupBy(l => l.ProductId).OrderBy(g => g.Key))
        {
            var needed = taken.Sum(l => l.Quantity);
            await using var counted = new NpgsqlCommand("""
                SELECT ws.quantity - coalesce((SELECT sum(oi.quantity + oi.bonus_quantity) FROM order_items oi JOIN orders o ON o.tenant_id = oi.tenant_id AND o.id = oi.order_id
                                               WHERE o.tenant_id = ws.tenant_id AND o.warehouse_id = ws.warehouse_id AND oi.product_id = ws.product_id AND o.status IN ('placed', 'preparing', 'ready')), 0)
                FROM warehouse_stock ws WHERE ws.tenant_id = @tenant AND ws.warehouse_id = @warehouse AND ws.product_id = @product
                """, connection, transaction);
            counted.Parameters.AddWithValue("tenant", tenantId.Value);
            counted.Parameters.AddWithValue("warehouse", order.WarehouseId);
            counted.Parameters.AddWithValue("product", taken.Key);
            if (await counted.ExecuteScalarAsync(cancellationToken) is decimal free && free < needed) warnings.Add(taken.First().ProductCode);
        }

        long number;
        await using (var counter = new NpgsqlCommand("""
            INSERT INTO order_counters (tenant_id, last_number) VALUES (@tenant, 1)
            ON CONFLICT (tenant_id) DO UPDATE SET last_number = order_counters.last_number + 1
            RETURNING last_number
            """, connection, transaction))
        {
            counter.Parameters.AddWithValue("tenant", tenantId.Value);
            number = Convert.ToInt64(await counter.ExecuteScalarAsync(cancellationToken));
        }

        var id = Guid.NewGuid();
        try
        {
            await using (var insert = new NpgsqlCommand("""
                INSERT INTO orders (id, tenant_id, number, customer_id, visit_id, warehouse_id, created_by, currency, total, note, client_ref)
                VALUES (@id, @tenant, @number, @customer, @visit, @warehouse, @actor, @currency, @total, @note, @ref)
                """, connection, transaction))
            {
                insert.Parameters.AddWithValue("id", id);
                insert.Parameters.AddWithValue("tenant", tenantId.Value);
                insert.Parameters.AddWithValue("number", number);
                insert.Parameters.AddWithValue("customer", order.CustomerId);
                insert.Parameters.Add(new NpgsqlParameter("visit", NpgsqlTypes.NpgsqlDbType.Uuid) { Value = (object?)order.VisitId ?? DBNull.Value });
                insert.Parameters.AddWithValue("warehouse", order.WarehouseId);
                insert.Parameters.AddWithValue("actor", actorId.Value);
                insert.Parameters.AddWithValue("currency", order.Currency);
                insert.Parameters.AddWithValue("total", order.Total);
                insert.Parameters.Add(new NpgsqlParameter("note", NpgsqlTypes.NpgsqlDbType.Text) { Value = (object?)order.Note ?? DBNull.Value });
                insert.Parameters.AddWithValue("ref", order.ClientRef);
                await insert.ExecuteNonQueryAsync(cancellationToken);
            }
            var lineNo = 0;
            foreach (var line in order.Lines)
            {
                lineNo++;
                await using var item = new NpgsqlCommand("""
                    INSERT INTO order_items (tenant_id, order_id, line_no, product_id, product_code, product_name, unit, quantity, list_price, unit_price, line_total, discounts, legacy_stock_taken)
                    VALUES (@tenant, @order, @line, @product, @code, @name, @unit, @quantity, @list, @price, @total, @discounts::jsonb, @legacy)
                    """, connection, transaction);
                item.Parameters.AddWithValue("tenant", tenantId.Value);
                item.Parameters.AddWithValue("order", id);
                item.Parameters.AddWithValue("line", lineNo);
                item.Parameters.AddWithValue("product", line.ProductId);
                item.Parameters.AddWithValue("code", line.ProductCode);
                item.Parameters.AddWithValue("name", line.ProductName);
                item.Parameters.AddWithValue("unit", line.Unit);
                item.Parameters.AddWithValue("quantity", line.Quantity);
                item.Parameters.AddWithValue("list", line.ListPrice);
                item.Parameters.AddWithValue("price", line.UnitPrice);
                item.Parameters.AddWithValue("total", line.LineTotal);
                item.Parameters.AddWithValue("discounts", JsonSerializer.Serialize(line.Discounts, Json));
                item.Parameters.AddWithValue("legacy", false);   // stock lives in the warehouses only (step 5.53)
                await item.ExecuteNonQueryAsync(cancellationToken);
            }
        }
        catch (PostgresException e) when (e.SqlState == PostgresErrorCodes.UniqueViolation)
        {
            // The same ClientRef arrived twice at the same moment; the sender retries and gets the order that won.
            return (OrderResult.Conflict, null);
        }
        await AddHistoryAsync(connection, transaction, tenantId, id, "placed", actorId, null, cancellationToken);
        await AuditAsync(connection, transaction, tenantId, actorId, "order.created", id, cancellationToken);
        var credit = await CreditWarningsAsync(connection, transaction, tenantId, order, cancellationToken);
        await transaction.CommitAsync(cancellationToken);
        return (OrderResult.Success, new CreatedOrderDto(id, FormatNumber(number), order.Currency, order.Total, false, StockWarnings: warnings.Count > 0 ? warnings : null, CreditWarnings: credit.Count > 0 ? credit : null));
    }

    // Tenant: all; region: the customers of the region, the ones the user owns and the orders the user placed; own: the user's own orders and customers.
    private static string ScopeFilter(AccessScope scope) => (scope.Scope switch
    {
        DataScope.Tenant => "TRUE",
        DataScope.Region when scope.RegionId is not null => "(o.created_by = @actor OR c.owner_user_id = @actor OR c.region_id = @scopeRegion)",
        _ => "(o.created_by = @actor OR c.owner_user_id = @actor)"
    }) + scope.DoctorFilter("c.type");

    private static void AddScope(NpgsqlCommand command, AccessScope scope)
    {
        command.Parameters.AddWithValue("actor", scope.ActorId.Value);
        command.Parameters.Add(new NpgsqlParameter("scopeRegion", NpgsqlTypes.NpgsqlDbType.Uuid) { Value = (object?)scope.RegionId ?? DBNull.Value });
    }

    private const string OrderColumns = """
        o.id, o.number, o.customer_id, c.code, c.name, o.visit_id, o.warehouse_id, w.name, o.created_by, u.email, o.status, o.currency, o.total,
        o.note, o.cancel_reason, o.created_at, o.driver_id, d.email, o.discount_percent, o.gross_total, o.finalized_at, fu.email, o.payment_type, o.invoice_number, o.invoice_year,
        (SELECT coalesce(sum(p.amount), 0) FROM payments p WHERE p.tenant_id = o.tenant_id AND p.order_id = o.id AND p.direction = 'in' AND p.status IN ('collected', 'confirmed') AND p.currency = o.currency)
        """;

    private const string OrderJoins = """
        FROM orders o
        JOIN customers c ON c.tenant_id = o.tenant_id AND c.id = o.customer_id
        JOIN warehouses w ON w.tenant_id = o.tenant_id AND w.id = o.warehouse_id
        LEFT JOIN users u ON u.tenant_id = o.tenant_id AND u.id = o.created_by
        LEFT JOIN users d ON d.tenant_id = o.tenant_id AND d.id = o.driver_id
        LEFT JOIN users fu ON fu.tenant_id = o.tenant_id AND fu.id = o.finalized_by
        """;

    private static OrderDto ReadOrder(NpgsqlDataReader reader) => new(reader.GetGuid(0), FormatNumber(reader.GetInt64(1)), reader.GetGuid(2), reader.GetString(3), reader.GetString(4),
        reader.IsDBNull(5) ? null : reader.GetGuid(5), reader.GetGuid(6), reader.GetString(7), reader.GetGuid(8), reader.IsDBNull(9) ? null : reader.GetString(9),
        reader.GetString(10), reader.GetString(11), reader.GetDecimal(12), reader.IsDBNull(13) ? null : reader.GetString(13), reader.IsDBNull(14) ? null : reader.GetString(14),
        reader.GetFieldValue<DateTimeOffset>(15), Array.Empty<OrderLineDto>(), reader.IsDBNull(16) ? null : reader.GetGuid(16), reader.IsDBNull(17) ? null : reader.GetString(17),
        DiscountPercent: reader.GetDecimal(18), GrossTotal: reader.IsDBNull(19) ? null : reader.GetDecimal(19), FinalizedAt: reader.IsDBNull(20) ? null : reader.GetFieldValue<DateTimeOffset>(20), FinalizedByEmail: reader.IsDBNull(21) ? null : reader.GetString(21),
        PaymentType: reader.GetString(22), InvoiceNumber: reader.IsDBNull(23) ? null : reader.GetInt64(23), InvoiceYear: reader.IsDBNull(24) ? null : reader.GetInt32(24),
        PaidAmount: reader.GetDecimal(25));

    public async Task<OrderDto?> GetAsync(TenantId tenantId, Guid orderId, AccessScope scope, CancellationToken cancellationToken)
    {
        await using var connection = await dataSource.OpenConnectionAsync(cancellationToken);
        await using var transaction = await BeginAsync(connection, tenantId, null, cancellationToken);
        OrderDto? order;
        await using (var command = new NpgsqlCommand($"SELECT {OrderColumns} {OrderJoins} WHERE o.tenant_id = @tenant AND o.id = @id AND {ScopeFilter(scope)}", connection, transaction))
        {
            command.Parameters.AddWithValue("tenant", tenantId.Value);
            command.Parameters.AddWithValue("id", orderId);
            AddScope(command, scope);
            await using var reader = await command.ExecuteReaderAsync(cancellationToken);
            order = await reader.ReadAsync(cancellationToken) ? ReadOrder(reader) : null;
        }
        return order is null ? null : await LoadDetailsAsync(connection, transaction, tenantId, order, cancellationToken);
    }

    // The lines (with what the warehouse prepared) and the steps of one order.
    private static async Task<OrderDto> LoadDetailsAsync(NpgsqlConnection connection, NpgsqlTransaction transaction, TenantId tenantId, OrderDto order, CancellationToken cancellationToken)
    {
        var orderId = order.Id;
        var lines = new List<OrderLineDto>();
        await using (var items = new NpgsqlCommand("""
            SELECT line_no, product_id, product_code, product_name, unit, quantity, list_price, unit_price, line_total, discounts::text, prepared_quantity, shortage_reason, delivered_quantity, delivery_reason, bonus_quantity,
                   (SELECT p.bonus_percent FROM products p WHERE p.tenant_id = order_items.tenant_id AND p.id = order_items.product_id), batch_number, expiry_date,
                   (SELECT ph.photo_key FROM product_photos ph WHERE ph.tenant_id = order_items.tenant_id AND ph.product_id = order_items.product_id)
            FROM order_items WHERE tenant_id = @tenant AND order_id = @id ORDER BY line_no
            """, connection, transaction))
        {
            items.Parameters.AddWithValue("tenant", tenantId.Value);
            items.Parameters.AddWithValue("id", orderId);
            await using var reader = await items.ExecuteReaderAsync(cancellationToken);
            while (await reader.ReadAsync(cancellationToken))
                lines.Add(new OrderLineDto(reader.GetInt32(0), reader.GetGuid(1), reader.GetString(2), reader.GetString(3), reader.GetString(4), reader.GetDecimal(5),
                    reader.GetDecimal(6), reader.GetDecimal(7), reader.GetDecimal(8),
                    JsonSerializer.Deserialize<List<AppliedDiscountDto>>(reader.GetString(9), Json) ?? new List<AppliedDiscountDto>(),
                    reader.IsDBNull(10) ? null : reader.GetDecimal(10), reader.IsDBNull(11) ? null : reader.GetString(11),
                    reader.IsDBNull(12) ? null : reader.GetDecimal(12), reader.IsDBNull(13) ? null : reader.GetString(13), reader.GetDecimal(14),
                    reader.IsDBNull(15) ? null : reader.GetDecimal(15),
                    reader.IsDBNull(16) ? null : reader.GetString(16), reader.IsDBNull(17) ? null : reader.GetFieldValue<DateOnly>(17),
                    reader.IsDBNull(18) ? null : reader.GetString(18)));
        }
        var history = new List<OrderHistoryDto>();
        await using (var steps = new NpgsqlCommand("""
            SELECT s.status, u.email, s.note, s.occurred_at, s.latitude, s.longitude, s.distance_m FROM order_status_history s
            LEFT JOIN users u ON u.tenant_id = s.tenant_id AND u.id = s.actor_id
            WHERE s.tenant_id = @tenant AND s.order_id = @id ORDER BY s.occurred_at, s.id
            """, connection, transaction))
        {
            steps.Parameters.AddWithValue("tenant", tenantId.Value);
            steps.Parameters.AddWithValue("id", orderId);
            await using var reader = await steps.ExecuteReaderAsync(cancellationToken);
            while (await reader.ReadAsync(cancellationToken))
                history.Add(new OrderHistoryDto(reader.GetString(0), reader.IsDBNull(1) ? null : reader.GetString(1), reader.IsDBNull(2) ? null : reader.GetString(2), reader.GetFieldValue<DateTimeOffset>(3),
                    reader.IsDBNull(4) ? null : reader.GetDouble(4), reader.IsDBNull(5) ? null : reader.GetDouble(5), reader.IsDBNull(6) ? null : reader.GetInt32(6)));
        }
        DeliveryInfo? info = null;
        await using (var extra = new NpgsqlCommand("""
            SELECT c.phone, c.address, ST_Y(c.geom::geometry), ST_X(c.geom::geometry), o.receiver_name, o.delivery_note, o.failure_reason
            FROM orders o JOIN customers c ON c.tenant_id = o.tenant_id AND c.id = o.customer_id WHERE o.tenant_id = @tenant AND o.id = @id
            """, connection, transaction))
        {
            extra.Parameters.AddWithValue("tenant", tenantId.Value);
            extra.Parameters.AddWithValue("id", orderId);
            await using var reader = await extra.ExecuteReaderAsync(cancellationToken);
            if (await reader.ReadAsync(cancellationToken))
                info = new DeliveryInfo(reader.IsDBNull(0) ? null : reader.GetString(0), reader.IsDBNull(1) ? null : reader.GetString(1),
                    reader.IsDBNull(2) ? null : reader.GetDouble(2), reader.IsDBNull(3) ? null : reader.GetDouble(3),
                    reader.IsDBNull(4) ? null : reader.GetString(4), reader.IsDBNull(5) ? null : reader.GetString(5), reader.IsDBNull(6) ? null : reader.GetString(6));
        }
        return order with { Items = lines, History = history, Delivery = info };
    }

    // Plan step 5.168. The payment is what InvoicePayment.StatusOf says, of the sum the list shows.
    private const string ListFilter = """
        (@customer::uuid IS NULL OR o.customer_id = @customer)
          AND (@from::date IS NULL OR o.created_at >= @from::date::timestamp AT TIME ZONE 'Asia/Baghdad') AND (@to::date IS NULL OR o.created_at < (@to::date + 1)::timestamp AT TIME ZONE 'Asia/Baghdad')
          AND (@q::text IS NULL OR 'O-' || lpad(o.number::text, greatest(6, length(o.number::text)), '0') ILIKE @q ESCAPE '\' OR c.code ILIKE @q ESCAPE '\' OR c.name ILIKE @q ESCAPE '\' OR w.name ILIKE @q ESCAPE '\'
               OR u.email ILIKE @q ESCAPE '\' OR d.email ILIKE @q ESCAPE '\' OR o.invoice_number::text ILIKE @q ESCAPE '\')
          AND (@payment::text IS NULL OR (o.invoice_number IS NOT NULL AND @payment = (
               SELECT CASE WHEN x.paid <= 0 THEN 'unpaid' WHEN x.paid >= o.total THEN 'paid' ELSE 'partial' END
               FROM (SELECT coalesce(sum(p.amount), 0) AS paid FROM payments p WHERE p.tenant_id = o.tenant_id AND p.order_id = o.id AND p.direction = 'in' AND p.status IN ('collected', 'confirmed') AND p.currency = o.currency) x)))
        """;

    private static void AddFilter(NpgsqlCommand command, TenantId tenantId, AccessScope scope, OrderListFilter filter)
    {
        command.Parameters.AddWithValue("tenant", tenantId.Value);
        AddScope(command, scope);
        void Add(string name, NpgsqlTypes.NpgsqlDbType type, object? value) => command.Parameters.Add(new NpgsqlParameter(name, type) { Value = value ?? DBNull.Value });
        Add("customer", NpgsqlTypes.NpgsqlDbType.Uuid, filter.CustomerId);
        Add("status", NpgsqlTypes.NpgsqlDbType.Text, filter.Status);
        Add("q", NpgsqlTypes.NpgsqlDbType.Text, filter.Text is { } text ? "%" + text.Replace("\\", "\\\\").Replace("%", "\\%").Replace("_", "\\_") + "%" : null);
        Add("seller", NpgsqlTypes.NpgsqlDbType.Uuid, filter.SellerId);
        Add("driver", NpgsqlTypes.NpgsqlDbType.Uuid, filter.DriverId);
        Add("payment", NpgsqlTypes.NpgsqlDbType.Text, filter.Payment);
        Add("from", NpgsqlTypes.NpgsqlDbType.Date, filter.From);
        Add("to", NpgsqlTypes.NpgsqlDbType.Date, filter.To);
    }

    public async Task<IReadOnlyList<OrderDto>> ListAsync(TenantId tenantId, AccessScope scope, OrderListFilter filter, int limit, DateTimeOffset? before, Guid? beforeId, CancellationToken cancellationToken)
    {
        await using var connection = await dataSource.OpenConnectionAsync(cancellationToken);
        await using var transaction = await BeginAsync(connection, tenantId, null, cancellationToken);
        await using var command = new NpgsqlCommand($"""
            SELECT {OrderColumns} {OrderJoins}
            WHERE o.tenant_id = @tenant AND {ScopeFilter(scope)} AND {ListFilter}
              AND (@status::text IS NULL OR o.status = @status) AND (@seller::uuid IS NULL OR o.created_by = @seller) AND (@driver::uuid IS NULL OR o.driver_id = @driver)
              AND (@before::timestamptz IS NULL OR (o.created_at, o.id) < (@before, @beforeId))
            ORDER BY o.created_at DESC, o.id DESC
            LIMIT @limit
            """, connection, transaction);
        AddFilter(command, tenantId, scope, filter);
        command.Parameters.Add(new NpgsqlParameter("before", NpgsqlTypes.NpgsqlDbType.TimestampTz) { Value = (object?)before ?? DBNull.Value });
        command.Parameters.Add(new NpgsqlParameter("beforeId", NpgsqlTypes.NpgsqlDbType.Uuid) { Value = (object?)beforeId ?? DBNull.Value });
        command.Parameters.AddWithValue("limit", limit);
        var items = new List<OrderDto>();
        await using var reader = await command.ExecuteReaderAsync(cancellationToken);
        while (await reader.ReadAsync(cancellationToken)) items.Add(ReadOrder(reader));
        return items;
    }

    public async Task<OrderCountsDto> CountAsync(TenantId tenantId, AccessScope scope, OrderListFilter filter, CancellationToken cancellationToken)
    {
        await using var connection = await dataSource.OpenConnectionAsync(cancellationToken);
        await using var transaction = await BeginAsync(connection, tenantId, null, cancellationToken);
        await using var command = new NpgsqlCommand($"""
            WITH found AS MATERIALIZED (
                SELECT o.status, o.created_by, u.email AS seller, o.driver_id, d.email AS driver {OrderJoins}
                WHERE o.tenant_id = @tenant AND {ScopeFilter(scope)} AND {ListFilter}
            )
            SELECT 1, status, NULL::uuid, count(*) FROM found WHERE (@seller::uuid IS NULL OR created_by = @seller) AND (@driver::uuid IS NULL OR driver_id = @driver) GROUP BY status
            UNION ALL SELECT 2, seller, created_by, count(*) FROM found WHERE seller IS NOT NULL GROUP BY 2, 3
            UNION ALL SELECT 3, driver, driver_id, count(*) FROM found WHERE driver IS NOT NULL GROUP BY 2, 3
            ORDER BY 1, 2
            """, connection, transaction);
        AddFilter(command, tenantId, scope, filter);
        var statuses = new List<OrderStatusCountDto>();
        var (sellers, drivers) = (new List<OrderPersonDto>(), new List<OrderPersonDto>());
        await using var reader = await command.ExecuteReaderAsync(cancellationToken);
        while (await reader.ReadAsync(cancellationToken))
        {
            var count = reader.GetInt64(3);
            if (reader.GetInt32(0) == 1) statuses.Add(new OrderStatusCountDto(reader.GetString(1), count));
            else (reader.GetInt32(0) == 2 ? sellers : drivers).Add(new OrderPersonDto(reader.GetGuid(2), reader.GetString(1), count));
        }
        return new OrderCountsDto(statuses.Sum(s => s.Count), statuses, sellers, drivers);
    }

    public async Task<OrderResult> CancelAsync(TenantId tenantId, UserId actorId, Guid orderId, AccessScope scope, bool isManager, string reason, CancellationToken cancellationToken)
    {
        await using var connection = await dataSource.OpenConnectionAsync(cancellationToken);
        await using var transaction = await BeginAsync(connection, tenantId, actorId, cancellationToken);
        string status;
        Guid createdBy;
        await using (var read = new NpgsqlCommand($"""
            SELECT o.status, o.created_by FROM orders o JOIN customers c ON c.tenant_id = o.tenant_id AND c.id = o.customer_id
            WHERE o.tenant_id = @tenant AND o.id = @id AND {ScopeFilter(scope)} FOR UPDATE OF o
            """, connection, transaction))
        {
            read.Parameters.AddWithValue("tenant", tenantId.Value);
            read.Parameters.AddWithValue("id", orderId);
            AddScope(read, scope);
            await using var reader = await read.ExecuteReaderAsync(cancellationToken);
            if (!await reader.ReadAsync(cancellationToken)) return OrderResult.NotFound;
            status = reader.GetString(0);
            createdBy = reader.GetGuid(1);
        }
        if (!isManager && createdBy != actorId.Value) return OrderResult.Forbidden;
        // The creator cancels while the order is only placed; a manager until it has been handed to a driver.
        if (status != "placed" && !(isManager && status is "preparing" or "ready")) return OrderResult.Conflict;
        await using (var update = new NpgsqlCommand("""
            UPDATE orders SET status = 'cancelled', cancel_reason = @reason, cancelled_by = @actor, cancelled_at = now() WHERE tenant_id = @tenant AND id = @id
            """, connection, transaction))
        {
            update.Parameters.AddWithValue("reason", reason);
            update.Parameters.AddWithValue("actor", actorId.Value);
            update.Parameters.AddWithValue("tenant", tenantId.Value);
            update.Parameters.AddWithValue("id", orderId);
            await update.ExecuteNonQueryAsync(cancellationToken);
        }
        // Nothing is given back here: an order takes stock from its warehouse only at the hand-over, and a cancelled order has not reached it (plan step 5.53).
        // Plan step 5.142: an order that was already finalized had its invoice in the customer's account; the cancel takes the invoice back (an adjustment with a note).
        await using (var reverse = new NpgsqlCommand("""
            INSERT INTO customer_ledger (tenant_id, customer_id, currency, entry_kind, amount, order_id, note, created_by)
            SELECT o.tenant_id, o.customer_id, o.currency, 'adjustment', -s.total, o.id, 'order cancelled', @actor
            FROM orders o CROSS JOIN LATERAL (SELECT coalesce(sum(l.amount), 0) AS total FROM customer_ledger l WHERE l.tenant_id = o.tenant_id AND l.order_id = o.id AND l.entry_kind IN ('invoice', 'adjustment')) s
            WHERE o.tenant_id = @tenant AND o.id = @id AND s.total <> 0
            """, connection, transaction))
        {
            reverse.Parameters.AddWithValue("actor", actorId.Value);
            reverse.Parameters.AddWithValue("tenant", tenantId.Value);
            reverse.Parameters.AddWithValue("id", orderId);
            await reverse.ExecuteNonQueryAsync(cancellationToken);
        }
        await AddHistoryAsync(connection, transaction, tenantId, orderId, "cancelled", actorId, reason, cancellationToken);
        await AuditAsync(connection, transaction, tenantId, actorId, "order.cancelled", orderId, cancellationToken);
        await transaction.CommitAsync(cancellationToken);
        return OrderResult.Success;
    }

    // ---- Staff of a warehouse ----

    public async Task<IReadOnlyList<StaffMemberDto>?> ListStaffAsync(TenantId tenantId, Guid warehouseId, CancellationToken cancellationToken)
    {
        await using var connection = await dataSource.OpenConnectionAsync(cancellationToken);
        await using var transaction = await BeginAsync(connection, tenantId, null, cancellationToken);
        if (!await ExistsAsync(connection, transaction, "SELECT 1 FROM warehouses WHERE tenant_id = @tenant AND id = @id", tenantId, warehouseId, cancellationToken)) return null;
        await using var command = new NpgsqlCommand("""
            SELECT s.user_id, u.email FROM warehouse_staff s JOIN users u ON u.tenant_id = s.tenant_id AND u.id = s.user_id
            WHERE s.tenant_id = @tenant AND s.warehouse_id = @id ORDER BY u.email
            """, connection, transaction);
        command.Parameters.AddWithValue("tenant", tenantId.Value);
        command.Parameters.AddWithValue("id", warehouseId);
        var items = new List<StaffMemberDto>();
        await using var reader = await command.ExecuteReaderAsync(cancellationToken);
        while (await reader.ReadAsync(cancellationToken)) items.Add(new StaffMemberDto(reader.GetGuid(0), reader.IsDBNull(1) ? null : reader.GetString(1)));
        return items;
    }

    public async Task<OrderResult> AddStaffAsync(TenantId tenantId, UserId actorId, Guid warehouseId, Guid userId, CancellationToken cancellationToken)
    {
        await using var connection = await dataSource.OpenConnectionAsync(cancellationToken);
        await using var transaction = await BeginAsync(connection, tenantId, actorId, cancellationToken);
        if (!await ExistsAsync(connection, transaction, "SELECT 1 FROM warehouses WHERE tenant_id = @tenant AND id = @id", tenantId, warehouseId, cancellationToken)) return OrderResult.NotFound;
        if (!await ExistsAsync(connection, transaction, "SELECT 1 FROM users WHERE tenant_id = @tenant AND id = @id", tenantId, userId, cancellationToken)) return OrderResult.NotFound;
        // Only a user whose roles give warehouse.work (or delivery.work: a driver of the city, 2026-12-01) can be put to work in a warehouse, and wholesaler.work in a wholesaler (plan step 5.6).
        var wholesaler = await ExistsAsync(connection, transaction, "SELECT 1 FROM warehouses WHERE tenant_id = @tenant AND id = @id AND kind = 'wholesaler'", tenantId, warehouseId, cancellationToken);
        if (!await ExistsAsync(connection, transaction, wholesaler ? """
            SELECT 1 FROM user_roles ur JOIN role_permissions rp ON rp.tenant_id = ur.tenant_id AND rp.role_id = ur.role_id
            WHERE ur.tenant_id = @tenant AND ur.user_id = @id AND rp.permission_key = 'wholesaler.work'
            """ : """
            SELECT 1 FROM user_roles ur JOIN role_permissions rp ON rp.tenant_id = ur.tenant_id AND rp.role_id = ur.role_id
            WHERE ur.tenant_id = @tenant AND ur.user_id = @id AND rp.permission_key IN ('warehouse.work', 'delivery.work')
            """, tenantId, userId, cancellationToken)) return OrderResult.InvalidData;
        await using (var insert = new NpgsqlCommand("INSERT INTO warehouse_staff (tenant_id, warehouse_id, user_id) VALUES (@tenant, @warehouse, @user) ON CONFLICT DO NOTHING", connection, transaction))
        {
            insert.Parameters.AddWithValue("tenant", tenantId.Value);
            insert.Parameters.AddWithValue("warehouse", warehouseId);
            insert.Parameters.AddWithValue("user", userId);
            if (await insert.ExecuteNonQueryAsync(cancellationToken) == 0) return OrderResult.Success;   // already there
        }
        await AuditAsync(connection, transaction, tenantId, actorId, "warehouse.staff_added", userId, cancellationToken);
        await transaction.CommitAsync(cancellationToken);
        return OrderResult.Success;
    }

    public async Task<bool> RemoveStaffAsync(TenantId tenantId, UserId actorId, Guid warehouseId, Guid userId, CancellationToken cancellationToken)
    {
        await using var connection = await dataSource.OpenConnectionAsync(cancellationToken);
        await using var transaction = await BeginAsync(connection, tenantId, actorId, cancellationToken);
        await using (var delete = new NpgsqlCommand("DELETE FROM warehouse_staff WHERE tenant_id = @tenant AND warehouse_id = @warehouse AND user_id = @user", connection, transaction))
        {
            delete.Parameters.AddWithValue("tenant", tenantId.Value);
            delete.Parameters.AddWithValue("warehouse", warehouseId);
            delete.Parameters.AddWithValue("user", userId);
            if (await delete.ExecuteNonQueryAsync(cancellationToken) == 0) return false;
        }
        await AuditAsync(connection, transaction, tenantId, actorId, "warehouse.staff_removed", userId, cancellationToken);
        await transaction.CommitAsync(cancellationToken);
        return true;
    }

    public async Task<IReadOnlyList<DriverDto>> ListDriversAsync(TenantId tenantId, CancellationToken cancellationToken)
    {
        await using var connection = await dataSource.OpenConnectionAsync(cancellationToken);
        await using var transaction = await BeginAsync(connection, tenantId, null, cancellationToken);
        await using var command = new NpgsqlCommand("""
            SELECT u.id, u.email, COALESCE(array_agg(DISTINCT ws.warehouse_id) FILTER (WHERE ws.warehouse_id IS NOT NULL), '{}')
            FROM users u
            JOIN user_roles ur ON ur.tenant_id = u.tenant_id AND ur.user_id = u.id
            JOIN roles r ON r.tenant_id = ur.tenant_id AND r.id = ur.role_id
            LEFT JOIN warehouse_staff ws ON ws.tenant_id = u.tenant_id AND ws.user_id = u.id
            WHERE u.tenant_id = @tenant AND r.name = 'Driver'
            GROUP BY u.id, u.email ORDER BY u.email
            """, connection, transaction);
        command.Parameters.AddWithValue("tenant", tenantId.Value);
        var items = new List<DriverDto>();
        await using var reader = await command.ExecuteReaderAsync(cancellationToken);
        while (await reader.ReadAsync(cancellationToken)) items.Add(new DriverDto(reader.GetGuid(0), reader.IsDBNull(1) ? null : reader.GetString(1), reader.GetFieldValue<Guid[]>(2)));
        return items;
    }

    // ---- Warehouse work ----

    // The orders of the warehouses the actor works in (plan step 5.102: every company warehouse for the central warehouse officer, warehouse.central); a wholesaler's orders are handled by the wholesaler officer (plan step 5.6), never through the warehouse flow.
    private const string WorksHere = "(EXISTS (SELECT 1 FROM warehouse_staff s JOIN warehouses sw ON sw.tenant_id = s.tenant_id AND sw.id = s.warehouse_id WHERE s.tenant_id = o.tenant_id AND s.warehouse_id = o.warehouse_id AND s.user_id = @actor AND sw.kind = 'company') OR (EXISTS (SELECT 1 FROM warehouses cw WHERE cw.tenant_id = o.tenant_id AND cw.id = o.warehouse_id AND cw.kind = 'company') AND EXISTS (SELECT 1 FROM user_roles cr JOIN role_permissions cp ON cp.tenant_id = cr.tenant_id AND cp.role_id = cr.role_id WHERE cr.tenant_id = o.tenant_id AND cr.user_id = @actor AND cp.permission_key = 'warehouse.central')))";

    public async Task<IReadOnlyList<OrderDto>> ListForWarehouseAsync(TenantId tenantId, UserId actorId, string? status, int limit, DateTimeOffset? before, Guid? beforeId,
        CancellationToken cancellationToken)
    {
        await using var connection = await dataSource.OpenConnectionAsync(cancellationToken);
        await using var transaction = await BeginAsync(connection, tenantId, null, cancellationToken);
        await using var command = new NpgsqlCommand($"""
            SELECT {OrderColumns} {OrderJoins}
            WHERE o.tenant_id = @tenant AND {WorksHere}
              AND ((@status::text IS NULL AND o.status IN ('placed', 'preparing', 'ready')) OR o.status = @status)
              AND (@before::timestamptz IS NULL OR (o.created_at, o.id) < (@before, @beforeId))
            ORDER BY o.created_at DESC, o.id DESC
            LIMIT @limit
            """, connection, transaction);
        command.Parameters.AddWithValue("tenant", tenantId.Value);
        command.Parameters.AddWithValue("actor", actorId.Value);
        command.Parameters.Add(new NpgsqlParameter("status", NpgsqlTypes.NpgsqlDbType.Text) { Value = (object?)status ?? DBNull.Value });
        command.Parameters.Add(new NpgsqlParameter("before", NpgsqlTypes.NpgsqlDbType.TimestampTz) { Value = (object?)before ?? DBNull.Value });
        command.Parameters.Add(new NpgsqlParameter("beforeId", NpgsqlTypes.NpgsqlDbType.Uuid) { Value = (object?)beforeId ?? DBNull.Value });
        command.Parameters.AddWithValue("limit", limit);
        var items = new List<OrderDto>();
        await using var reader = await command.ExecuteReaderAsync(cancellationToken);
        while (await reader.ReadAsync(cancellationToken)) items.Add(ReadOrder(reader));
        return items;
    }

    // Plan step 5.104: orders delivered short or not delivered (delivery_failed) since a moment. Without a scope: the orders of the actor's warehouses (WorksHere).
    public async Task<IReadOnlyList<OrderDto>> ListDeliveryIssuesAsync(TenantId tenantId, UserId actorId, AccessScope? scope, DateTimeOffset since, int limit,
        CancellationToken cancellationToken)
    {
        await using var connection = await dataSource.OpenConnectionAsync(cancellationToken);
        await using var transaction = await BeginAsync(connection, tenantId, null, cancellationToken);
        const string Moment = "(SELECT max(h.occurred_at) FROM order_status_history h WHERE h.tenant_id = o.tenant_id AND h.order_id = o.id AND h.status IN ('delivered', 'delivery_failed'))";
        await using var command = new NpgsqlCommand($"""
            SELECT {OrderColumns} {OrderJoins}
            WHERE o.tenant_id = @tenant AND {(scope is null ? WorksHere : ScopeFilter(scope))}
              AND o.status IN ('delivered', 'delivery_failed')
              AND (o.status = 'delivery_failed' OR EXISTS (SELECT 1 FROM order_items i WHERE i.tenant_id = o.tenant_id AND i.order_id = o.id
                   AND i.delivered_quantity IS NOT NULL AND i.delivered_quantity < coalesce(i.prepared_quantity, i.quantity)))
              AND {Moment} >= @since
            ORDER BY {Moment} DESC, o.id DESC
            LIMIT @limit
            """, connection, transaction);
        command.Parameters.AddWithValue("tenant", tenantId.Value);
        command.Parameters.AddWithValue("actor", actorId.Value);
        command.Parameters.Add(new NpgsqlParameter("scopeRegion", NpgsqlTypes.NpgsqlDbType.Uuid) { Value = (object?)scope?.RegionId ?? DBNull.Value });
        command.Parameters.Add(new NpgsqlParameter("since", NpgsqlTypes.NpgsqlDbType.TimestampTz) { Value = since });
        command.Parameters.AddWithValue("limit", limit);
        var orders = new List<OrderDto>();
        await using (var reader = await command.ExecuteReaderAsync(cancellationToken))
            while (await reader.ReadAsync(cancellationToken)) orders.Add(ReadOrder(reader));
        var items = new List<OrderDto>();
        foreach (var order in orders) items.Add(await LoadDetailsAsync(connection, transaction, tenantId, order, cancellationToken));
        return items;
    }

    public async Task<IReadOnlyList<OrderExportRow>> ExportAsync(TenantId tenantId, AccessScope scope, OrderExportFilter filter, int limit, CancellationToken cancellationToken)
    {
        var lines = filter.Layout == "line";
        await using var connection = await dataSource.OpenConnectionAsync(cancellationToken);
        await using var transaction = await BeginAsync(connection, tenantId, null, cancellationToken);
        await using var command = new NpgsqlCommand($"""
            SELECT o.number::text, o.created_at, o.status, c.id, c.code, c.name, c.type, city.name, w.name, u.email, d.email, o.currency, coalesce(o.gross_total, o.total), o.discount_percent, o.total, o.note,
                   {(lines ? "i.product_code, i.product_name, i.unit, i.quantity, i.bonus_quantity, i.unit_price, i.line_total, i.prepared_quantity, i.delivered_quantity, i.shortage_reason, i.delivery_reason"
                           : "NULL, NULL, NULL, NULL::numeric, NULL::numeric, NULL::numeric, NULL::numeric, NULL::numeric, NULL::numeric, NULL, NULL")}
            FROM orders o
            JOIN customers c ON c.tenant_id = o.tenant_id AND c.id = o.customer_id
            JOIN warehouses w ON w.tenant_id = o.tenant_id AND w.id = o.warehouse_id
            LEFT JOIN users u ON u.tenant_id = o.tenant_id AND u.id = o.created_by
            LEFT JOIN users d ON d.tenant_id = o.tenant_id AND d.id = o.driver_id
            LEFT JOIN LATERAL (
                WITH RECURSIVE up AS (
                    SELECT p.id, p.parent_id, p.kind, p.name FROM places p WHERE p.tenant_id = o.tenant_id AND p.id = c.place_id
                    UNION ALL
                    SELECT p.id, p.parent_id, p.kind, p.name FROM places p JOIN up ON p.tenant_id = o.tenant_id AND p.id = up.parent_id)
                SELECT id, name FROM up WHERE kind = 'city' LIMIT 1) city ON TRUE
            {(lines ? "JOIN order_items i ON i.tenant_id = o.tenant_id AND i.order_id = o.id AND (@product::uuid IS NULL OR i.product_id = @product)" : "")}
            WHERE o.tenant_id = @tenant AND {ScopeFilter(scope)}
              AND (@from::date IS NULL OR (o.created_at AT TIME ZONE 'Asia/Baghdad')::date >= @from)
              AND (@to::date IS NULL OR (o.created_at AT TIME ZONE 'Asia/Baghdad')::date <= @to)
              AND (@status::text IS NULL OR o.status = @status)
              AND (@warehouse::uuid IS NULL OR o.warehouse_id = @warehouse)
              AND (@city::uuid IS NULL OR city.id = @city)
              AND (@visitor::uuid IS NULL OR o.created_by = @visitor)
              AND (@driver::uuid IS NULL OR o.driver_id = @driver)
              AND (@customer::uuid IS NULL OR o.customer_id = @customer)
              AND (@type::text IS NULL OR lower(c.type) = lower(@type))
              {(lines ? "" : "AND (@product::uuid IS NULL OR EXISTS (SELECT 1 FROM order_items i WHERE i.tenant_id = o.tenant_id AND i.order_id = o.id AND i.product_id = @product))")}
            ORDER BY o.created_at, o.id{(lines ? ", i.line_no" : "")}
            LIMIT @limit
            """, connection, transaction);
        command.Parameters.AddWithValue("tenant", tenantId.Value);
        AddScope(command, scope);
        void Add(string name, NpgsqlTypes.NpgsqlDbType type, object? value) => command.Parameters.Add(new NpgsqlParameter(name, type) { Value = value ?? DBNull.Value });
        Add("from", NpgsqlTypes.NpgsqlDbType.Date, filter.From is { } f ? f.ToDateTime(TimeOnly.MinValue) : null);
        Add("to", NpgsqlTypes.NpgsqlDbType.Date, filter.To is { } t ? t.ToDateTime(TimeOnly.MinValue) : null);
        Add("status", NpgsqlTypes.NpgsqlDbType.Text, filter.Status);
        Add("warehouse", NpgsqlTypes.NpgsqlDbType.Uuid, filter.WarehouseId);
        Add("city", NpgsqlTypes.NpgsqlDbType.Uuid, filter.CityId);
        Add("visitor", NpgsqlTypes.NpgsqlDbType.Uuid, filter.VisitorId);
        Add("driver", NpgsqlTypes.NpgsqlDbType.Uuid, filter.DriverId);
        Add("customer", NpgsqlTypes.NpgsqlDbType.Uuid, filter.CustomerId);
        Add("type", NpgsqlTypes.NpgsqlDbType.Text, filter.CustomerType);
        Add("product", NpgsqlTypes.NpgsqlDbType.Uuid, filter.ProductId);
        command.Parameters.AddWithValue("limit", limit);
        string? Str(NpgsqlDataReader r, int i) => r.IsDBNull(i) ? null : r.GetString(i);
        decimal? Dec(NpgsqlDataReader r, int i) => r.IsDBNull(i) ? null : r.GetDecimal(i);
        var rows = new List<OrderExportRow>();
        await using var reader = await command.ExecuteReaderAsync(cancellationToken);
        while (await reader.ReadAsync(cancellationToken))
            rows.Add(new OrderExportRow(reader.GetString(0), reader.GetFieldValue<DateTimeOffset>(1), reader.GetString(2), reader.GetGuid(3), reader.GetString(4), reader.GetString(5), reader.GetString(6),
                Str(reader, 7), reader.GetString(8), Str(reader, 9), Str(reader, 10), reader.GetString(11), reader.GetDecimal(12), reader.GetDecimal(13), reader.GetDecimal(14), Str(reader, 15),
                Str(reader, 16), Str(reader, 17), Str(reader, 18), Dec(reader, 19), Dec(reader, 20), Dec(reader, 21), Dec(reader, 22), Dec(reader, 23), Dec(reader, 24), Str(reader, 25), Str(reader, 26)));
        return rows;
    }

    public async Task<OrderDto?> GetForWarehouseAsync(TenantId tenantId, UserId actorId, Guid orderId, CancellationToken cancellationToken)
    {
        await using var connection = await dataSource.OpenConnectionAsync(cancellationToken);
        await using var transaction = await BeginAsync(connection, tenantId, null, cancellationToken);
        OrderDto? order;
        await using (var command = new NpgsqlCommand($"SELECT {OrderColumns} {OrderJoins} WHERE o.tenant_id = @tenant AND o.id = @id AND {WorksHere}", connection, transaction))
        {
            command.Parameters.AddWithValue("tenant", tenantId.Value);
            command.Parameters.AddWithValue("id", orderId);
            command.Parameters.AddWithValue("actor", actorId.Value);
            await using var reader = await command.ExecuteReaderAsync(cancellationToken);
            order = await reader.ReadAsync(cancellationToken) ? ReadOrder(reader) : null;
        }
        return order is null ? null : await LoadDetailsAsync(connection, transaction, tenantId, order, cancellationToken);
    }

    // Locks the order if the actor works in its warehouse; the status, or null when it is not theirs.
    private static async Task<string?> LockForWarehouseAsync(NpgsqlConnection connection, NpgsqlTransaction transaction, TenantId tenantId, UserId actorId, Guid orderId,
        CancellationToken cancellationToken)
    {
        await using var command = new NpgsqlCommand($"SELECT o.status FROM orders o WHERE o.tenant_id = @tenant AND o.id = @id AND {WorksHere} FOR UPDATE OF o", connection, transaction);
        command.Parameters.AddWithValue("tenant", tenantId.Value);
        command.Parameters.AddWithValue("id", orderId);
        command.Parameters.AddWithValue("actor", actorId.Value);
        return await command.ExecuteScalarAsync(cancellationToken) as string;
    }

    // Plan step 5.103. Not tied to a warehouse: the people with orders.finalize work for the whole company.
    public async Task<OrderResult> FinalizeAsync(TenantId tenantId, UserId actorId, Guid orderId, decimal discountPercent, IReadOnlyList<FinalizeLineRequest> lines, string? paymentType, CancellationToken cancellationToken, WorkApproval? approval = null)
    {
        await using var connection = await dataSource.OpenConnectionAsync(cancellationToken);
        await using var transaction = await BeginAsync(connection, tenantId, actorId, cancellationToken);
        string status, currency;
        decimal gross, agreed;
        long? existingNumber;
        int? existingYear;
        Guid warehouseId;
        await using (var find = new NpgsqlCommand("SELECT status, currency, coalesce(gross_total, total), invoice_number, invoice_year, warehouse_id, CASE WHEN finalized_at IS NOT NULL THEN discount_percent ELSE 0 END FROM orders WHERE tenant_id = @tenant AND id = @id FOR UPDATE", connection, transaction))
        {
            find.Parameters.AddWithValue("tenant", tenantId.Value);
            find.Parameters.AddWithValue("id", orderId);
            await using var reader = await find.ExecuteReaderAsync(cancellationToken);
            if (!await reader.ReadAsync(cancellationToken)) return OrderResult.NotFound;
            (status, currency, gross) = (reader.GetString(0), reader.GetString(1), reader.GetDecimal(2));
            existingNumber = reader.IsDBNull(3) ? null : reader.GetInt64(3);
            existingYear = reader.IsDBNull(4) ? null : reader.GetInt32(4);
            warehouseId = reader.GetGuid(5);
            agreed = reader.GetDecimal(6);
        }
        if (status is not ("placed" or "preparing")) return OrderResult.Conflict;
        // Step 5.170: a discount that is higher than the one the order has already may need an approval.
        if (approval is not null ? !await WorkRequests.ApproveAsync(transaction, tenantId, approval, cancellationToken) : discountPercent > agreed && await WorkRequests.NeedsAsync(transaction, tenantId, "order_discount", discountPercent, actorId, cancellationToken))
            return approval is null ? OrderResult.ApprovalRequired : OrderResult.Conflict;
        var lineNos = new List<int>();
        await using (var read = new NpgsqlCommand("SELECT line_no FROM order_items WHERE tenant_id = @tenant AND order_id = @id", connection, transaction))
        {
            read.Parameters.AddWithValue("tenant", tenantId.Value);
            read.Parameters.AddWithValue("id", orderId);
            await using var reader = await read.ExecuteReaderAsync(cancellationToken);
            while (await reader.ReadAsync(cancellationToken)) lineNos.Add(reader.GetInt32(0));
        }
        if (lineNos.Count != lines.Count || lines.Any(l => !lineNos.Contains(l.LineNo!.Value))) return OrderResult.InvalidData;
        foreach (var line in lines)
        {
            await using var update = new NpgsqlCommand("UPDATE order_items SET bonus_quantity = @bonus, batch_number = @batch, expiry_date = @expiry WHERE tenant_id = @tenant AND order_id = @id AND line_no = @line", connection, transaction);
            update.Parameters.AddWithValue("bonus", line.Bonus!.Value);
            update.Parameters.AddWithValue("batch", line.BatchNumber!);
            update.Parameters.AddWithValue("expiry", line.ExpiryDate!.Value);
            update.Parameters.AddWithValue("tenant", tenantId.Value);
            update.Parameters.AddWithValue("id", orderId);
            update.Parameters.AddWithValue("line", line.LineNo!.Value);
            await update.ExecuteNonQueryAsync(cancellationToken);
        }
        // The invoice number is given once: the next number of this warehouse's series for this year (the first is 10000), taken in one upsert row.
        long? invoiceNumber = existingNumber;
        int? invoiceYear = existingYear;
        if (existingNumber is null)
        {
            await using (var year = new NpgsqlCommand("SELECT extract(year FROM (now() AT TIME ZONE 'Asia/Baghdad'))::int", connection, transaction))
                invoiceYear = (int)(await year.ExecuteScalarAsync(cancellationToken))!;
            await using var counter = new NpgsqlCommand("INSERT INTO invoice_counters (tenant_id, warehouse_id, year, last_number) VALUES (@tenant, @warehouse, @year, 10000) ON CONFLICT (tenant_id, warehouse_id, year) DO UPDATE SET last_number = invoice_counters.last_number + 1 RETURNING last_number", connection, transaction);
            counter.Parameters.AddWithValue("tenant", tenantId.Value);
            counter.Parameters.AddWithValue("warehouse", warehouseId);
            counter.Parameters.AddWithValue("year", invoiceYear!.Value);
            invoiceNumber = (long)(await counter.ExecuteScalarAsync(cancellationToken))!;
        }
        // The total is the amount before the discount minus the percentage, in whole dinars or two decimals of a dollar.
        var net = decimal.Round(gross * (100m - discountPercent) / 100m, currency == "USD" ? 2 : 0, MidpointRounding.AwayFromZero);
        await using (var order = new NpgsqlCommand("UPDATE orders SET gross_total = @gross, discount_percent = @percent, total = @net, finalized_at = now(), finalized_by = @actor, payment_type = COALESCE(@payment, payment_type), invoice_number = COALESCE(invoice_number, @number), invoice_year = COALESCE(invoice_year, @year) WHERE tenant_id = @tenant AND id = @id", connection, transaction))
        {
            order.Parameters.AddWithValue("payment", (object?)paymentType ?? DBNull.Value);
            order.Parameters.AddWithValue("number", (object?)invoiceNumber ?? DBNull.Value);
            order.Parameters.AddWithValue("year", (object?)invoiceYear ?? DBNull.Value);
            order.Parameters.AddWithValue("gross", gross);
            order.Parameters.AddWithValue("percent", discountPercent);
            order.Parameters.AddWithValue("net", net);
            order.Parameters.AddWithValue("actor", actorId.Value);
            order.Parameters.AddWithValue("tenant", tenantId.Value);
            order.Parameters.AddWithValue("id", orderId);
            await order.ExecuteNonQueryAsync(cancellationToken);
        }
        // Step 5.128: the customer's account gets the invoice. A new finalizing (a changed discount or lines) adds only the difference, so the
        // invoice entries of an order always add up to its current total. Nothing is written when there is no difference.
        await using (var ledger = new NpgsqlCommand("""
            INSERT INTO customer_ledger (tenant_id, customer_id, currency, entry_kind, amount, order_id, note, created_by)
            SELECT o.tenant_id, o.customer_id, o.currency, 'invoice', d.delta, o.id, 'invoice', @actor
            FROM orders o
            CROSS JOIN LATERAL (SELECT o.total - coalesce((SELECT sum(l.amount) FROM customer_ledger l WHERE l.tenant_id = o.tenant_id AND l.order_id = o.id AND l.entry_kind = 'invoice'), 0) AS delta) d
            WHERE o.tenant_id = @tenant AND o.id = @id AND d.delta <> 0
            """, connection, transaction))
        {
            ledger.Parameters.AddWithValue("actor", actorId.Value);
            ledger.Parameters.AddWithValue("tenant", tenantId.Value);
            ledger.Parameters.AddWithValue("id", orderId);
            await ledger.ExecuteNonQueryAsync(cancellationToken);
        }
        await AuditAsync(connection, transaction, tenantId, actorId, "order.finalized", orderId, cancellationToken);
        await transaction.CommitAsync(cancellationToken);
        return OrderResult.Success;
    }

    public async Task<OrderResult> StartPreparingAsync(TenantId tenantId, UserId actorId, Guid orderId, CancellationToken cancellationToken)
    {
        await using var connection = await dataSource.OpenConnectionAsync(cancellationToken);
        await using var transaction = await BeginAsync(connection, tenantId, actorId, cancellationToken);
        var status = await LockForWarehouseAsync(connection, transaction, tenantId, actorId, orderId, cancellationToken);
        if (status is null) return OrderResult.NotFound;
        if (status != "placed") return OrderResult.Conflict;
        await SetStatusAsync(connection, transaction, tenantId, orderId, "preparing", cancellationToken);
        await AddHistoryAsync(connection, transaction, tenantId, orderId, "preparing", actorId, null, cancellationToken);
        await AuditAsync(connection, transaction, tenantId, actorId, "order.preparing", orderId, cancellationToken);
        await transaction.CommitAsync(cancellationToken);
        return OrderResult.Success;
    }

    public async Task<OrderResult> MarkReadyAsync(TenantId tenantId, UserId actorId, Guid orderId, IReadOnlyList<PreparedLineRequest> lines, CancellationToken cancellationToken)
    {
        await using var connection = await dataSource.OpenConnectionAsync(cancellationToken);
        await using var transaction = await BeginAsync(connection, tenantId, actorId, cancellationToken);
        var status = await LockForWarehouseAsync(connection, transaction, tenantId, actorId, orderId, cancellationToken);
        if (status is null) return OrderResult.NotFound;
        if (status != "preparing") return OrderResult.Conflict;

        var ordered = new Dictionary<int, decimal>();
        await using (var read = new NpgsqlCommand("SELECT line_no, quantity FROM order_items WHERE tenant_id = @tenant AND order_id = @id", connection, transaction))
        {
            read.Parameters.AddWithValue("tenant", tenantId.Value);
            read.Parameters.AddWithValue("id", orderId);
            await using var reader = await read.ExecuteReaderAsync(cancellationToken);
            while (await reader.ReadAsync(cancellationToken)) ordered[reader.GetInt32(0)] = reader.GetDecimal(1);
        }
        // Every line exactly once; never more than ordered; less needs a reason.
        if (lines.Count != ordered.Count || lines.Any(l => !ordered.TryGetValue(l.LineNo!.Value, out var max) || l.Quantity > max || (l.Quantity < max && string.IsNullOrEmpty(l.Reason))))
            return OrderResult.InvalidData;

        var shortage = false;
        foreach (var line in lines)
        {
            var less = line.Quantity < ordered[line.LineNo!.Value];
            shortage |= less;
            await using var update = new NpgsqlCommand("""
                UPDATE order_items SET prepared_quantity = @quantity, shortage_reason = @reason WHERE tenant_id = @tenant AND order_id = @id AND line_no = @line
                """, connection, transaction);
            update.Parameters.AddWithValue("quantity", line.Quantity!.Value);
            update.Parameters.Add(new NpgsqlParameter("reason", NpgsqlTypes.NpgsqlDbType.Text) { Value = less ? line.Reason : DBNull.Value });
            update.Parameters.AddWithValue("tenant", tenantId.Value);
            update.Parameters.AddWithValue("id", orderId);
            update.Parameters.AddWithValue("line", line.LineNo!.Value);
            await update.ExecuteNonQueryAsync(cancellationToken);
        }
        await SetStatusAsync(connection, transaction, tenantId, orderId, "ready", cancellationToken);
        await AddHistoryAsync(connection, transaction, tenantId, orderId, "ready", actorId, shortage ? "shortage" : null, cancellationToken);
        await AuditAsync(connection, transaction, tenantId, actorId, "order.ready", orderId, cancellationToken);
        if (shortage) await AuditAsync(connection, transaction, tenantId, actorId, "order.shortage", orderId, cancellationToken);
        await transaction.CommitAsync(cancellationToken);
        return OrderResult.Success;
    }

    public async Task<OrderResult> HandOverAsync(TenantId tenantId, UserId actorId, Guid orderId, Guid driverId, CancellationToken cancellationToken, bool approveUnbatched = false)
    {
        await using var connection = await dataSource.OpenConnectionAsync(cancellationToken);
        await using var transaction = await BeginAsync(connection, tenantId, actorId, cancellationToken);
        var status = await LockForWarehouseAsync(connection, transaction, tenantId, actorId, orderId, cancellationToken);
        if (status is null) return OrderResult.NotFound;
        if (approveUnbatched && !await WorkRequests.MayApproveAsync(transaction, tenantId, "unbatched_handover", actorId, cancellationToken)) return OrderResult.Forbidden;
        if (status != "ready") return OrderResult.Conflict;
        // Plan step 5.142b: the order is finalized (its invoice is in the account) before it leaves the warehouse.
        await using (var finalized = new NpgsqlCommand("SELECT finalized_at IS NOT NULL FROM orders WHERE tenant_id = @tenant AND id = @id", connection, transaction))
        {
            finalized.Parameters.AddWithValue("tenant", tenantId.Value);
            finalized.Parameters.AddWithValue("id", orderId);
            if (await finalized.ExecuteScalarAsync(cancellationToken) is not true) return OrderResult.NotFinalized;
        }
        if (!await ExistsAsync(connection, transaction, """
            SELECT 1 FROM user_roles ur JOIN roles r ON r.tenant_id = ur.tenant_id AND r.id = ur.role_id
            WHERE ur.tenant_id = @tenant AND ur.user_id = @id AND r.name = 'Driver'
            """, tenantId, driverId, cancellationToken)) return OrderResult.InvalidData;
        // Plan step 5.140: goods without an expiry date and without a batch leave only when the manager approved it (the approval is written on the stock movement).
        var orderWarehouse = await WarehouseOfOrderAsync(connection, transaction, tenantId, orderId, cancellationToken);
        var issued = await QuantityByProductAsync(connection, transaction, tenantId, orderId, "coalesce(prepared_quantity, quantity) + bonus_quantity", cancellationToken);
        var unbatched = new HashSet<Guid>();
        foreach (var (product, quantity) in issued)
        {
            // Only products that track expiry (migration 0100) need a batch; the others leave without an approval.
            if (!await TracksExpiryAsync(connection, transaction, tenantId, product, cancellationToken)) continue;
            var dated = await DatedQuantityAsync(connection, transaction, tenantId, orderWarehouse, product, cancellationToken);
            if (quantity > dated) unbatched.Add(product);
        }
        var approvedBy = approveUnbatched ? actorId.Value : (Guid?)null;
        if (unbatched.Count > 0 && approvedBy is null)
        {
            // Step 5.170: or somebody who may approve it did so in the queue.
            await using var given = new NpgsqlCommand("SELECT decided_by FROM work_requests WHERE tenant_id = @tenant AND order_id = @id AND kind = 'unbatched_handover' AND status = 'approved' ORDER BY seq DESC LIMIT 1", connection, transaction);
            given.Parameters.AddWithValue("tenant", tenantId.Value);
            given.Parameters.AddWithValue("id", orderId);
            approvedBy = await given.ExecuteScalarAsync(cancellationToken) as Guid?;
            if (approvedBy is null) return OrderResult.UnbatchedApprovalRequired;
        }
        await using (var update = new NpgsqlCommand("UPDATE orders SET status = 'handed_over', stock_left_warehouse = true, driver_id = @driver WHERE tenant_id = @tenant AND id = @id", connection, transaction))
        {
            update.Parameters.AddWithValue("driver", driverId);
            update.Parameters.AddWithValue("tenant", tenantId.Value);
            update.Parameters.AddWithValue("id", orderId);
            await update.ExecuteNonQueryAsync(cancellationToken);
        }
        // The goods leave the warehouse: what was prepared (else what was ordered) and the bonus come off its counted stock, never below zero. A product nobody counted there is left alone.
        // Plan step 5.132: the goods leave earliest-expiry-first (stock_move); the history names the order.
        foreach (var (product, quantity) in issued)
        {
            var note = unbatched.Contains(product) ? $"unbatched stock approved by {approvedBy}" : null;
            await StockMoves.MoveAsync(connection, transaction, tenantId, actorId, orderWarehouse, product, -quantity, StockMoves.Kind.Issue, create: false,
                refType: "order", refId: orderId, batch: null, expiry: null, note: note, cancellationToken);
        }
        await AddHistoryAsync(connection, transaction, tenantId, orderId, "handed_over", actorId, null, cancellationToken);
        await AuditAsync(connection, transaction, tenantId, actorId, "order.handed_over", orderId, cancellationToken);
        await transaction.CommitAsync(cancellationToken);
        return OrderResult.Success;
    }

    private static async Task<bool> ExistsAsync(NpgsqlConnection connection, NpgsqlTransaction transaction, string sql, TenantId tenantId, Guid id, CancellationToken cancellationToken)
    {
        await using var command = new NpgsqlCommand(sql, connection, transaction);
        command.Parameters.AddWithValue("tenant", tenantId.Value);
        command.Parameters.AddWithValue("id", id);
        return await command.ExecuteScalarAsync(cancellationToken) is not null;
    }

    private static async Task SetStatusAsync(NpgsqlConnection connection, NpgsqlTransaction transaction, TenantId tenantId, Guid orderId, string status, CancellationToken cancellationToken)
    {
        await using var update = new NpgsqlCommand("UPDATE orders SET status = @status WHERE tenant_id = @tenant AND id = @id", connection, transaction);
        update.Parameters.AddWithValue("status", status);
        update.Parameters.AddWithValue("tenant", tenantId.Value);
        update.Parameters.AddWithValue("id", orderId);
        await update.ExecuteNonQueryAsync(cancellationToken);
    }

    // The step of an order; a driver's step also keeps the phone's position and its distance to the customer (when both are known).
    private static async Task<List<string>> CreditWarningsAsync(NpgsqlConnection connection, NpgsqlTransaction transaction, TenantId tenantId, NewOrder order, CancellationToken cancellationToken)
    {
        // Most customers have no terms, and then nothing is counted.
        await using var command = new NpgsqlCommand("""
            SELECT coalesce(bool_or(s.currency = @currency AND s.balance + s.open_orders > s.credit_limit), false), coalesce(bool_or(s.overdue > 0), false)
            FROM customer_credit_terms t CROSS JOIN LATERAL customer_credit_state(t.tenant_id, t.customer_id) s WHERE t.tenant_id = @tenant AND t.customer_id = @customer
            """, connection, transaction);
        command.Parameters.AddWithValue("tenant", tenantId.Value);
        command.Parameters.AddWithValue("customer", order.CustomerId);
        command.Parameters.AddWithValue("currency", order.Currency);
        await using var reader = await command.ExecuteReaderAsync(cancellationToken);
        await reader.ReadAsync(cancellationToken);
        var found = new List<string>();
        if (reader.GetBoolean(0)) found.Add("over_limit");
        if (reader.GetBoolean(1)) found.Add("overdue");
        return found;
    }

    private static async Task AddHistoryAsync(NpgsqlConnection connection, NpgsqlTransaction transaction, TenantId tenantId, Guid orderId, string status, UserId actorId, string? note,
        CancellationToken cancellationToken, DeliveryLocation? location = null)
    {
        await using var insert = new NpgsqlCommand("""
            INSERT INTO order_status_history (tenant_id, order_id, status, actor_id, note, latitude, longitude, accuracy_m, distance_m)
            SELECT @tenant, @order, @status, @actor, @note, @lat, @lon, @accuracy,
                   CASE WHEN @lat::float8 IS NOT NULL AND c.geom IS NOT NULL
                        THEN round(ST_Distance(c.geom, ST_SetSRID(ST_MakePoint(@lon::float8, @lat::float8), 4326)::geography))::int END
            FROM orders o JOIN customers c ON c.tenant_id = o.tenant_id AND c.id = o.customer_id
            WHERE o.tenant_id = @tenant AND o.id = @order
            """, connection, transaction);
        insert.Parameters.AddWithValue("tenant", tenantId.Value);
        insert.Parameters.AddWithValue("order", orderId);
        insert.Parameters.AddWithValue("status", status);
        insert.Parameters.AddWithValue("actor", actorId.Value);
        insert.Parameters.Add(new NpgsqlParameter("note", NpgsqlTypes.NpgsqlDbType.Text) { Value = (object?)note ?? DBNull.Value });
        insert.Parameters.Add(new NpgsqlParameter("lat", NpgsqlTypes.NpgsqlDbType.Double) { Value = (object?)location?.Latitude ?? DBNull.Value });
        insert.Parameters.Add(new NpgsqlParameter("lon", NpgsqlTypes.NpgsqlDbType.Double) { Value = (object?)location?.Longitude ?? DBNull.Value });
        insert.Parameters.Add(new NpgsqlParameter("accuracy", NpgsqlTypes.NpgsqlDbType.Double) { Value = (object?)location?.AccuracyMeters ?? DBNull.Value });
        await insert.ExecuteNonQueryAsync(cancellationToken);
    }

    // ---- Delivery by the driver ----

    public async Task<IReadOnlyList<OrderDto>> ListForDriverAsync(TenantId tenantId, UserId actorId, string? status, int limit, DateTimeOffset? before, Guid? beforeId,
        CancellationToken cancellationToken)
    {
        await using var connection = await dataSource.OpenConnectionAsync(cancellationToken);
        await using var transaction = await BeginAsync(connection, tenantId, null, cancellationToken);
        await using var command = new NpgsqlCommand($"""
            SELECT {OrderColumns} {OrderJoins}
            WHERE o.tenant_id = @tenant AND o.driver_id = @actor
              AND ((@status::text IS NULL AND o.status IN ('handed_over', 'picked_up', 'on_the_way')) OR o.status = @status)
              AND (@before::timestamptz IS NULL OR (o.created_at, o.id) < (@before, @beforeId))
            ORDER BY o.created_at DESC, o.id DESC
            LIMIT @limit
            """, connection, transaction);
        command.Parameters.AddWithValue("tenant", tenantId.Value);
        command.Parameters.AddWithValue("actor", actorId.Value);
        command.Parameters.Add(new NpgsqlParameter("status", NpgsqlTypes.NpgsqlDbType.Text) { Value = (object?)status ?? DBNull.Value });
        command.Parameters.Add(new NpgsqlParameter("before", NpgsqlTypes.NpgsqlDbType.TimestampTz) { Value = (object?)before ?? DBNull.Value });
        command.Parameters.Add(new NpgsqlParameter("beforeId", NpgsqlTypes.NpgsqlDbType.Uuid) { Value = (object?)beforeId ?? DBNull.Value });
        command.Parameters.AddWithValue("limit", limit);
        var items = new List<OrderDto>();
        await using var reader = await command.ExecuteReaderAsync(cancellationToken);
        while (await reader.ReadAsync(cancellationToken)) items.Add(ReadOrder(reader));
        return items;
    }

    public async Task<OrderDto?> GetForDriverAsync(TenantId tenantId, UserId actorId, Guid orderId, CancellationToken cancellationToken)
    {
        await using var connection = await dataSource.OpenConnectionAsync(cancellationToken);
        await using var transaction = await BeginAsync(connection, tenantId, null, cancellationToken);
        OrderDto? order;
        await using (var command = new NpgsqlCommand($"SELECT {OrderColumns} {OrderJoins} WHERE o.tenant_id = @tenant AND o.id = @id AND o.driver_id = @actor", connection, transaction))
        {
            command.Parameters.AddWithValue("tenant", tenantId.Value);
            command.Parameters.AddWithValue("id", orderId);
            command.Parameters.AddWithValue("actor", actorId.Value);
            await using var reader = await command.ExecuteReaderAsync(cancellationToken);
            order = await reader.ReadAsync(cancellationToken) ? ReadOrder(reader) : null;
        }
        return order is null ? null : await LoadDetailsAsync(connection, transaction, tenantId, order, cancellationToken);
    }

    private static async Task<string?> LockForDriverAsync(NpgsqlConnection connection, NpgsqlTransaction transaction, TenantId tenantId, UserId actorId, Guid orderId,
        CancellationToken cancellationToken)
    {
        await using var command = new NpgsqlCommand("SELECT status FROM orders WHERE tenant_id = @tenant AND id = @id AND driver_id = @actor FOR UPDATE", connection, transaction);
        command.Parameters.AddWithValue("tenant", tenantId.Value);
        command.Parameters.AddWithValue("id", orderId);
        command.Parameters.AddWithValue("actor", actorId.Value);
        return await command.ExecuteScalarAsync(cancellationToken) as string;
    }

    public async Task<OrderResult> DriverStepAsync(TenantId tenantId, UserId actorId, Guid orderId, string step, DeliveryLocation? location, CancellationToken cancellationToken)
    {
        var (from, to, action) = step switch
        {
            "pickup" => ("handed_over", "picked_up", "order.picked_up"),
            "depart" => ("picked_up", "on_the_way", "order.on_the_way"),
            _ => throw new ArgumentOutOfRangeException(nameof(step))
        };
        await using var connection = await dataSource.OpenConnectionAsync(cancellationToken);
        await using var transaction = await BeginAsync(connection, tenantId, actorId, cancellationToken);
        var status = await LockForDriverAsync(connection, transaction, tenantId, actorId, orderId, cancellationToken);
        if (status is null) return OrderResult.NotFound;
        if (status != from) return OrderResult.Conflict;
        await SetStatusAsync(connection, transaction, tenantId, orderId, to, cancellationToken);
        await AddHistoryAsync(connection, transaction, tenantId, orderId, to, actorId, null, cancellationToken, location);
        await AuditAsync(connection, transaction, tenantId, actorId, action, orderId, cancellationToken);
        await transaction.CommitAsync(cancellationToken);
        return OrderResult.Success;
    }

    public async Task<byte[]?> SignatureAsync(TenantId tenantId, Guid orderId, CancellationToken cancellationToken)
    {
        await using var connection = await dataSource.OpenConnectionAsync(cancellationToken);
        await using var transaction = await BeginAsync(connection, tenantId, null, cancellationToken);
        await using var read = new NpgsqlCommand("SELECT image FROM delivery_signatures WHERE tenant_id = @tenant AND order_id = @id", connection, transaction);
        read.Parameters.AddWithValue("tenant", tenantId.Value);
        read.Parameters.AddWithValue("id", orderId);
        return await read.ExecuteScalarAsync(cancellationToken) as byte[];
    }

    public async Task<OrderResult> DeliverAsync(TenantId tenantId, UserId actorId, Guid orderId, string receiverName, string? note, IReadOnlyList<DeliveredLineRequest> lines,
        DeliveryLocation? location, CancellationToken cancellationToken, byte[]? signature = null)
    {
        await using var connection = await dataSource.OpenConnectionAsync(cancellationToken);
        await using var transaction = await BeginAsync(connection, tenantId, actorId, cancellationToken);
        var status = await LockForDriverAsync(connection, transaction, tenantId, actorId, orderId, cancellationToken);
        if (status is null) return OrderResult.NotFound;
        if (status != "on_the_way") return OrderResult.Conflict;

        // The baseline is what the warehouse prepared (the ordered quantity when nothing was reported).
        var prepared = new Dictionary<int, decimal>();
        await using (var read = new NpgsqlCommand("SELECT line_no, coalesce(prepared_quantity, quantity) FROM order_items WHERE tenant_id = @tenant AND order_id = @id", connection, transaction))
        {
            read.Parameters.AddWithValue("tenant", tenantId.Value);
            read.Parameters.AddWithValue("id", orderId);
            await using var reader = await read.ExecuteReaderAsync(cancellationToken);
            while (await reader.ReadAsync(cancellationToken)) prepared[reader.GetInt32(0)] = reader.GetDecimal(1);
        }
        if (lines.Count != prepared.Count || lines.Any(l => !prepared.TryGetValue(l.LineNo!.Value, out var max) || l.Quantity > max || (l.Quantity < max && string.IsNullOrEmpty(l.Reason))))
            return OrderResult.InvalidData;

        var shortage = false;
        foreach (var line in lines)
        {
            var less = line.Quantity < prepared[line.LineNo!.Value];
            shortage |= less;
            await using var update = new NpgsqlCommand("""
                UPDATE order_items SET delivered_quantity = @quantity, delivery_reason = @reason WHERE tenant_id = @tenant AND order_id = @id AND line_no = @line
                """, connection, transaction);
            update.Parameters.AddWithValue("quantity", line.Quantity!.Value);
            update.Parameters.Add(new NpgsqlParameter("reason", NpgsqlTypes.NpgsqlDbType.Text) { Value = less ? line.Reason : DBNull.Value });
            update.Parameters.AddWithValue("tenant", tenantId.Value);
            update.Parameters.AddWithValue("id", orderId);
            update.Parameters.AddWithValue("line", line.LineNo!.Value);
            await update.ExecuteNonQueryAsync(cancellationToken);
        }
        await using (var order = new NpgsqlCommand("UPDATE orders SET status = 'delivered', receiver_name = @receiver, delivery_note = @note WHERE tenant_id = @tenant AND id = @id", connection, transaction))
        {
            order.Parameters.AddWithValue("receiver", receiverName);
            order.Parameters.Add(new NpgsqlParameter("note", NpgsqlTypes.NpgsqlDbType.Text) { Value = (object?)note ?? DBNull.Value });
            order.Parameters.AddWithValue("tenant", tenantId.Value);
            order.Parameters.AddWithValue("id", orderId);
            await order.ExecuteNonQueryAsync(cancellationToken);
        }
        if (signature is not null)
        {
            await using var sign = new NpgsqlCommand("INSERT INTO delivery_signatures (order_id, tenant_id, image, taken_by) VALUES (@id, @tenant, @image, @actor)", connection, transaction);
            sign.Parameters.AddWithValue("id", orderId);
            sign.Parameters.AddWithValue("tenant", tenantId.Value);
            sign.Parameters.AddWithValue("image", signature);
            sign.Parameters.AddWithValue("actor", actorId.Value);
            await sign.ExecuteNonQueryAsync(cancellationToken);
        }
        if (shortage) await ReturnStockAsync(connection, transaction, tenantId, actorId, orderId, cancellationToken);
        await SettleAccountAsync(connection, transaction, tenantId, actorId, orderId, delivered: true, cancellationToken);
        await AddHistoryAsync(connection, transaction, tenantId, orderId, "delivered", actorId, shortage ? "shortage" : null, cancellationToken, location);
        await AuditAsync(connection, transaction, tenantId, actorId, "order.delivered", orderId, cancellationToken);
        if (shortage) await AuditAsync(connection, transaction, tenantId, actorId, "order.delivery_shortage", orderId, cancellationToken);
        await transaction.CommitAsync(cancellationToken);
        return OrderResult.Success;
    }

    // Plan step 5.142b: the account follows the delivery. A delivered order is worth what was delivered (its finalized total, pro rata to the quantities
    // delivered); a failed delivery is worth nothing. The difference goes into the account as an adjustment with a note saying why.
    public const string DeliverySettledNote = "delivery settled";
    public const string DeliveryFailedNote = "delivery failed";
    private static async Task SettleAccountAsync(NpgsqlConnection connection, NpgsqlTransaction transaction, TenantId tenantId, UserId actorId, Guid orderId, bool delivered, CancellationToken cancellationToken)
    {
        await using var settle = new NpgsqlCommand("""
            INSERT INTO customer_ledger (tenant_id, customer_id, currency, entry_kind, amount, order_id, note, created_by)
            SELECT o.tenant_id, o.customer_id, o.currency, 'adjustment', d.target - d.booked, o.id, @note, @actor
            FROM orders o CROSS JOIN LATERAL (
                SELECT CASE WHEN @delivered THEN (SELECT CASE WHEN sum(i.quantity * i.unit_price) > 0
                        THEN round(o.total * coalesce(sum(i.delivered_quantity * i.unit_price), 0) / sum(i.quantity * i.unit_price), 3) ELSE o.total END
                    FROM order_items i WHERE i.tenant_id = o.tenant_id AND i.order_id = o.id) ELSE 0 END AS target,
                coalesce((SELECT sum(l.amount) FROM customer_ledger l WHERE l.tenant_id = o.tenant_id AND l.order_id = o.id AND l.entry_kind IN ('invoice', 'adjustment')), 0) AS booked) d
            WHERE o.tenant_id = @tenant AND o.id = @id AND d.target - d.booked <> 0
            """, connection, transaction);
        settle.Parameters.AddWithValue("delivered", delivered);
        settle.Parameters.AddWithValue("note", delivered ? DeliverySettledNote : DeliveryFailedNote);
        settle.Parameters.AddWithValue("actor", actorId.Value);
        settle.Parameters.AddWithValue("tenant", tenantId.Value);
        settle.Parameters.AddWithValue("id", orderId);
        await settle.ExecuteNonQueryAsync(cancellationToken);
    }

    public async Task<OrderResult> FailDeliveryAsync(TenantId tenantId, UserId actorId, Guid orderId, string reason, DeliveryLocation? location, CancellationToken cancellationToken)
    {
        await using var connection = await dataSource.OpenConnectionAsync(cancellationToken);
        await using var transaction = await BeginAsync(connection, tenantId, actorId, cancellationToken);
        var status = await LockForDriverAsync(connection, transaction, tenantId, actorId, orderId, cancellationToken);
        if (status is null) return OrderResult.NotFound;
        if (status is not ("handed_over" or "picked_up" or "on_the_way")) return OrderResult.Conflict;
        await using (var update = new NpgsqlCommand("UPDATE orders SET status = 'delivery_failed', failure_reason = @reason WHERE tenant_id = @tenant AND id = @id", connection, transaction))
        {
            update.Parameters.AddWithValue("reason", reason);
            update.Parameters.AddWithValue("tenant", tenantId.Value);
            update.Parameters.AddWithValue("id", orderId);
            await update.ExecuteNonQueryAsync(cancellationToken);
        }
        await ReturnStockAsync(connection, transaction, tenantId, actorId, orderId, cancellationToken, includeBonus: true);
        await SettleAccountAsync(connection, transaction, tenantId, actorId, orderId, delivered: false, cancellationToken);
        await AddHistoryAsync(connection, transaction, tenantId, orderId, "delivery_failed", actorId, reason, cancellationToken, location);
        await AuditAsync(connection, transaction, tenantId, actorId, "order.delivery_failed", orderId, cancellationToken);
        await transaction.CommitAsync(cancellationToken);
        return OrderResult.Success;
    }

    // The goods that were taken off the warehouse at hand-over and did not reach the customer (everything when the delivery failed, the difference when it was short) go back
    // to the warehouse's counted stock, once. Orders handed over before this existed (stock_left_warehouse false) add nothing.
    private static async Task ReturnStockAsync(NpgsqlConnection connection, NpgsqlTransaction transaction, TenantId tenantId, UserId actorId, Guid orderId, CancellationToken cancellationToken, bool includeBonus = false)
    {
        // Plan step 5.132: the goods go back into the batches they left in (stock_move, kind delivery_back).
        await using (var left = new NpgsqlCommand("SELECT stock_left_warehouse FROM orders WHERE tenant_id = @tenant AND id = @id", connection, transaction))
        {
            left.Parameters.AddWithValue("tenant", tenantId.Value);
            left.Parameters.AddWithValue("id", orderId);
            if (await left.ExecuteScalarAsync(cancellationToken) is true)
            {
                var orderWarehouse = await WarehouseOfOrderAsync(connection, transaction, tenantId, orderId, cancellationToken);
                var back = await QuantityByProductAsync(connection, transaction, tenantId, orderId,
                    includeBonus ? "coalesce(prepared_quantity, quantity) - coalesce(delivered_quantity, 0) + bonus_quantity" : "coalesce(prepared_quantity, quantity) - coalesce(delivered_quantity, 0)",
                    cancellationToken);
                foreach (var (product, quantity) in back)
                {
                    if (quantity <= 0) continue;
                    await StockMoves.ReturnFromSourceAsync(connection, transaction, tenantId, actorId, orderWarehouse, product, quantity, StockMoves.Kind.DeliveryBack,
                        create: false, refType: "order", refId: orderId, sourceWarehouseId: orderWarehouse, sourceKind: StockMoves.Kind.Issue, sourceRefType: "order",
                        sourceRefId: orderId, note: null, cancellationToken);
                }
            }
        }
        await using var done = new NpgsqlCommand("UPDATE orders SET stock_left_warehouse = false WHERE tenant_id = @tenant AND id = @id", connection, transaction);
        done.Parameters.AddWithValue("tenant", tenantId.Value);
        done.Parameters.AddWithValue("id", orderId);
        await done.ExecuteNonQueryAsync(cancellationToken);
    }

    private static async Task<Guid> WarehouseOfOrderAsync(NpgsqlConnection connection, NpgsqlTransaction transaction, TenantId tenantId, Guid orderId, CancellationToken cancellationToken)
    {
        await using var command = new NpgsqlCommand("SELECT warehouse_id FROM orders WHERE tenant_id = @tenant AND id = @id", connection, transaction);
        command.Parameters.AddWithValue("tenant", tenantId.Value);
        command.Parameters.AddWithValue("id", orderId);
        return (Guid)(await command.ExecuteScalarAsync(cancellationToken))!;
    }

    // Sums one quantity expression (a constant SQL text from this file, never user input) per product of an order's lines.
    private static async Task<bool> TracksExpiryAsync(NpgsqlConnection connection, NpgsqlTransaction transaction, TenantId tenantId, Guid productId, CancellationToken cancellationToken)
    {
        await using var command = new NpgsqlCommand("SELECT tracks_expiry FROM products WHERE tenant_id = @tenant AND id = @product", connection, transaction);
        command.Parameters.AddWithValue("tenant", tenantId.Value);
        command.Parameters.AddWithValue("product", productId);
        return await command.ExecuteScalarAsync(cancellationToken) is true;
    }

    // Plan step 5.140: the quantity of a product in a warehouse that has an expiry date (every batch except NOBATCH).
    private static async Task<decimal> DatedQuantityAsync(NpgsqlConnection connection, NpgsqlTransaction transaction, TenantId tenantId, Guid warehouseId, Guid productId, CancellationToken cancellationToken)
    {
        await using var command = new NpgsqlCommand("""
            SELECT coalesce(sum(quantity), 0) FROM stock_batches
            WHERE tenant_id = @tenant AND warehouse_id = @warehouse AND product_id = @product AND batch_number <> @nobatch AND quantity > 0
            """, connection, transaction);
        command.Parameters.AddWithValue("tenant", tenantId.Value);
        command.Parameters.AddWithValue("warehouse", warehouseId);
        command.Parameters.AddWithValue("product", productId);
        command.Parameters.AddWithValue("nobatch", StockMoves.NoBatch);
        return (decimal)(await command.ExecuteScalarAsync(cancellationToken) ?? 0m);
    }

    private static async Task<List<(Guid Product, decimal Quantity)>> QuantityByProductAsync(NpgsqlConnection connection, NpgsqlTransaction transaction, TenantId tenantId, Guid orderId, string expression, CancellationToken cancellationToken)
    {
        var result = new List<(Guid Product, decimal Quantity)>();
        await using var command = new NpgsqlCommand($"SELECT product_id, sum({expression}) FROM order_items WHERE tenant_id = @tenant AND order_id = @id GROUP BY product_id ORDER BY product_id", connection, transaction);
        command.Parameters.AddWithValue("tenant", tenantId.Value);
        command.Parameters.AddWithValue("id", orderId);
        await using var reader = await command.ExecuteReaderAsync(cancellationToken);
        while (await reader.ReadAsync(cancellationToken)) result.Add((reader.GetGuid(0), reader.GetDecimal(1)));
        return result;
    }

    public async Task<bool> HasPlacedOrderForVisitAsync(TenantId tenantId, Guid visitId, CancellationToken cancellationToken)
    {
        await using var connection = await dataSource.OpenConnectionAsync(cancellationToken);
        await using var transaction = await BeginAsync(connection, tenantId, null, cancellationToken);
        await using var command = new NpgsqlCommand("SELECT 1 FROM orders WHERE tenant_id = @tenant AND visit_id = @visit AND status = 'placed' LIMIT 1", connection, transaction);
        command.Parameters.AddWithValue("tenant", tenantId.Value);
        command.Parameters.AddWithValue("visit", visitId);
        return await command.ExecuteScalarAsync(cancellationToken) is not null;
    }

    private static async Task<NpgsqlTransaction> BeginAsync(NpgsqlConnection connection, TenantId tenantId, UserId? actorId, CancellationToken cancellationToken)
    {
        var transaction = await connection.BeginTransactionAsync(cancellationToken);
        await using var set = new NpgsqlCommand("SELECT set_config('app.current_tenant', @tenant, true), set_config('app.current_actor', @actor, true)", connection, transaction);
        set.Parameters.AddWithValue("tenant", tenantId.Value.ToString());
        set.Parameters.AddWithValue("actor", actorId?.Value.ToString() ?? "");
        await set.ExecuteNonQueryAsync(cancellationToken);
        return transaction;
    }

    private static async Task AuditAsync(NpgsqlConnection connection, NpgsqlTransaction transaction, TenantId tenantId, UserId actorId, string action, Guid entity,
        CancellationToken cancellationToken)
    {
        await using var audit = new NpgsqlCommand("""
            INSERT INTO audit_logs (id, tenant_id, actor_id, action, entity_id, occurred_at)
            VALUES (gen_random_uuid(), @tenant, @actor, @action, @entity, now())
            """, connection, transaction);
        audit.Parameters.AddWithValue("tenant", tenantId.Value);
        audit.Parameters.AddWithValue("actor", actorId.Value);
        audit.Parameters.AddWithValue("action", action);
        audit.Parameters.AddWithValue("entity", entity.ToString());
        await audit.ExecuteNonQueryAsync(cancellationToken);
    }
}
