using LifeDrop.Application.Accounting;
using LifeDrop.Application.Payments;
using LifeDrop.Domain.Common;
using LifeDrop.Infrastructure.Payments;
using Npgsql;
using static LifeDrop.Infrastructure.Accounting.AccountingSql;

namespace LifeDrop.Infrastructure.Accounting;

// Cheques and their steps (migration 0123).
public sealed class PostgresChequeStore(NpgsqlDataSource dataSource) : ErpStore(dataSource), IChequeStore
{
    private const string Open = "q.status IN ('in_hand', 'deposited', 'issued', 'bounced')";
    private const string Overdue = "q.status IN ('in_hand', 'deposited', 'issued', 'bounced') AND q.due_date < baghdad_today()";
    private const string Select = $"""
        SELECT q.id, q.seq, q.number, q.direction, coalesce(q.customer_id, q.supplier_id), coalesce(c.name, s.name), c.code, q.bank, q.cheque_number, q.currency, q.amount, q.due_date, q.status, {Overdue}, q.note, a.name,
          coalesce('P-' || lpad(p.number::text, 6, '0'), sp.number), q.status <> 'cleared' AND q.supplier_payment_id IS NOT NULL, u.email, q.created_at,
          CASE WHEN q.status = 'cleared' OR q.supplier_payment_id IS NOT NULL THEN ARRAY[]::text[] ELSE ARRAY(SELECT x FROM unnest(@states) WITH ORDINALITY k(x, n) WHERE cheque_may_become(q.direction, q.status, x) ORDER BY n) END
        FROM cheques q LEFT JOIN customers c ON c.tenant_id = q.tenant_id AND c.id = q.customer_id LEFT JOIN suppliers s ON s.tenant_id = q.tenant_id AND s.id = q.supplier_id LEFT JOIN money_accounts a ON a.tenant_id = q.tenant_id AND a.id = q.account_id
        LEFT JOIN payments p ON p.tenant_id = q.tenant_id AND p.id = q.payment_id LEFT JOIN supplier_payments sp ON sp.tenant_id = q.tenant_id AND sp.id = q.supplier_payment_id LEFT JOIN users u ON u.tenant_id = q.tenant_id AND u.id = q.created_by
        WHERE q.tenant_id = @tenant AND q.company_id = @company
        """;
    private static readonly (string, NpgsqlTypes.NpgsqlDbType, object?) States = ("states", NpgsqlTypes.NpgsqlDbType.Array | NpgsqlTypes.NpgsqlDbType.Text, Cheques.States);
    private static ChequeDto Read(NpgsqlDataReader r) => new(r.GetGuid(0), r.GetInt64(1), r.GetString(2), r.GetString(3), r.GetGuid(4), r.GetString(5), Text(r, 6), r.GetString(7), r.GetString(8), r.GetString(9), r.GetDecimal(10), r.GetFieldValue<DateOnly>(11), r.GetString(12),
        r.GetBoolean(13), Text(r, 14), Text(r, 15), Text(r, 16), r.GetBoolean(17), Text(r, 18), r.GetFieldValue<DateTimeOffset>(19), r.GetFieldValue<string[]>(20));

    public Task<IReadOnlyList<ChequeDto>> ListAsync(TenantId tenantId, string? direction, string? status, string? search, long? before, int limit, CancellationToken cancellationToken) =>
        ReadAsync<IReadOnlyList<ChequeDto>>(tenantId, async (transaction, company) => await RowsAsync(Command(transaction, $"""
            {Select} AND (@direction IS NULL OR q.direction = @direction) AND (@status IS NULL OR q.status = @status OR (@status = 'open' AND {Open}) OR (@status = 'overdue' AND {Overdue}))
              AND (@search IS NULL OR strpos(lower(concat_ws(' ', q.number, q.cheque_number, q.bank, c.name, c.code, s.name)), lower(@search)) > 0) AND (@before IS NULL OR q.seq < @before) ORDER BY q.seq DESC LIMIT @limit
            """, tenantId, P("company", company), P("direction", direction), P("status", status), P("search", search), P("before", before), P("limit", (long)limit), States), Read, cancellationToken), cancellationToken);

    public Task<ChequeDetailDto?> GetAsync(TenantId tenantId, Guid chequeId, CancellationToken cancellationToken) =>
        ReadAsync(tenantId, async (transaction, company) =>
        {
            var cheque = (await RowsAsync(Command(transaction, $"{Select} AND q.id = @id", tenantId, P("company", company), P("id", chequeId), States), Read, cancellationToken)).SingleOrDefault();
            return cheque is null ? null : new ChequeDetailDto(cheque, await RowsAsync(Command(transaction, "SELECT e.action, e.note, u.email, e.created_at FROM cheque_events e LEFT JOIN users u ON u.tenant_id = e.tenant_id AND u.id = e.actor_id WHERE e.tenant_id = @tenant AND e.cheque_id = @id ORDER BY e.seq",
                tenantId, P("id", chequeId)), r => new ChequeEventDto(r.GetString(0), Text(r, 1), Text(r, 2), r.GetFieldValue<DateTimeOffset>(3)), cancellationToken));
        }, cancellationToken);

