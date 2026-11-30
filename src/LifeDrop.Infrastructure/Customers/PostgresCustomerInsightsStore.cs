using LifeDrop.Application.Customers;
using LifeDrop.Application.Roles;
using LifeDrop.Domain.Common;
using Npgsql;

namespace LifeDrop.Infrastructure.Customers;

public sealed class PostgresCustomerInsightsStore(NpgsqlDataSource dataSource) : ICustomerInsightsStore
{
    private static async Task<NpgsqlTransaction> BeginAsync(NpgsqlConnection connection, TenantId tenantId, CancellationToken cancellationToken)
    {
        var transaction = await connection.BeginTransactionAsync(cancellationToken);
        await using var set = new NpgsqlCommand("SELECT set_config('app.current_tenant', @tenant, true)", connection, transaction);
        set.Parameters.AddWithValue("tenant", tenantId.Value.ToString());
        await set.ExecuteNonQueryAsync(cancellationToken);
        return transaction;
    }

    public async Task<IReadOnlyList<CustomerSegmentRow>> ListSegmentRowsAsync(TenantId tenantId, AccessScope scope, CancellationToken cancellationToken)
    {
        await using var connection = await dataSource.OpenConnectionAsync(cancellationToken);
        await using var transaction = await BeginAsync(connection, tenantId, cancellationToken);
        var visible = scope.Scope switch
        {
            DataScope.Tenant => "TRUE",
            DataScope.Region when scope.RegionId is not null => "(c.owner_user_id = @scopeActor OR c.region_id = @scopeRegion)",
            _ => "c.owner_user_id = @scopeActor"
        } + scope.DoctorFilter("c.type");
        await using var command = new NpgsqlCommand($"""
            SELECT c.id, c.code, c.name,
                   (WITH RECURSIVE up(id, parent_id, kind, name) AS (
                        SELECT p.id, p.parent_id, p.kind, p.name FROM places p WHERE p.id = c.place_id
                        UNION ALL SELECT p.id, p.parent_id, p.kind, p.name FROM places p JOIN up ON p.id = up.parent_id)
                    SELECT name FROM up WHERE kind = 'city' LIMIT 1),
                   o.orders, o.last_order, c.priority, c.created_at < now() - interval '90 days'
            FROM customers c
            LEFT JOIN LATERAL (SELECT count(*) FILTER (WHERE x.created_at >= now() - interval '180 days')::int AS orders, max(x.created_at) AS last_order
                               FROM orders x WHERE x.tenant_id = c.tenant_id AND x.customer_id = c.id AND x.status <> 'cancelled') o ON TRUE
            WHERE c.tenant_id = @tenant AND c.approval_status = 'approved' AND c.archived_at IS NULL AND lower(c.type) <> 'doctor' AND {visible}
            LIMIT 2000
            """, connection, transaction);
        command.Parameters.AddWithValue("tenant", tenantId.Value);
        command.Parameters.AddWithValue("scopeActor", scope.ActorId.Value);
        command.Parameters.AddWithValue("scopeRegion", (object?)scope.RegionId ?? DBNull.Value);
        var items = new List<CustomerSegmentRow>();
        await using var reader = await command.ExecuteReaderAsync(cancellationToken);
        while (await reader.ReadAsync(cancellationToken))
            items.Add(new CustomerSegmentRow(reader.GetGuid(0), reader.GetString(1), reader.GetString(2), reader.IsDBNull(3) ? null : reader.GetString(3), reader.GetInt32(4),
                reader.IsDBNull(5) ? null : reader.GetFieldValue<DateTimeOffset>(5), reader.GetString(6), reader.GetBoolean(7)));
        return items;
    }

    public async Task<IReadOnlyList<LapsedCustomerDto>> ListLapsedAsync(TenantId tenantId, AccessScope scope, int days, int limit, CancellationToken cancellationToken)
    {
        await using var connection = await dataSource.OpenConnectionAsync(cancellationToken);
        await using var transaction = await BeginAsync(connection, tenantId, cancellationToken);
        var visible = scope.Scope switch
        {
            DataScope.Tenant => "TRUE",
            DataScope.Region when scope.RegionId is not null => "(c.owner_user_id = @scopeActor OR c.region_id = @scopeRegion)",
            _ => "c.owner_user_id = @scopeActor"
        } + scope.DoctorFilter("c.type");
        await using var command = new NpgsqlCommand($"""
            SELECT * FROM (
                SELECT c.id, c.code, c.name,
                       (WITH RECURSIVE up(id, parent_id, kind, name) AS (
                            SELECT p.id, p.parent_id, p.kind, p.name FROM places p WHERE p.id = c.place_id
                            UNION ALL SELECT p.id, p.parent_id, p.kind, p.name FROM places p JOIN up ON p.id = up.parent_id)
                        SELECT name FROM up WHERE kind = 'city' LIMIT 1) AS city,
                       u.email, lo.last_order,
                       ((now() AT TIME ZONE 'Asia/Baghdad')::date - (COALESCE(lo.last_order, c.created_at) AT TIME ZONE 'Asia/Baghdad')::date)::int AS days_since
                FROM customers c
                LEFT JOIN users u ON u.tenant_id = c.tenant_id AND u.id = c.owner_user_id
                LEFT JOIN LATERAL (SELECT max(o.created_at) AS last_order FROM orders o WHERE o.tenant_id = c.tenant_id AND o.customer_id = c.id AND o.status <> 'cancelled') lo ON TRUE
                WHERE c.tenant_id = @tenant AND c.approval_status = 'approved' AND c.archived_at IS NULL AND lower(c.type) <> 'doctor' AND {visible}
            ) x
            WHERE x.days_since >= @days
            ORDER BY x.days_since DESC, x.code
            LIMIT @limit
            """, connection, transaction);
        command.Parameters.AddWithValue("tenant", tenantId.Value);
        command.Parameters.AddWithValue("scopeActor", scope.ActorId.Value);
        command.Parameters.AddWithValue("scopeRegion", (object?)scope.RegionId ?? DBNull.Value);
        command.Parameters.AddWithValue("days", days);
        command.Parameters.AddWithValue("limit", limit);
        var items = new List<LapsedCustomerDto>();
        await using var reader = await command.ExecuteReaderAsync(cancellationToken);
        while (await reader.ReadAsync(cancellationToken))
            items.Add(new LapsedCustomerDto(reader.GetGuid(0), reader.GetString(1), reader.GetString(2), reader.IsDBNull(3) ? null : reader.GetString(3),
                reader.IsDBNull(4) ? null : reader.GetString(4), reader.IsDBNull(5) ? null : reader.GetFieldValue<DateTimeOffset>(5), reader.GetInt32(6)));
        return items;
    }

