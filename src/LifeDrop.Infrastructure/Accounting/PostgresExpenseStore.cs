using System.Text.Json;
using LifeDrop.Application.Accounting;
using LifeDrop.Domain.Common;
using Npgsql;
using static LifeDrop.Infrastructure.Accounting.AccountingSql;

namespace LifeDrop.Infrastructure.Accounting;

// Expenses and statements of the bank (migration 0116).
public sealed class PostgresExpenseStore(NpgsqlDataSource dataSource) : ErpStore(dataSource), IExpenseStore
{
    public Task<IReadOnlyList<ExpenseDto>> ListAsync(TenantId tenantId, ExpenseFilter filter, CancellationToken cancellationToken) =>
        ReadAsync<IReadOnlyList<ExpenseDto>>(tenantId, async (transaction, company) => await RowsAsync(Command(transaction, """
            SELECT x.id, x.seq, x.number, x.expense_date, x.account_id, a.code, a.name, a.system_key, m.name, x.currency, x.amount, x.receipt_number, x.note, x.entry_id, e.number, u.email, x.reverses_id, b.id
            FROM expenses x JOIN gl_accounts a ON a.tenant_id = x.tenant_id AND a.id = x.account_id JOIN money_accounts m ON m.tenant_id = x.tenant_id AND m.id = x.money_account_id
            JOIN journal_entries e ON e.tenant_id = x.tenant_id AND e.id = x.entry_id LEFT JOIN users u ON u.tenant_id = x.tenant_id AND u.id = x.created_by LEFT JOIN expenses b ON b.tenant_id = x.tenant_id AND b.reverses_id = x.id
            WHERE x.tenant_id = @tenant AND x.company_id = @company AND (@from IS NULL OR x.expense_date >= @from) AND (@to IS NULL OR x.expense_date <= @to) AND (@account IS NULL OR x.account_id = @account) AND (@before IS NULL OR x.seq < @before)
            ORDER BY x.seq DESC LIMIT @limit
            """, tenantId, P("company", company), P("from", filter.From), P("to", filter.To), P("account", filter.AccountId), P("before", filter.Before), P("limit", (long)filter.Limit)),
            r => new ExpenseDto(r.GetGuid(0), r.GetInt64(1), r.GetString(2), r.GetFieldValue<DateOnly>(3), r.GetGuid(4), r.GetString(5), Text(r, 6), Text(r, 7), r.GetString(8), r.GetString(9), r.GetDecimal(10), Text(r, 11), Text(r, 12), r.GetGuid(13), r.GetString(14),
                Text(r, 15), Id(r, 16), Id(r, 17)), cancellationToken), cancellationToken);

    public Task<LedgerResult> PostAsync(TenantId tenantId, UserId actorId, ExpenseRequest expense, CancellationToken cancellationToken) =>
        DoAsync(tenantId, actorId, "accounting.expense_posted", expense.Id, "SELECT post_expense(@tenant, @company, @id, @day, @account, @money, @amount, @receipt, @note, @actor)", cancellationToken,
            P("id", expense.Id), P("day", expense.Date), P("account", expense.AccountId), P("money", expense.MoneyAccountId), P("amount", expense.Amount), P("receipt", expense.ReceiptNumber), P("note", expense.Note));

    public Task<LedgerResult> ReverseAsync(TenantId tenantId, UserId actorId, Guid expenseId, ReverseTransferRequest request, CancellationToken cancellationToken) =>
        DoAsync(tenantId, actorId, "accounting.expense_reversed", expenseId, "SELECT reverse_expense(@tenant, @id, @expense, @day, @reason, @actor)", cancellationToken,
            P("id", request.Id), P("expense", expenseId), P("day", request.Date), P("reason", request.Reason));

    // What wrote a line is told like in the list of vouchers.
    private const string LineSelect = """
        SELECT l.entry_id, l.line_no, e.number, e.entry_date, e.description, e.reference, entry_event(e.tenant_id, e.id), CASE WHEN l.debit > 0 THEN l.amount ELSE -l.amount END
        FROM journal_lines l JOIN journal_entries e ON e.tenant_id = l.tenant_id AND e.id = l.entry_id
        """;
    private static StatementLineDto ReadLine(NpgsqlDataReader r) => new(r.GetGuid(0), r.GetInt32(1), r.GetString(2), r.GetFieldValue<DateOnly>(3), Text(r, 4), Text(r, 5), Text(r, 6), r.GetDecimal(7));

