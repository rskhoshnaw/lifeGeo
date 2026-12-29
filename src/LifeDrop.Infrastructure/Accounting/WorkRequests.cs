using LifeDrop.Application.Accounting;
using LifeDrop.Domain.Common;
using Npgsql;
using NpgsqlTypes;

namespace LifeDrop.Infrastructure.Accounting;

// What the stores that do the work ask about its approval (migration 0122), in their own transaction.
internal static class WorkRequests
{
    public static async Task<bool> NeedsAsync(NpgsqlTransaction transaction, TenantId tenantId, string kind, decimal? value, UserId actorId, CancellationToken cancellationToken)
    {
        await using var command = AccountingSql.Command(transaction, "SELECT work_needs_approval(@tenant, @kind, @value, @actor)", tenantId, ("kind", NpgsqlDbType.Text, kind), ("value", NpgsqlDbType.Numeric, value), ("actor", NpgsqlDbType.Uuid, actorId.Value));
        return await command.ExecuteScalarAsync(cancellationToken) is true;
    }

    public static async Task<bool> MayApproveAsync(NpgsqlTransaction transaction, TenantId tenantId, string kind, UserId userId, CancellationToken cancellationToken)
    {
        await using var command = AccountingSql.Command(transaction, "SELECT may_approve_work(@tenant, @kind, @user)", tenantId, ("kind", NpgsqlDbType.Text, kind), ("user", NpgsqlDbType.Uuid, userId.Value));
        return await command.ExecuteScalarAsync(cancellationToken) is true;
    }

    // Closed first, so a second decision waits here and then does nothing; it is undone with the transaction when the work itself is refused.
    public static async Task<bool> CloseAsync(NpgsqlTransaction transaction, TenantId tenantId, Guid requestId, string status, string? note, UserId by, CancellationToken cancellationToken)
    {
        await using (var command = AccountingSql.Command(transaction, "SELECT close_work_request(@tenant, @id, @status, @note, @actor)", tenantId, ("id", NpgsqlDbType.Uuid, requestId), ("status", NpgsqlDbType.Text, status), ("note", NpgsqlDbType.Text, note), ("actor", NpgsqlDbType.Uuid, by.Value)))
            if (await command.ExecuteScalarAsync(cancellationToken) is not true) return false;
        await AccountingSql.AuditAsync(transaction, tenantId, by, $"approvals.work_{status}", requestId.ToString(), cancellationToken);
        return true;
    }

    public static Task<bool> ApproveAsync(NpgsqlTransaction transaction, TenantId tenantId, WorkApproval approval, CancellationToken cancellationToken) =>
        CloseAsync(transaction, tenantId, approval.RequestId, "approved", approval.Note, approval.By, cancellationToken);
}
