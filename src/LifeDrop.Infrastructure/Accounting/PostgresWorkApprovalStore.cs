using System.Text.Json;
using LifeDrop.Application.Accounting;
using LifeDrop.Domain.Common;
using Npgsql;
using NpgsqlTypes;
using static LifeDrop.Infrastructure.Accounting.AccountingSql;

namespace LifeDrop.Infrastructure.Accounting;

// The rules and the requests of approvals of daily work (migration 0122).
public sealed class PostgresWorkApprovalStore(NpgsqlDataSource dataSource) : ErpStore(dataSource), IWorkApprovalStore
{
    private static readonly JsonSerializerOptions Json = JsonSerializerOptions.Web;

    public Task<WorkRulesDto> RulesAsync(TenantId tenantId, UserId actorId, CancellationToken cancellationToken) =>
        ReadAsync(tenantId, async (transaction, company) =>
        {
            var rules = await RowsAsync(Command(transaction, """
                SELECT k.kind, coalesce(w.required, false) OR k.kind IN ('unbatched_handover', 'accounting_start'), w.above, u.email, w.updated_at,
                  (SELECT coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'name', r.name) ORDER BY r.name), '[]')::text FROM work_rule_roles x JOIN roles r ON r.tenant_id = x.tenant_id AND r.id = x.role_id WHERE x.tenant_id = @tenant AND x.kind = k.kind),
                  (SELECT count(*)::int FROM work_approvers(@tenant, k.kind)), may_approve_work(@tenant, k.kind, @actor)
                FROM unnest(@kinds) WITH ORDINALITY AS k(kind, place) LEFT JOIN work_rules w ON w.tenant_id = @tenant AND w.company_id = @company AND w.kind = k.kind LEFT JOIN users u ON u.tenant_id = w.tenant_id AND u.id = w.updated_by ORDER BY k.place
                """, tenantId, P("company", company), P("actor", actorId.Value), ("kinds", NpgsqlDbType.Array | NpgsqlDbType.Text, WorkApprovals.Kinds)),
                r => new WorkRuleDto(r.GetString(0), r.GetBoolean(1), Number(r, 2), JsonSerializer.Deserialize<List<WorkRoleDto>>(r.GetString(5), Json)!, r.GetInt32(6), r.GetBoolean(7), Text(r, 3), r.IsDBNull(4) ? null : r.GetFieldValue<DateTimeOffset>(4)), cancellationToken);
            var start = (await RowsAsync(Command(transaction, "SELECT planned_start, posting_enabled FROM accounting_settings WHERE tenant_id = @tenant AND company_id = @company", tenantId, P("company", company)), r => (Day(r, 0), r.GetBoolean(1)), cancellationToken)).FirstOrDefault();
            var roles = await RowsAsync(Command(transaction, "SELECT id, name FROM roles WHERE tenant_id = @tenant ORDER BY name", tenantId), r => new WorkRoleDto(r.GetGuid(0), r.GetString(1)), cancellationToken);
            return new WorkRulesDto(rules, roles, start.Item1, start.Item2);
        }, cancellationToken);

