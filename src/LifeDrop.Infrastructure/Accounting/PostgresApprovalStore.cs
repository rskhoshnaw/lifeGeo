using System.Text.Json;
using LifeDrop.Application.Accounting;
using LifeDrop.Domain.Common;
using Npgsql;
using static LifeDrop.Infrastructure.Accounting.AccountingSql;

namespace LifeDrop.Infrastructure.Accounting;

// The queue of approvals (migration 0117).
public sealed class PostgresApprovalStore(NpgsqlDataSource dataSource) : ErpStore(dataSource), IApprovalStore
{
    public Task<IReadOnlyList<ApprovalDto>> ListAsync(TenantId tenantId, UserId actorId, ApprovalFilter filter, CancellationToken cancellationToken) =>
        ReadAsync<IReadOnlyList<ApprovalDto>>(tenantId, async (transaction, company) => await RowsAsync(Command(transaction, """
            SELECT q.id, q.seq, q.kind, coalesce(q.order_id, q.payment_id), coalesce(o.number, p.number), s.name, q.amount, q.currency, q.base_amount, q.levels::int, q.status, u.email, q.requested_at,
              EXISTS (SELECT 1 FROM approval_decisions d WHERE d.tenant_id = q.tenant_id AND d.request_id = q.id AND d.decided_by = @me AND d.decision = 'approved'),
              (SELECT coalesce(jsonb_agg(jsonb_build_object('level', d.level, 'decision', d.decision, 'by', w.email, 'at', d.decided_at, 'note', d.note) ORDER BY d.level), '[]')::text
               FROM approval_decisions d LEFT JOIN users w ON w.tenant_id = d.tenant_id AND w.id = d.decided_by WHERE d.tenant_id = q.tenant_id AND d.request_id = q.id)
            FROM approval_requests q LEFT JOIN purchase_orders o ON o.tenant_id = q.tenant_id AND o.id = q.order_id LEFT JOIN supplier_payments p ON p.tenant_id = q.tenant_id AND p.id = q.payment_id
            JOIN suppliers s ON s.tenant_id = q.tenant_id AND s.id = coalesce(o.supplier_id, p.supplier_id) LEFT JOIN users u ON u.tenant_id = q.tenant_id AND u.id = q.requested_by
            WHERE q.tenant_id = @tenant AND q.company_id = @company AND (@status IS NULL OR q.status = @status) AND (@kind IS NULL OR q.kind = @kind) AND (@before IS NULL OR q.seq < @before) ORDER BY q.seq DESC LIMIT @limit
            """, tenantId, P("company", company), P("me", actorId.Value), P("status", filter.Status), P("kind", filter.Kind), P("before", filter.Before), P("limit", (long)filter.Limit)),
            r => new ApprovalDto(r.GetGuid(0), r.GetInt64(1), r.GetString(2), r.GetGuid(3), r.GetString(4), r.GetString(5), r.GetDecimal(6), r.GetString(7), Number(r, 8), r.GetInt32(9), r.GetString(10), Text(r, 11), r.GetFieldValue<DateTimeOffset>(12), r.GetBoolean(13),
                JsonSerializer.Deserialize<List<ApprovalDecisionDto>>(r.GetString(14), JsonSerializerOptions.Web)!), cancellationToken), cancellationToken);