    public Task<OpenStatementDto?> OpenLinesAsync(TenantId tenantId, Guid accountId, DateOnly day, CancellationToken cancellationToken) =>
        ReadAsync<OpenStatementDto?>(tenantId, async (transaction, company) =>
        {
            var heads = await RowsAsync(Command(transaction, """
                SELECT reconciled_balance(@tenant, m.id), (SELECT max(statement_date) FROM bank_reconciliations r WHERE r.tenant_id = @tenant AND r.money_account_id = m.id AND r.cancelled_at IS NULL),
                  (SELECT coalesce(sum(CASE WHEN l.debit > 0 THEN l.amount ELSE -l.amount END), 0) FROM journal_lines l JOIN journal_entries e ON e.tenant_id = l.tenant_id AND e.id = l.entry_id WHERE l.tenant_id = @tenant AND l.account_id = m.gl_account_id AND e.entry_date <= @day)
                FROM money_accounts m WHERE m.tenant_id = @tenant AND m.company_id = @company AND m.id = @account
                """, tenantId, P("company", company), P("account", accountId), P("day", day)), r => (r.GetDecimal(0), Day(r, 1), r.GetDecimal(2)), cancellationToken);
            if (heads.Count == 0) return null;
            var lines = await RowsAsync(Command(transaction, $"{LineSelect} JOIN open_statement_lines(@tenant, @account, @day) o ON o.entry_id = l.entry_id AND o.line_no = l.line_no WHERE l.tenant_id = @tenant ORDER BY e.entry_date, e.seq, l.line_no LIMIT {Expenses.MaxLines}",
                tenantId, P("account", accountId), P("day", day)), ReadLine, cancellationToken);
            return new OpenStatementDto(heads[0].Item1, heads[0].Item2, heads[0].Item3, lines);
        }, cancellationToken);

    public Task<IReadOnlyList<ReconciliationDto>> ListReconciliationsAsync(TenantId tenantId, CancellationToken cancellationToken) =>
        ReadAsync<IReadOnlyList<ReconciliationDto>>(tenantId, async (transaction, company) => await RowsAsync(Command(transaction, """
            SELECT r.id, r.money_account_id, m.name, m.currency, r.statement_date, r.statement_balance, (SELECT count(*)::int FROM bank_reconciliation_lines l WHERE l.tenant_id = r.tenant_id AND l.reconciliation_id = r.id), r.note, u.email, r.created_at, c.email, r.cancel_reason,
              r.cancelled_at IS NULL AND NOT EXISTS (SELECT 1 FROM bank_reconciliations n WHERE n.tenant_id = r.tenant_id AND n.money_account_id = r.money_account_id AND n.seq > r.seq AND n.cancelled_at IS NULL)
            FROM bank_reconciliations r JOIN money_accounts m ON m.tenant_id = r.tenant_id AND m.id = r.money_account_id LEFT JOIN users u ON u.tenant_id = r.tenant_id AND u.id = r.created_by LEFT JOIN users c ON c.tenant_id = r.tenant_id AND c.id = r.cancelled_by
            WHERE r.tenant_id = @tenant AND r.company_id = @company ORDER BY r.seq DESC LIMIT 200
            """, tenantId, P("company", company)),
            r => new ReconciliationDto(r.GetGuid(0), r.GetGuid(1), r.GetString(2), r.GetString(3), r.GetFieldValue<DateOnly>(4), r.GetDecimal(5), r.GetInt32(6), Text(r, 7), Text(r, 8), r.GetFieldValue<DateTimeOffset>(9), Text(r, 10), Text(r, 11), r.GetBoolean(12)), cancellationToken), cancellationToken);

    public Task<IReadOnlyList<StatementLineDto>> ReconciledLinesAsync(TenantId tenantId, Guid reconciliationId, CancellationToken cancellationToken) =>
        ReadAsync<IReadOnlyList<StatementLineDto>>(tenantId, async (transaction, _) => await RowsAsync(Command(transaction,
            $"{LineSelect} JOIN bank_reconciliation_lines x ON x.tenant_id = l.tenant_id AND x.entry_id = l.entry_id AND x.line_no = l.line_no WHERE l.tenant_id = @tenant AND x.reconciliation_id = @id ORDER BY e.entry_date, e.seq, l.line_no",
            tenantId, P("id", reconciliationId)), ReadLine, cancellationToken), cancellationToken);

    public Task<LedgerResult> ReconcileAsync(TenantId tenantId, UserId actorId, ReconciliationRequest request, CancellationToken cancellationToken) =>
        DoAsync(tenantId, actorId, "accounting.reconciled", request.Id, "SELECT post_reconciliation(@tenant, @company, @id, @money, @day, @balance, @note, @lines::jsonb, @actor)", cancellationToken,
            P("id", request.Id), P("money", request.AccountId), P("day", request.Date), P("balance", request.Balance), P("note", request.Note), P("lines", JsonSerializer.Serialize(request.Lines, JsonSerializerOptions.Web)));

    public Task<LedgerResult> CancelAsync(TenantId tenantId, UserId actorId, Guid reconciliationId, string reason, CancellationToken cancellationToken) =>
        DoAsync(tenantId, actorId, "accounting.reconciliation_cancelled", reconciliationId, "SELECT cancel_reconciliation(@tenant, @id, @reason, @actor)", cancellationToken, P("id", reconciliationId), P("reason", reason));
}
