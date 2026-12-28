using LifeDrop.Domain.Common;
using Npgsql;
using NpgsqlTypes;

namespace LifeDrop.Infrastructure.Accounting;

// What the accounting stores share: a transaction of one tenant with its company, a command with the tenant in it, and the audit row in the same transaction.
internal static class AccountingSql
{
    public static NpgsqlCommand Command(NpgsqlTransaction transaction, string sql, TenantId tenantId, params (string Name, NpgsqlDbType Type, object? Value)[] values)
    {
        var command = new NpgsqlCommand(sql, transaction.Connection, transaction);
        command.Parameters.Add(new NpgsqlParameter("tenant", NpgsqlDbType.Uuid) { Value = tenantId.Value });
        foreach (var (name, type, value) in values) command.Parameters.Add(new NpgsqlParameter(name, type) { Value = value ?? DBNull.Value });
        return command;
    }

    public static async Task<(NpgsqlTransaction Transaction, Guid Company)> BeginAsync(NpgsqlConnection connection, TenantId tenantId, CancellationToken cancellationToken)
    {
        var transaction = await connection.BeginTransactionAsync(cancellationToken);
        await using (var set = Command(transaction, "SELECT set_config('app.current_tenant', @tenant::text, true)", tenantId)) await set.ExecuteNonQueryAsync(cancellationToken);
        await using var company = Command(transaction, "SELECT default_company(@tenant)", tenantId);
        return (transaction, (Guid)(await company.ExecuteScalarAsync(cancellationToken))!);
    }

    public static async Task AuditAsync(NpgsqlTransaction transaction, TenantId tenantId, UserId actorId, string action, string entity, CancellationToken cancellationToken)
    {
        await using var audit = Command(transaction, "INSERT INTO audit_logs (id, tenant_id, actor_id, action, entity_id, occurred_at) VALUES (gen_random_uuid(), @tenant, @actor, @action, @entity, now())",
            tenantId, ("actor", NpgsqlDbType.Uuid, actorId.Value), ("action", NpgsqlDbType.Text, action), ("entity", NpgsqlDbType.Text, entity));
        await audit.ExecuteNonQueryAsync(cancellationToken);
    }

    public static string? Text(NpgsqlDataReader reader, int column) => reader.IsDBNull(column) ? null : reader.GetString(column);
}