    public Task<ApprovalSummaryDto> SummaryAsync(TenantId tenantId, CancellationToken cancellationToken) =>
        ReadAsync(tenantId, async (transaction, company) =>
        {
            var waiting = await RowsAsync(Command(transaction, "SELECT currency, sum(amount), count(*)::int FROM approval_requests WHERE tenant_id = @tenant AND company_id = @company AND status = 'submitted' GROUP BY 1 ORDER BY 1", tenantId, P("company", company)),
                r => (Money: new ApprovalMoneyDto(r.GetString(0), r.GetDecimal(1)), Count: r.GetInt32(2)), cancellationToken);
            var today = await RowsAsync(Command(transaction, """
                SELECT count(*) FILTER (WHERE status = 'approved')::int, count(*) FILTER (WHERE status = 'rejected')::int FROM approval_requests
                WHERE tenant_id = @tenant AND company_id = @company AND closed_at >= baghdad_today()::timestamp AT TIME ZONE 'Asia/Baghdad'
                """, tenantId, P("company", company)), r => (r.GetInt32(0), r.GetInt32(1)), cancellationToken);
            return new ApprovalSummaryDto(waiting.Sum(w => w.Count), waiting.Select(w => w.Money).ToList(), today[0].Item1, today[0].Item2);
        }, cancellationToken);

    public async Task<LedgerResult> DecideAsync(TenantId tenantId, UserId actorId, Guid requestId, string decision, string? note, CancellationToken cancellationToken) =>
        (await WriteAsync<bool>(tenantId, async (transaction, company) =>
        {
            var action = await ScalarAsync(Command(transaction, "SELECT decide_approval(@tenant, @company, @id, @status, @note, @actor)", tenantId, P("company", company), P("id", requestId), P("status", decision), P("note", note), P("actor", actorId.Value)), cancellationToken);
            if (action is null) return (LedgerResult.NotFound, false);
            if (action is string { Length: > 0 } done)
                await AuditAsync(transaction, tenantId, actorId, done, (await ScalarAsync(Command(transaction, "SELECT coalesce(order_id, payment_id) FROM approval_requests WHERE tenant_id = @tenant AND id = @id", tenantId, P("id", requestId)), cancellationToken))!.ToString()!, cancellationToken);
            return (LedgerResult.Success, true);
        }, cancellationToken)).Result;

    public Task<ApprovalRulesDto> RulesAsync(TenantId tenantId, CancellationToken cancellationToken) =>
        ReadAsync(tenantId, async (transaction, company) =>
        {
            var approvers = (int)(await ScalarAsync(Command(transaction, "SELECT approver_count(@tenant)", tenantId), cancellationToken))!;
            return new ApprovalRulesDto(approvers, await RowsAsync(Command(transaction, """
                SELECT k.kind, coalesce(r.second_level, false), r.above_iqd, u.email, r.updated_at FROM unnest(@kinds) WITH ORDINALITY AS k(kind, place)
                LEFT JOIN approval_rules r ON r.tenant_id = @tenant AND r.company_id = @company AND r.kind = k.kind LEFT JOIN users u ON u.tenant_id = r.tenant_id AND u.id = r.updated_by ORDER BY k.place
                """, tenantId, P("company", company), ("kinds", NpgsqlTypes.NpgsqlDbType.Array | NpgsqlTypes.NpgsqlDbType.Text, Approvals.Kinds)),
                r => new ApprovalRuleDto(r.GetString(0), r.GetBoolean(1), Number(r, 2), Text(r, 3), r.IsDBNull(4) ? null : r.GetFieldValue<DateTimeOffset>(4)), cancellationToken));
        }, cancellationToken);

    public async Task<LedgerResult> SetRuleAsync(TenantId tenantId, UserId actorId, string kind, ApprovalRuleRequest rule, CancellationToken cancellationToken) =>
        (await WriteAsync<bool>(tenantId, async (transaction, company) =>
        {
            await ScalarAsync(Command(transaction, "SELECT set_approval_rule(@tenant, @company, @kind, @second, @above, @actor)", tenantId, P("company", company), P("kind", kind), P("second", rule.SecondLevel), P("above", rule.AboveIqd), P("actor", actorId.Value)), cancellationToken);
            await AuditAsync(transaction, tenantId, actorId, "approvals.rule_changed", FormattableString.Invariant($"{kind}: {(rule.SecondLevel ? $"two levels above {rule.AboveIqd ?? 0:0.###} IQD" : "one level")}"), cancellationToken);
            return (LedgerResult.Success, true);
        }, cancellationToken)).Result;
}
