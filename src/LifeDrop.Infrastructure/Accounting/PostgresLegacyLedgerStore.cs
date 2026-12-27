using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using LifeDrop.Application.Accounting;
using LifeDrop.Domain.Common;
using Npgsql;
using NpgsqlTypes;

namespace LifeDrop.Infrastructure.Accounting;

// Plan step 5.138: the ledger rows of the legacy import. The unique index on (tenant, legacy_source_id) is the last guard against a second copy.
public sealed class PostgresLegacyLedgerStore(NpgsqlDataSource dataSource) : ILegacyLedgerStore
{
    public async Task<IReadOnlyDictionary<string, Guid>> FindCustomersAsync(TenantId tenantId, IReadOnlyCollection<string> codes, CancellationToken cancellationToken)
    {
        await using var connection = await dataSource.OpenConnectionAsync(cancellationToken);
        await using var transaction = await BeginAsync(connection, tenantId, null, cancellationToken);
        await using var command = new NpgsqlCommand("SELECT code, id FROM customers WHERE tenant_id = @tenant AND code = ANY(@codes)", connection, transaction);
        command.Parameters.AddWithValue("tenant", tenantId.Value);
        command.Parameters.Add(new NpgsqlParameter("codes", NpgsqlDbType.Array | NpgsqlDbType.Text) { Value = codes.ToArray() });
        var result = new Dictionary<string, Guid>(StringComparer.Ordinal);
        await using var reader = await command.ExecuteReaderAsync(cancellationToken);
        while (await reader.ReadAsync(cancellationToken)) result[reader.GetString(0)] = reader.GetGuid(1);
        return result;
    }

    public async Task<IReadOnlySet<string>> ExistingSourceIdsAsync(TenantId tenantId, IReadOnlyCollection<string> sourceIds, CancellationToken cancellationToken)
    {
        await using var connection = await dataSource.OpenConnectionAsync(cancellationToken);
        await using var transaction = await BeginAsync(connection, tenantId, null, cancellationToken);
        await using var command = new NpgsqlCommand("SELECT legacy_source_id FROM customer_ledger WHERE tenant_id = @tenant AND legacy_source_id = ANY(@ids)", connection, transaction);
        command.Parameters.AddWithValue("tenant", tenantId.Value);
        command.Parameters.Add(new NpgsqlParameter("ids", NpgsqlDbType.Array | NpgsqlDbType.Text) { Value = sourceIds.ToArray() });
        var result = new HashSet<string>(StringComparer.Ordinal);
        await using var reader = await command.ExecuteReaderAsync(cancellationToken);
        while (await reader.ReadAsync(cancellationToken)) result.Add(reader.GetString(0));
        return result;
    }

    public async Task<IReadOnlyList<LegacyBalanceTotal>> BalanceTotalsAsync(TenantId tenantId, CancellationToken cancellationToken)
    {
        await using var connection = await dataSource.OpenConnectionAsync(cancellationToken);
        await using var transaction = await BeginAsync(connection, tenantId, null, cancellationToken);
        await using var command = new NpgsqlCommand("""
            SELECT c.code, l.currency,
                   coalesce(sum(l.amount) FILTER (WHERE l.legacy_source_id IS NULL), 0),
                   coalesce(sum(l.amount) FILTER (WHERE l.legacy_source_id IS NOT NULL), 0)
            FROM customer_ledger l
            JOIN customers c ON c.tenant_id = l.tenant_id AND c.id = l.customer_id
            WHERE l.tenant_id = @tenant
            GROUP BY c.code, l.currency
            """, connection, transaction);
        command.Parameters.AddWithValue("tenant", tenantId.Value);
        var result = new List<LegacyBalanceTotal>();
        await using var reader = await command.ExecuteReaderAsync(cancellationToken);
        while (await reader.ReadAsync(cancellationToken)) result.Add(new LegacyBalanceTotal(reader.GetString(0), reader.GetString(1), reader.GetDecimal(2), reader.GetDecimal(3)));
        return result;
    }

    public async Task InsertAsync(TenantId tenantId, UserId actorId, IReadOnlyList<LegacyLedgerInsert> rows, CancellationToken cancellationToken)
    {
        await using var connection = await dataSource.OpenConnectionAsync(cancellationToken);
        await using var transaction = await BeginAsync(connection, tenantId, actorId, cancellationToken);
        var batch = Guid.NewGuid();
        foreach (var row in rows)
        {
            await using var insert = new NpgsqlCommand("""
                INSERT INTO customer_ledger (tenant_id, customer_id, currency, entry_kind, amount, note, created_by, created_at, legacy_source_id)
                VALUES (@tenant, @customer, @currency, @kind, @amount, @note, @actor, (@day::date + interval '12 hours') AT TIME ZONE 'Asia/Baghdad', @source)
                """, connection, transaction);
            insert.Parameters.AddWithValue("tenant", tenantId.Value);
            insert.Parameters.AddWithValue("customer", row.CustomerId);
            insert.Parameters.AddWithValue("currency", row.Currency);
            insert.Parameters.AddWithValue("kind", row.Kind);
            insert.Parameters.AddWithValue("amount", row.SignedAmount);
            insert.Parameters.AddWithValue("note", (object?)row.Note ?? DBNull.Value);
            insert.Parameters.AddWithValue("actor", actorId.Value);
            insert.Parameters.Add(new NpgsqlParameter<DateTime>("day", row.Day.ToDateTime(TimeOnly.MinValue)) { NpgsqlDbType = NpgsqlDbType.Date });
            insert.Parameters.AddWithValue("source", row.SourceId);
            await insert.ExecuteNonQueryAsync(cancellationToken);
        }
        await using (var audit = new NpgsqlCommand("""
            INSERT INTO audit_logs (id, tenant_id, actor_id, action, entity_id, occurred_at)
            VALUES (gen_random_uuid(), @tenant, @actor, 'legacy_ledger.imported', @entity, now())
            """, connection, transaction))
        {
            audit.Parameters.AddWithValue("tenant", tenantId.Value);
            audit.Parameters.AddWithValue("actor", actorId.Value);
            audit.Parameters.AddWithValue("entity", batch.ToString());
            await audit.ExecuteNonQueryAsync(cancellationToken);
        }
        await transaction.CommitAsync(cancellationToken);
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
}