    public async Task<SuggestedOrderDto> GetSuggestedOrderAsync(TenantId tenantId, Guid customerId, CancellationToken cancellationToken)
    {
        await using var connection = await dataSource.OpenConnectionAsync(cancellationToken);
        await using var transaction = await BeginAsync(connection, tenantId, cancellationToken);

        DateTimeOffset? lastAt = null;
        var last = new List<SuggestedProductDto>();
        await using (var command = new NpgsqlCommand("""
            WITH latest AS (
                SELECT o.id, o.created_at FROM orders o WHERE o.tenant_id = @tenant AND o.customer_id = @customer AND o.status <> 'cancelled' ORDER BY o.created_at DESC, o.id LIMIT 1)
            SELECT l.created_at, p.id, p.code, p.name, p.unit, i.quantity
            FROM latest l
            JOIN order_items i ON i.tenant_id = @tenant AND i.order_id = l.id
            JOIN products p ON p.tenant_id = i.tenant_id AND p.id = i.product_id AND p.status = 'active' AND p.available
            ORDER BY i.line_no
            """, connection, transaction))
        {
            command.Parameters.AddWithValue("tenant", tenantId.Value);
            command.Parameters.AddWithValue("customer", customerId);
            await using var reader = await command.ExecuteReaderAsync(cancellationToken);
            while (await reader.ReadAsync(cancellationToken))
            {
                lastAt = reader.GetFieldValue<DateTimeOffset>(0);
                last.Add(new SuggestedProductDto(reader.GetGuid(1), reader.GetString(2), reader.GetString(3), reader.GetString(4), reader.GetDecimal(5), 1));
            }
        }
        if (lastAt is null)
        {
            // An order whose products are all gone still counts as "has ordered": say when.
            await using var when = new NpgsqlCommand("SELECT max(created_at) FROM orders WHERE tenant_id = @tenant AND customer_id = @customer AND status <> 'cancelled'", connection, transaction);
            when.Parameters.AddWithValue("tenant", tenantId.Value);
            when.Parameters.AddWithValue("customer", customerId);
            var value = await when.ExecuteScalarAsync(cancellationToken);
            if (value is DateTime moment) lastAt = new DateTimeOffset(DateTime.SpecifyKind(moment, DateTimeKind.Utc));
            else if (value is DateTimeOffset offset) lastAt = offset;
        }

        var frequent = new List<SuggestedProductDto>();
        await using (var command = new NpgsqlCommand("""
            SELECT p.id, p.code, p.name, p.unit, (array_agg(i.quantity ORDER BY o.created_at DESC))[1], count(DISTINCT o.id)::int
            FROM orders o
            JOIN order_items i ON i.tenant_id = o.tenant_id AND i.order_id = o.id
            JOIN products p ON p.tenant_id = i.tenant_id AND p.id = i.product_id AND p.status = 'active' AND p.available
            WHERE o.tenant_id = @tenant AND o.customer_id = @customer AND o.status <> 'cancelled' AND o.created_at >= now() - interval '180 days'
            GROUP BY p.id, p.code, p.name, p.unit
            HAVING count(DISTINCT o.id) >= 2
            ORDER BY count(DISTINCT o.id) DESC, p.code COLLATE "C"
            LIMIT 8
            """, connection, transaction))
        {
            command.Parameters.AddWithValue("tenant", tenantId.Value);
            command.Parameters.AddWithValue("customer", customerId);
            await using var reader = await command.ExecuteReaderAsync(cancellationToken);
            while (await reader.ReadAsync(cancellationToken))
                frequent.Add(new SuggestedProductDto(reader.GetGuid(0), reader.GetString(1), reader.GetString(2), reader.GetString(3), reader.GetDecimal(4), reader.GetInt32(5)));
        }
        return new SuggestedOrderDto(lastAt, last, frequent);
    }
}
