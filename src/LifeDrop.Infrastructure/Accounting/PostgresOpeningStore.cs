using System.Text.Json;
using LifeDrop.Application.Accounting;
using LifeDrop.Domain.Common;
using Npgsql;
using static LifeDrop.Infrastructure.Accounting.AccountingSql;

namespace LifeDrop.Infrastructure.Accounting;

// Starting the accounting and comparing the books with the lists of the program (migration 0115).
public sealed class PostgresOpeningStore(NpgsqlDataSource dataSource) : ErpStore(dataSource), IOpeningStore
{
    private static string Json(IReadOnlyList<MoneyBalanceRequest> money) => JsonSerializer.Serialize(money, JsonSerializerOptions.Web);

    public Task<OpeningReportDto> PreviewAsync(TenantId tenantId, IReadOnlyList<MoneyBalanceRequest> money, CancellationToken cancellationToken) =>
        ReadAsync(tenantId, async (transaction, company) =>
        {
            var problems = await RowsAsync(Command(transaction, "SELECT key, blocking, count, detail FROM opening_problems(@tenant, @company, @money::jsonb) UNION ALL SELECT 'before_planned', true, 1, planned_start::text FROM accounting_settings WHERE tenant_id = @tenant AND company_id = @company AND planned_start > baghdad_today() AND NOT posting_enabled ORDER BY blocking DESC", tenantId, P("company", company), P("money", Json(money))),
                r => new OpeningProblemDto(r.GetString(0), r.GetBoolean(1), r.GetInt64(2), Text(r, 3)), cancellationToken);
            var (today, rate) = (await RowsAsync(Command(transaction, "SELECT baghdad_today(), trim_scale(exchange_rate_on(@tenant, @company, baghdad_today()))", tenantId, P("company", company)), r => (r.GetFieldValue<DateOnly>(0), Number(r, 1)), cancellationToken))[0];
            var lines = await RowsAsync(Command(transaction, """
                SELECT l.account_id, a.code, a.name, a.system_key, l.currency, l.amount, CASE WHEN l.currency = 'IQD' THEN l.amount ELSE sign(l.amount) * round(abs(l.amount) * coalesce(@rate, 0), 3) END
                FROM opening_lines(@tenant, @company, @money::jsonb) l JOIN gl_accounts a ON a.tenant_id = @tenant AND a.id = l.account_id ORDER BY a.code COLLATE "C", l.currency
                """, tenantId, P("company", company), P("money", Json(money)), P("rate", rate)),
                r => new OpeningLineDto(r.GetGuid(0), r.GetString(1), Text(r, 2), Text(r, 3), r.GetString(4), r.GetDecimal(5), r.GetDecimal(6)), cancellationToken);
            return new OpeningReportDto(today, rate, lines, lines.Sum(l => l.Base), problems);
        }, cancellationToken);

    public async Task<LedgerResult> StartAsync(TenantId tenantId, UserId actorId, IReadOnlyList<MoneyBalanceRequest> money, CancellationToken cancellationToken) =>
        (await WriteAsync(tenantId, async (transaction, company) =>
        {
            // Step 5.170: not before the month that was chosen in the settings.
            if (await ScalarAsync(Command(transaction, "SELECT 1 FROM accounting_settings WHERE tenant_id = @tenant AND company_id = @company AND planned_start > baghdad_today()", tenantId, P("company", company)), cancellationToken) is not null) return (LedgerResult.WrongState, false);
            await ScalarAsync(Command(transaction, "SELECT start_accounting(@tenant, @company, @money::jsonb, @actor)", tenantId, P("company", company), P("money", Json(money)), P("actor", actorId.Value)), cancellationToken);
            await AuditAsync(transaction, tenantId, actorId, "accounting.started", company.ToString(), cancellationToken);
            return (LedgerResult.Success, true);
        }, cancellationToken)).Result;

    public async Task<LedgerResult> StopAsync(TenantId tenantId, UserId actorId, string reason, CancellationToken cancellationToken) =>
        (await WriteAsync(tenantId, async (transaction, company) =>
        {
            await ScalarAsync(Command(transaction, "SELECT stop_accounting(@tenant, @company, @reason, @actor)::text", tenantId, P("company", company), P("reason", reason), P("actor", actorId.Value)), cancellationToken);
            await AuditAsync(transaction, tenantId, actorId, "accounting.stopped", company.ToString(), cancellationToken);
            return (LedgerResult.Success, true);
        }, cancellationToken)).Result;

    public Task<IntegrityDto> IntegrityAsync(TenantId tenantId, CancellationToken cancellationToken) =>
        ReadAsync(tenantId, async (transaction, company) =>
        {
            var (started, since) = (await RowsAsync(Command(transaction, "SELECT posting_enabled, start_date FROM accounting_settings WHERE tenant_id = @tenant AND company_id = @company", tenantId, P("company", company)), r => (r.GetBoolean(0), Day(r, 1)), cancellationToken))[0];
            var rows = await RowsAsync(Command(transaction, """
                SELECT c.system_key, c.currency, c.program, c.books, c.program - c.books FROM books_compared(@tenant, @company) c JOIN gl_accounts a ON a.tenant_id = @tenant AND a.company_id = @company AND a.system_key = c.system_key
                WHERE c.program <> 0 OR c.books <> 0 OR c.currency = 'IQD' ORDER BY a.code COLLATE "C", c.currency
                """, tenantId, P("company", company)), r => new IntegrityRowDto(r.GetString(0), r.GetString(1), r.GetDecimal(2), r.GetDecimal(3), r.GetDecimal(4)), cancellationToken);
            var notes = await RowsAsync(Command(transaction, "SELECT key, currency, count, amount FROM books_notes(@tenant, @company)", tenantId, P("company", company)), r => new IntegrityNoteDto(r.GetString(0), Text(r, 1), r.GetInt64(2), Number(r, 3)), cancellationToken);
            var history = await RowsAsync(Command(transaction, """
                SELECT s.id, s.action, s.entry_id, e.number, s.reason, u.email, s.created_at FROM accounting_starts s LEFT JOIN journal_entries e ON e.tenant_id = s.tenant_id AND e.id = s.entry_id LEFT JOIN users u ON u.tenant_id = s.tenant_id AND u.id = s.actor_id
                WHERE s.tenant_id = @tenant AND s.company_id = @company ORDER BY s.id DESC LIMIT 50
                """, tenantId, P("company", company)), r => new AccountingStartDto(r.GetInt64(0), r.GetString(1), Id(r, 2), Text(r, 3), Text(r, 4), Text(r, 5), r.GetFieldValue<DateTimeOffset>(6)), cancellationToken);
            return new IntegrityDto(started, since, rows.All(r => Math.Abs(r.Difference) < Opening.Tolerance) && !notes.Any(n => n.Key is "stock_not_equal" or "unbalanced_entries"), rows, notes, history);
        }, cancellationToken);
}