    public Task<IReadOnlyList<ChequeSumDto>> SumsAsync(TenantId tenantId, CancellationToken cancellationToken) =>
        ReadAsync<IReadOnlyList<ChequeSumDto>>(tenantId, async (transaction, company) => await RowsAsync(Command(transaction, $"""
            SELECT direction, currency, count(*)::int, sum(amount), (count(*) FILTER (WHERE {Overdue}))::int, coalesce(sum(amount) FILTER (WHERE {Overdue}), 0), (count(*) FILTER (WHERE status = 'bounced'))::int, coalesce(sum(amount) FILTER (WHERE status = 'bounced'), 0)
            FROM cheques q WHERE tenant_id = @tenant AND company_id = @company AND {Open} GROUP BY 1, 2 ORDER BY 1 DESC, 2
            """, tenantId, P("company", company)), r => new ChequeSumDto(r.GetString(0), r.GetString(1), r.GetInt32(2), r.GetDecimal(3), r.GetInt32(4), r.GetDecimal(5), r.GetInt32(6), r.GetDecimal(7)), cancellationToken), cancellationToken);

    public async Task<LedgerResult> AddAsync(TenantId tenantId, UserId actorId, NewChequeRequest cheque, CancellationToken cancellationToken)
    {
        try
        {
            return await DoAsync(tenantId, actorId, "cheques.added", cheque.Id, "SELECT add_cheque(@tenant, @company, @id, @direction, @party, @bank, @paper, @currency, @amount, @due, @note, @actor)", cancellationToken, P("id", cheque.Id), P("direction", cheque.Direction), P("party", cheque.PartyId),
                P("bank", cheque.Bank), P("paper", cheque.ChequeNumber), P("currency", cheque.Currency), P("amount", cheque.Amount), P("due", cheque.DueDate), P("note", cheque.Note));
        }
        catch (PostgresException error) when (error is { SqlState: PostgresErrorCodes.UniqueViolation, ConstraintName: "cheques_paper_key" })
        {
            return LedgerResult.DuplicateCode;
        }
    }

    public async Task<LedgerResult> MoveAsync(TenantId tenantId, UserId actorId, Guid chequeId, ChequeStepRequest step, CancellationToken cancellationToken) =>
        (await WriteAsync<bool>(tenantId, async (transaction, company) =>
        {
            var cheque = (await RowsAsync(Command(transaction, "SELECT customer_id, currency, amount, status, number, cheque_number, EXISTS (SELECT 1 FROM cheque_events e WHERE e.tenant_id = @tenant AND e.id = @event AND e.cheque_id = q.id) FROM cheques q WHERE tenant_id = @tenant AND company_id = @company AND id = @id FOR UPDATE",
                tenantId, P("company", company), P("id", chequeId), P("event", step.Id)), r => (Customer: Id(r, 0), Currency: r.GetString(1), Amount: r.GetDecimal(2), Status: r.GetString(3), Paper: $"{r.GetString(4)} · {r.GetString(5)}", Done: r.GetBoolean(6)), cancellationToken)).Select(x => ((Guid? Customer, string Currency, decimal Amount, string Status, string Paper, bool Done)?)x).SingleOrDefault();
            if (cheque is not { } now) return (LedgerResult.NotFound, false);
            if (now.Done) return (LedgerResult.Success, true);
            Guid? payment = null;
            if (step.Status == "cleared" && now is { Customer: { } customer, Status: not "cleared" })
            {
                payment = (await PostgresPaymentStore.InsertAsync(transaction.Connection!, transaction, tenantId, actorId, new NewPayment(customer, null, "other", now.Currency, now.Amount, now.Paper[..Math.Min(now.Paper.Length, 100)], step.Note, step.Id), "confirmed", null, cancellationToken)).Id;
                await ScalarAsync(Command(transaction, "UPDATE payments SET money_account_id = @account WHERE tenant_id = @tenant AND id = @id", tenantId, P("account", step.AccountId), P("id", payment)), cancellationToken);
            }
            await ScalarAsync(Command(transaction, "SELECT move_cheque(@tenant, @company, @event, @id, @status, @account, @note, @payment, @actor)", tenantId, P("company", company), P("event", step.Id), P("id", chequeId), P("status", step.Status), P("account", step.AccountId), P("note", step.Note), P("payment", payment), P("actor", actorId.Value)), cancellationToken);
            await AuditAsync(transaction, tenantId, actorId, $"cheques.{step.Status}", chequeId.ToString(), cancellationToken);
            return (LedgerResult.Success, true);
        }, cancellationToken)).Result;
}