    public async Task<LedgerResult> SetRuleAsync(TenantId tenantId, UserId actorId, string kind, WorkRuleRequest rule, CancellationToken cancellationToken) =>
        (await WriteAsync<bool>(tenantId, async (transaction, company) =>
        {
            var roles = rule.RoleIds!.ToArray();
            await ScalarAsync(Command(transaction, """
                INSERT INTO work_rules (tenant_id, company_id, kind, required, above, updated_by) VALUES (@tenant, @company, @kind, @required, @above, @actor)
                ON CONFLICT (tenant_id, company_id, kind) DO UPDATE SET required = excluded.required, above = excluded.above, updated_by = excluded.updated_by, updated_at = now()
                """, tenantId, P("company", company), P("kind", kind), P("required", rule.Required), P("above", rule.Above), P("actor", actorId.Value)), cancellationToken);
            await ScalarAsync(Command(transaction, "DELETE FROM work_rule_roles WHERE tenant_id = @tenant AND company_id = @company AND kind = @kind", tenantId, P("company", company), P("kind", kind)), cancellationToken);
            var written = await RowsAsync(Command(transaction, "INSERT INTO work_rule_roles (tenant_id, company_id, kind, role_id) SELECT @tenant, @company, @kind, id FROM roles WHERE tenant_id = @tenant AND id = ANY (@roles) RETURNING role_id",
                tenantId, P("company", company), P("kind", kind), ("roles", NpgsqlDbType.Array | NpgsqlDbType.Uuid, roles)), r => r.GetGuid(0), cancellationToken);
            if (written.Count != roles.Length) return (LedgerResult.InvalidData, false);
            // Roles that nobody has would stop the work.
            if (await ScalarAsync(Command(transaction, "SELECT 1 FROM work_approvers(@tenant, @kind) LIMIT 1", tenantId, P("kind", kind)), cancellationToken) is null && (rule.Required || roles.Length > 0)) return (LedgerResult.WrongState, false);
            await AuditAsync(transaction, tenantId, actorId, "approvals.work_rule_changed", FormattableString.Invariant($"{kind}: {(rule.Required ? "needed" : "not needed")}{(rule.Above is { } above ? $" above {above:0.###}" : "")}, {roles.Length} roles"), cancellationToken);
            return (LedgerResult.Success, true);
        }, cancellationToken)).Result;

    public async Task<LedgerResult> SetPlannedStartAsync(TenantId tenantId, UserId actorId, DateOnly? month, CancellationToken cancellationToken) =>
        (await WriteAsync<bool>(tenantId, async (transaction, company) =>
        {
            if (await ScalarAsync(Command(transaction, "UPDATE accounting_settings SET planned_start = @month WHERE tenant_id = @tenant AND company_id = @company AND NOT posting_enabled RETURNING company_id", tenantId, P("company", company), P("month", month)), cancellationToken) is null)
                return (LedgerResult.WrongState, false);
            await AuditAsync(transaction, tenantId, actorId, "accounting.start_planned", month?.ToString("yyyy-MM", System.Globalization.CultureInfo.InvariantCulture) ?? "none", cancellationToken);
            return (LedgerResult.Success, true);
        }, cancellationToken)).Result;

    public Task<bool> MayApproveAsync(TenantId tenantId, string kind, UserId userId, CancellationToken cancellationToken) =>
        ReadAsync(tenantId, (transaction, _) => WorkRequests.MayApproveAsync(transaction, tenantId, kind, userId, cancellationToken), cancellationToken);

    public Task<IReadOnlyList<WorkRequestDto>> ListAsync(TenantId tenantId, UserId actorId, string? status, string? kind, Guid? orderId, long? before, int limit, CancellationToken cancellationToken) =>
        ReadAsync<IReadOnlyList<WorkRequestDto>>(tenantId, async (transaction, company) => await RowsAsync(Command(transaction, """
            WITH mine AS MATERIALIZED (SELECT k FROM unnest(@kinds) k WHERE may_approve_work(@tenant, k, @actor))
            SELECT q.id, q.seq, q.kind, q.title, q.amount, q.currency, q.reason, q.status, u.email, q.requested_at, d.email, q.decided_at, q.decision_note, q.order_id, q.requested_by = @actor, q.kind IN (SELECT k FROM mine),
              q.payload::text, (q.payload ->> 'date')::date,
              CASE WHEN q.kind = 'journal_voucher' THEN (SELECT jsonb_agg(jsonb_build_object('code', a.code, 'name', a.name, 'systemKey', a.system_key, 'currency', l ->> 'currency', 'debit', coalesce((l ->> 'debit')::numeric, 0), 'credit', coalesce((l ->> 'credit')::numeric, 0), 'note', l ->> 'note') ORDER BY n)::text
                FROM jsonb_array_elements(q.payload -> 'lines') WITH ORDINALITY x(l, n) JOIN gl_accounts a ON a.tenant_id = q.tenant_id AND a.id = (l ->> 'accountId')::uuid) END
            FROM work_requests q LEFT JOIN users u ON u.tenant_id = q.tenant_id AND u.id = q.requested_by LEFT JOIN users d ON d.tenant_id = q.tenant_id AND d.id = q.decided_by
            WHERE q.tenant_id = @tenant AND q.company_id = @company AND (q.requested_by = @actor OR q.kind IN (SELECT k FROM mine)) AND (@status IS NULL OR q.status = @status) AND (@kind IS NULL OR q.kind = @kind) AND (@order IS NULL OR q.order_id = @order)
              AND (@before IS NULL OR q.seq < @before) ORDER BY q.seq DESC LIMIT @limit
            """, tenantId, P("company", company), P("actor", actorId.Value), P("status", status), P("kind", kind), P("order", orderId), P("before", before), P("limit", (long)limit), ("kinds", NpgsqlDbType.Array | NpgsqlDbType.Text, WorkApprovals.Kinds)),
            r =>
            {
                var p = JsonSerializer.Deserialize<WorkPayload>(r.GetString(16), Json)!;
                return new WorkRequestDto(r.GetGuid(0), r.GetInt64(1), r.GetString(2), r.GetString(3), Number(r, 4), Text(r, 5), Text(r, 6), r.GetString(7), Text(r, 8), r.GetFieldValue<DateTimeOffset>(9), Text(r, 10), r.IsDBNull(11) ? null : r.GetFieldValue<DateTimeOffset>(11), Text(r, 12),
                    Id(r, 13), r.GetBoolean(14), r.GetBoolean(15), p.Finalize?.DiscountPercent, p.Was, p.Count?.Quantity ?? p.Was - p.WriteOff?.Quantity, p.Count is not null ? "count" : p.WriteOff?.Reason, Day(r, 17),
                    r.IsDBNull(18) ? [] : JsonSerializer.Deserialize<List<WorkLineDto>>(r.GetString(18), Json)!);
            }, cancellationToken), cancellationToken);

    public async Task<LedgerResult> CreateAsync(TenantId tenantId, UserId actorId, CreateWorkRequest request, Guid? onlyStaffOf, CancellationToken cancellationToken) =>
        (await WriteAsync<bool>(tenantId, async (transaction, company) =>
        {
            await ScalarAsync(Command(transaction, "SELECT lock_document(@id)::text", tenantId, P("id", request.Id)), cancellationToken);
            if (await ScalarAsync(Command(transaction, "SELECT 1 FROM work_requests WHERE tenant_id = @tenant AND id = @id", tenantId, P("id", request.Id)), cancellationToken) is not null) return (LedgerResult.Success, true);
            var subject = request.OrderId ?? request.DraftId ?? request.WarehouseId;
            (string, NpgsqlDbType, object?)[] values = [P("subject", subject), P("product", request.ProductId), P("staff", onlyStaffOf), P("percent", request.Finalize?.DiscountPercent)];
            // What it is about, its value, and whether it can be asked for now.
            var found = (await RowsAsync(Command(transaction, request.Kind switch
            {
                "journal_voucher" => """
                    SELECT coalesce(d.description, d.reference, d.entry_date::text), journal_draft_total(d.tenant_id, d.id), 'IQD', d.version::numeric, jsonb_build_object('date', d.entry_date, 'lines', d.lines)::text,
                      jsonb_array_length(d.lines) >= 2 FROM journal_drafts d WHERE d.tenant_id = @tenant AND d.id = @subject FOR UPDATE OF d
                    """,
                "stock_correction" => """
                    SELECT p.code || ' · ' || p.name || ' · ' || w.name, NULL::numeric, NULL, coalesce(s.quantity, 0), '{}', true FROM warehouses w JOIN products p ON p.tenant_id = w.tenant_id AND p.id = @product AND p.status = 'active'
                    LEFT JOIN warehouse_stock s ON s.tenant_id = w.tenant_id AND s.warehouse_id = w.id AND s.product_id = p.id
                    WHERE w.tenant_id = @tenant AND w.id = @subject AND w.status = 'active' AND w.kind = 'company' AND (@staff IS NULL OR EXISTS (SELECT 1 FROM warehouse_staff x WHERE x.tenant_id = w.tenant_id AND x.warehouse_id = w.id AND x.user_id = @staff))
                    """,
                _ => $"""
                    SELECT 'O-' || lpad(o.number::text, 6, '0') || ' · ' || c.name, CASE WHEN @percent IS NULL THEN o.total ELSE round(coalesce(o.gross_total, o.total) * (100 - @percent) / 100, CASE o.currency WHEN 'USD' THEN 2 ELSE 0 END) END, o.currency, NULL::numeric, '{"{}"}',
                      o.status {(request.Kind == "order_discount" ? "IN ('placed', 'preparing')" : "= 'ready'")}
                    FROM orders o JOIN customers c ON c.tenant_id = o.tenant_id AND c.id = o.customer_id WHERE o.tenant_id = @tenant AND o.id = @subject
                      AND (@staff IS NULL OR EXISTS (SELECT 1 FROM warehouse_staff x WHERE x.tenant_id = o.tenant_id AND x.warehouse_id = o.warehouse_id AND x.user_id = @staff)) FOR UPDATE OF o
                    """
            }, tenantId, values), r => (Title: r.GetString(0), Amount: Number(r, 1), Currency: Text(r, 2), Now: Number(r, 3), More: r.GetString(4), Fits: r.GetBoolean(5)), cancellationToken)).FirstOrDefault();
            if (found.Title is null) return (LedgerResult.NotFound, false);
            if (request.Version is { } version && version != found.Now) return (LedgerResult.VersionConflict, false);
            if (!found.Fits) return (request.DraftId is null ? LedgerResult.WrongState : LedgerResult.NotBalanced, false);
            if (request.WriteOff?.Quantity > found.Now) return (LedgerResult.StockGone, false);
            var payload = new WorkPayload(request.Finalize, request.Version, request.Count, request.WriteOff, request.WarehouseId is null ? null : found.Now);
            try
            {
                await ScalarAsync(Command(transaction, """
                    INSERT INTO work_requests (id, tenant_id, company_id, kind, order_id, draft_id, warehouse_id, product_id, title, amount, currency, payload, reason, requested_by)
                    VALUES (@id, @tenant, @company, @kind, @order, @draft, @warehouse, @product, left(@title, 300), @amount, @currency, @payload::jsonb || @more::jsonb, @reason, @actor)
                    """, tenantId, P("id", request.Id), P("company", company), P("kind", request.Kind), P("order", request.OrderId), P("draft", request.DraftId), P("warehouse", request.WarehouseId), P("product", request.ProductId), P("title", found.Title), P("amount", found.Amount),
                    P("currency", found.Amount is null ? null : found.Currency), P("payload", JsonSerializer.Serialize(payload, Json)), P("more", found.More), P("reason", request.Reason), P("actor", actorId.Value)), cancellationToken);
            }
            catch (PostgresException error) when (error is { SqlState: PostgresErrorCodes.UniqueViolation, ConstraintName: "work_requests_open_key" })
            {
                return (LedgerResult.WrongState, false);   // the same was asked for already and still waits
            }
            await AuditAsync(transaction, tenantId, actorId, "approvals.work_asked", request.Id.ToString(), cancellationToken);
            return (LedgerResult.Success, true);
        }, cancellationToken)).Result;

    public Task<StoredWork?> GetAsync(TenantId tenantId, Guid requestId, CancellationToken cancellationToken) =>
        ReadAsync(tenantId, async (transaction, _) => (await RowsAsync(Command(transaction, "SELECT kind, requested_by, order_id, draft_id, warehouse_id, product_id, payload::text, status FROM work_requests WHERE tenant_id = @tenant AND id = @id", tenantId, P("id", requestId)),
            r => new StoredWork(r.GetString(7), r.GetString(0), new UserId(r.GetGuid(1)), Id(r, 2), Id(r, 3), Id(r, 4), Id(r, 5), JsonSerializer.Deserialize<WorkPayload>(r.GetString(6), Json)!), cancellationToken)).SingleOrDefault(), cancellationToken);

    public async Task<LedgerResult> CloseAsync(TenantId tenantId, UserId actorId, Guid requestId, string status, string? note, CancellationToken cancellationToken) =>
        (await WriteAsync<bool>(tenantId, async (transaction, _) =>
        {
            if (await WorkRequests.CloseAsync(transaction, tenantId, requestId, status, note, actorId, cancellationToken)) return (LedgerResult.Success, true);
            return (await ScalarAsync(Command(transaction, "SELECT 1 FROM work_requests WHERE tenant_id = @tenant AND id = @id AND (@status <> 'cancelled' OR requested_by = @actor)", tenantId, P("id", requestId), P("status", status), P("actor", actorId.Value)), cancellationToken) is null ? LedgerResult.NotFound : LedgerResult.WrongState, false);
        }, cancellationToken)).Result;
}
