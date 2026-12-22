using LifeDrop.Application.Customers;
using LifeDrop.Domain.Common;
using Npgsql;

namespace LifeDrop.Infrastructure.Customers;

public sealed class PostgresStockShortageStore(NpgsqlDataSource dataSource) : IStockShortageStore
{
    private static async Task<NpgsqlTransaction> BeginAsync(NpgsqlConnection connection, TenantId tenantId, CancellationToken cancellationToken)
    {
        var transaction = await connection.BeginTransactionAsync(cancellationToken);
        await using var set = new NpgsqlCommand("SELECT set_config('app.current_tenant', @tenant, true)", connection, transaction);
        set.Parameters.AddWithValue("tenant", tenantId.Value.ToString());
        await set.ExecuteNonQueryAsync(cancellationToken);
        return transaction;
    }

    public async Task<bool> ReportAsync(TenantId tenantId, UserId actorId, Guid customerId, ReportShortageRequest request, string? note, CancellationToken cancellationToken)
    {
        await using var connection = await dataSource.OpenConnectionAsync(cancellationToken);
        await using var transaction = await BeginAsync(connection, tenantId, cancellationToken);
        await using (var exists = new NpgsqlCommand("SELECT 1 FROM products WHERE tenant_id = @tenant AND id = @product AND status = 'active'", connection, transaction))
        {
            exists.Parameters.AddWithValue("tenant", tenantId.Value);
            exists.Parameters.AddWithValue("product", request.ProductId);
            if (await exists.ExecuteScalarAsync(cancellationToken) is null) return false;
        }
        // The same open report again only refreshes it (its time and note); nobody sees two lines for one shortage.
        await using var upsert = new NpgsqlCommand("""
            INSERT INTO stock_shortages (tenant_id, customer_id, product_id, visit_id, reported_by, note)
            VALUES (@tenant, @customer, @product, @visit, @actor, @note)
            ON CONFLICT (tenant_id, customer_id, product_id) WHERE resolved_at IS NULL
            DO UPDATE SET created_at = now(), reported_by = EXCLUDED.reported_by, visit_id = EXCLUDED.visit_id, note = COALESCE(EXCLUDED.note, stock_shortages.note)
            """, connection, transaction);
        upsert.Parameters.AddWithValue("tenant", tenantId.Value);
        upsert.Parameters.AddWithValue("customer", customerId);
        upsert.Parameters.AddWithValue("product", request.ProductId);
        upsert.Parameters.Add(new NpgsqlParameter("visit", NpgsqlTypes.NpgsqlDbType.Uuid) { Value = (object?)request.VisitId ?? DBNull.Value });
        upsert.Parameters.AddWithValue("actor", actorId.Value);
        upsert.Parameters.Add(new NpgsqlParameter("note", NpgsqlTypes.NpgsqlDbType.Text) { Value = (object?)note ?? DBNull.Value });
        await upsert.ExecuteNonQueryAsync(cancellationToken);
        await transaction.CommitAsync(cancellationToken);
        return true;
    }

    public async Task<ShortageSummaryDto> SummaryAsync(TenantId tenantId, int days, int maxOpen, CancellationToken cancellationToken)
    {
        await using var connection = await dataSource.OpenConnectionAsync(cancellationToken);
        await using var transaction = await BeginAsync(connection, tenantId, cancellationToken);
        var products = new List<ShortageProductDto>();
        await using (var command = new NpgsqlCommand("""
            SELECT p.id, p.code, p.name, count(*)::int, count(DISTINCT s.customer_id)::int, max(s.created_at)
            FROM stock_shortages s JOIN products p ON p.tenant_id = s.tenant_id AND p.id = s.product_id
            WHERE s.tenant_id = @tenant AND s.resolved_at IS NULL AND s.created_at >= now() - make_interval(days => @days)
            GROUP BY p.id, p.code, p.name
            ORDER BY count(*) DESC, p.code COLLATE "C"
            """, connection, transaction))
        {
            command.Parameters.AddWithValue("tenant", tenantId.Value);
            command.Parameters.AddWithValue("days", days);
            await using var reader = await command.ExecuteReaderAsync(cancellationToken);
            while (await reader.ReadAsync(cancellationToken))
                products.Add(new ShortageProductDto(reader.GetGuid(0), reader.GetString(1), reader.GetString(2), reader.GetInt32(3), reader.GetInt32(4), reader.GetFieldValue<DateTimeOffset>(5)));
        }
        var open = new List<ShortageDto>();
        await using (var command = new NpgsqlCommand("""
            SELECT s.id, c.id, c.code, c.name, p.id, p.code, p.name, s.note, u.email, s.created_at
            FROM stock_shortages s
            JOIN products p ON p.tenant_id = s.tenant_id AND p.id = s.product_id
            JOIN customers c ON c.tenant_id = s.tenant_id AND c.id = s.customer_id
            LEFT JOIN users u ON u.tenant_id = s.tenant_id AND u.id = s.reported_by
            WHERE s.tenant_id = @tenant AND s.resolved_at IS NULL AND s.created_at >= now() - make_interval(days => @days)
            ORDER BY s.created_at DESC, s.id
            LIMIT @max
            """, connection, transaction))
        {
            command.Parameters.AddWithValue("tenant", tenantId.Value);
            command.Parameters.AddWithValue("days", days);
            command.Parameters.AddWithValue("max", maxOpen);
            await using var reader = await command.ExecuteReaderAsync(cancellationToken);
            while (await reader.ReadAsync(cancellationToken))
                open.Add(new ShortageDto(reader.GetGuid(0), reader.GetGuid(1), reader.GetString(2), reader.GetString(3), reader.GetGuid(4), reader.GetString(5), reader.GetString(6),
                    reader.IsDBNull(7) ? null : reader.GetString(7), reader.IsDBNull(8) ? null : reader.GetString(8), reader.GetFieldValue<DateTimeOffset>(9)));
        }
        return new ShortageSummaryDto(days, products, open);
    }

    public async Task<bool> ResolveAsync(TenantId tenantId, UserId actorId, Guid shortageId, CancellationToken cancellationToken)
    {
        await using var connection = await dataSource.OpenConnectionAsync(cancellationToken);
        await using var transaction = await BeginAsync(connection, tenantId, cancellationToken);
        await using var command = new NpgsqlCommand("UPDATE stock_shortages SET resolved_at = now(), resolved_by = @actor WHERE tenant_id = @tenant AND id = @id AND resolved_at IS NULL", connection, transaction);
        command.Parameters.AddWithValue("tenant", tenantId.Value);
        command.Parameters.AddWithValue("id", shortageId);
        command.Parameters.AddWithValue("actor", actorId.Value);
        var changed = await command.ExecuteNonQueryAsync(cancellationToken) > 0;
        if (changed) await transaction.CommitAsync(cancellationToken);
        return changed;
    }
}
