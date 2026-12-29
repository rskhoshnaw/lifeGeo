using LifeDrop.Application.Accounting;
using LifeDrop.Domain.Common;
using Npgsql;
using static LifeDrop.Infrastructure.Accounting.AccountingSql;

namespace LifeDrop.Infrastructure.Accounting;

// The statements (functions of migration 0119).
public sealed class PostgresStatementStore(NpgsqlDataSource dataSource) : ErpStore(dataSource), IStatementStore
{
    public Task<(IReadOnlyList<ProfitRowDto> Rows, long WithoutCost)> ProfitAsync(TenantId tenantId, DateOnly from, DateOnly to, DateOnly beforeFrom, DateOnly beforeTo, CancellationToken cancellationToken) =>
        ReadAsync(tenantId, async (transaction, company) =>
        {
            IReadOnlyList<ProfitRowDto> rows = await RowsAsync(Command(transaction, """
                SELECT a.id, a.code, a.name, a.system_key, x.section, x.amount, x.before
                FROM (SELECT account_id, section, sum(amount) FILTER (WHERE now) AS amount, sum(amount) FILTER (WHERE NOT now) AS before
                      FROM (SELECT true AS now, p.* FROM profit_lines(@tenant, @company, @from, @to) p UNION ALL SELECT false, p.* FROM profit_lines(@tenant, @company, @bfrom, @bto) p) y GROUP BY 1, 2) x
                JOIN gl_accounts a ON a.tenant_id = @tenant AND a.id = x.account_id ORDER BY a.code COLLATE "C"
                """, tenantId, P("company", company), P("from", from), P("to", to), P("bfrom", beforeFrom), P("bto", beforeTo)),
                r => new ProfitRowDto(r.GetGuid(0), r.GetString(1), Text(r, 2), Text(r, 3), r.GetString(4), Number(r, 5) ?? 0, Number(r, 6) ?? 0), cancellationToken);
            return (rows, (long)(await ScalarAsync(Command(transaction, "SELECT sold_without_cost(@tenant, @company, @from, @to)", tenantId, P("company", company), P("from", from), P("to", to)), cancellationToken))!);
        }, cancellationToken);

    // Of the income and expense accounts only one sum per kind is needed, but they are read alike.
    public Task<IReadOnlyList<BalanceRowDto>> BalancesAsync(TenantId tenantId, DateOnly day, CancellationToken cancellationToken) =>
        ReadAsync<IReadOnlyList<BalanceRowDto>>(tenantId, async (transaction, company) => await RowsAsync(Command(transaction, """
            SELECT a.id, a.code, a.name, a.system_key, a.type, CASE WHEN a.type = 'asset' THEN s.balance ELSE -s.balance END
            FROM (SELECT l.account_id, sum(l.debit - l.credit) AS balance FROM journal_lines l JOIN journal_entries e ON e.tenant_id = l.tenant_id AND e.id = l.entry_id
                  WHERE l.tenant_id = @tenant AND l.company_id = @company AND e.entry_date <= @day GROUP BY 1) s
            JOIN gl_accounts a ON a.tenant_id = @tenant AND a.id = s.account_id WHERE s.balance <> 0 ORDER BY a.code COLLATE "C"
            """, tenantId, P("company", company), P("day", day)), r => new BalanceRowDto(r.GetGuid(0), r.GetString(1), Text(r, 2), Text(r, 3), r.GetString(4), r.GetDecimal(5)), cancellationToken), cancellationToken);

    public Task<CashFlowDto> CashFlowAsync(TenantId tenantId, DateOnly from, DateOnly to, DateOnly beforeFrom, DateOnly beforeTo, CancellationToken cancellationToken) =>
        ReadAsync(tenantId, async (transaction, company) =>
        {
            var rows = await RowsAsync(Command(transaction, """
                SELECT part, coalesce(sum(amount) FILTER (WHERE now), 0), coalesce(sum(amount) FILTER (WHERE NOT now), 0)
                FROM (SELECT true AS now, p.* FROM cash_flow_parts(@tenant, @company, @from, @to) p UNION ALL SELECT false, p.* FROM cash_flow_parts(@tenant, @company, @bfrom, @bto) p) x GROUP BY 1 ORDER BY 1
                """, tenantId, P("company", company), P("from", from), P("to", to), P("bfrom", beforeFrom), P("bto", beforeTo)), r => new CashFlowRowDto(r.GetString(0), r.GetDecimal(1), r.GetDecimal(2)), cancellationToken);
            async Task<decimal> HeldAsync(DateOnly day) => (decimal)(await ScalarAsync(Command(transaction, "SELECT cash_held(@tenant, @company, @day)", tenantId, P("company", company), P("day", day)), cancellationToken))!;
            return new CashFlowDto(from, to, beforeFrom, beforeTo, await HeldAsync(from.AddDays(-1)), await HeldAsync(to), await HeldAsync(beforeFrom.AddDays(-1)), await HeldAsync(beforeTo), rows);
        }, cancellationToken);

    public Task<ClosingPreviewDto?> ClosingAsync(TenantId tenantId, Guid periodId, CancellationToken cancellationToken) =>
        ReadAsync<ClosingPreviewDto?>(tenantId, async (transaction, company) =>
        {
            var month = (await RowsAsync(Command(transaction, """
                SELECT p.ends_on, p.month, exchange_rate_on(@tenant, @company, p.ends_on), EXISTS (SELECT 1 FROM accounting_settings s WHERE s.tenant_id = @tenant AND s.company_id = @company AND s.posting_enabled AND s.start_date <= p.ends_on)
                FROM fiscal_periods p WHERE p.tenant_id = @tenant AND p.company_id = @company AND p.id = @id
                """, tenantId, P("company", company), P("id", periodId)), r => (End: r.GetFieldValue<DateOnly>(0), Month: r.GetInt32(1), Rate: Number(r, 2), Writes: r.GetBoolean(3)), cancellationToken)).Select(x => ((DateOnly End, int Month, decimal? Rate, bool Writes)?)x).SingleOrDefault();
            if (month is not { } m) return null;
            if (!m.Writes) return new ClosingPreviewDto(false, m.End, m.Rate, [], null);
            var rows = await RowsAsync(Command(transaction, """
                SELECT a.id, a.code, a.name, a.system_key, r.currency, r.amount, r.base, r.base + r.difference, r.difference FROM revaluation_lines(@tenant, @company, @day) r JOIN gl_accounts a ON a.tenant_id = @tenant AND a.id = r.account_id
                WHERE r.difference IS DISTINCT FROM 0 ORDER BY a.code COLLATE "C"
                """, tenantId, P("company", company), P("day", m.End)), r => new RevaluationRowDto(r.GetGuid(0), r.GetString(1), Text(r, 2), Text(r, 3), r.GetString(4), r.GetDecimal(5), r.GetDecimal(6), Number(r, 7), Number(r, 8)), cancellationToken);
            // The exchange difference of this closing is part of the profit it moves.
            decimal? profit = m.Month < 12 ? null : rows.Sum(r => r.Difference ?? 0)
                - (decimal)(await ScalarAsync(Command(transaction, "SELECT coalesce(sum(base), 0) FROM result_lines(@tenant, @company, @day)", tenantId, P("company", company), P("day", m.End)), cancellationToken))!;
            return new ClosingPreviewDto(true, m.End, m.Rate, rows, profit);
        }, cancellationToken);
}
