using LifeDrop.Application.Accounting;
using LifeDrop.Infrastructure.Accounting;
using LifeDrop.Infrastructure.Roles;
using Xunit;

namespace LifeDrop.Database.Tests;

// Plan step 5.165: profit and loss, balance sheet, cash flow, the dollars at the rate of the month end, and the profit of the year in the retained earnings.
public class StatementTests
{
    private static readonly CancellationToken None = CancellationToken.None;
    private static DateOnly Today => ErpShop.Today;

    private static Statements Service(ErpShop shop) => new(new PostgresStatementStore(shop.App), new PostgresPermissionStore(shop.App));
    private static LedgerReports Reports(ErpShop shop) => new(new PostgresLedgerReportStore(shop.App), new PostgresPermissionStore(shop.App), TimeProvider.System);
    private static string Text(ProfitTotalsDto t) => string.Join(' ', new[] { t.NetSales, t.CostOfSales, t.GrossProfit, t.Expenses, t.Other, t.NetProfit }.Select(x => x.ToString("0.###", System.Globalization.CultureInfo.InvariantCulture)));

    [Theory]
    [InlineData("2026-12-01", "2026-12-28", "2026-11-01", "2026-11-28")]
    [InlineData("2026-02-01", "2026-02-28", "2026-01-01", "2026-01-31")]
    [InlineData("2026-01-01", "2026-12-28", "2025-01-01", "2025-12-28")]
    [InlineData("2026-12-10", "2026-12-12", "2026-12-07", "2026-12-09")]
    public void TheTimeBefore_IsOfTheSameLength(string from, string to, string beforeFrom, string beforeTo) =>
        Assert.Equal((DateOnly.Parse(beforeFrom), DateOnly.Parse(beforeTo)), Statements.Before(DateOnly.Parse(from), DateOnly.Parse(to)));

    [Fact]
    public async Task Statements_ShowTheWorkOfTheProgram()
    {
        await using var shop = await ErpShop.OpenAsync();
        var (a, goods) = (shop.A, shop.Goods);
        var statements = Service(shop);
        await shop.BuyAsync("IQD", (goods.A, 100, 0, 100));                      // stock 10,000
        await shop.DeliverAsync(await shop.SellAsync(goods.A, 10, 150), 10);     // sales 1,500, cost 1,000
        await shop.SellAsync(goods.A, 2, 150);                                   // on the way: no profit yet
        await shop.PayAsync(600);                                                // with the sales person
        var from = new DateOnly(Today.Year, Today.Month, 1);
        await shop.SqlAsync($"SELECT post_journal('{a.Id.Value}', c.id, 'manual', '{Today:yyyy-MM-dd}', NULL, NULL, '{a.Finance.Value}', NULL, jsonb_build_array(jsonb_build_object('accountId', gl_system_account(c.tenant_id, c.id, 'rent'), 'currency', 'IQD', 'debit', 200), jsonb_build_object('accountId', (SELECT gl_account_id FROM money_accounts WHERE name = 'Box'), 'currency', 'IQD', 'credit', 200))) FROM companies c WHERE c.tenant_id = '{a.Id.Value}'");
        var profit = (await statements.ProfitAsync(a.Id, a.Manager, from, Today, None)).Statement!;
        Assert.Equal("1500 -1000 500 -200 0 300", Text(profit.Totals));
        Assert.Equal("0 0 0 0 0 0", Text(profit.BeforeTotals));
        Assert.Equal(["sales income 1500", "cost_of_goods cost -1000", "rent expense -200"], profit.Rows.Select(r => $"{r.SystemKey} {r.Section} {r.Amount:0}"));
        Assert.Equal(0, profit.ProductsWithoutCost);

        var sheet = (await statements.BalanceSheetAsync(a.Id, a.Finance, Today, None)).Statement!;
        Assert.Equal(300m, sheet.Profit);
        Assert.Equal(sheet.Assets, sheet.Liabilities + sheet.Equity + sheet.Profit);
        Assert.Equal(1200m, sheet.Rows.Single(r => r.SystemKey == "receivable").Balance);          // 1,500 + 300 - 600
        Assert.Equal(300m, sheet.Rows.Single(r => r.SystemKey == "undelivered_sales").Balance);
        Assert.DoesNotContain(sheet.Rows, r => r.Type is "income" or "expense");

        var flow = (await statements.CashFlowAsync(a.Id, a.Finance, Today, Today, None)).Statement!;
        Assert.Equal((0m, 400m), (flow.Opening, flow.Closing));
        Assert.Equal(["customers 600", "expenses -200"], flow.Rows.Select(r => $"{r.Part} {r.Amount:0}"));

        // Goods without a purchase price are counted, so the reader knows that the profit is too high.
        Assert.Equal(LifeDrop.Application.Orders.OrderResult.Success, await shop.Orders.SetStockAsync(a.Id, a.Manager, goods.Main, goods.C, 10, null, None));
        await shop.SellAsync(goods.C, 1, 50);
        Assert.Equal(1, (await statements.ProfitAsync(a.Id, a.Finance, from, Today, None)).Statement!.ProductsWithoutCost);

        // Only those who may read the books; nothing of another company; a time that makes no sense.
        Assert.Equal(LedgerResult.Forbidden, (await statements.ProfitAsync(a.Id, a.Sales, from, Today, None)).Result);
        Assert.Equal(LedgerResult.Forbidden, (await statements.BalanceSheetAsync(a.Id, goods.Worker, Today, None)).Result);
        Assert.Equal(LedgerResult.Forbidden, (await statements.CashFlowAsync(a.Id, a.Sales, from, Today, None)).Result);
        Assert.Equal(LedgerResult.InvalidData, (await statements.ProfitAsync(a.Id, a.Finance, Today, Today.AddDays(-1), None)).Result);
        Assert.Empty((await statements.ProfitAsync(shop.B.Id, shop.B.Finance, from, Today, None)).Statement!.Rows);
        Assert.Empty((await statements.BalanceSheetAsync(shop.B.Id, shop.B.Finance, Today, None)).Statement!.Rows);
    }

    [Fact]
    public async Task ClosingTheYear_ValuesTheDollarsAndMovesTheProfitOnce()
    {
        await using var shop = await ErpShop.OpenAsync(started: false);
        var a = shop.A;
        var (statements, reports) = (Service(shop), Reports(shop));
        var year = Today.Year - 1;
        async Task PostAsync(string date, string debit, string credit, string currency, decimal amount) => await shop.SqlAsync($"""
            SELECT post_journal('{a.Id.Value}', c.id, 'manual', '{year}-{date}', NULL, NULL, '{a.Finance.Value}', NULL, jsonb_build_array(jsonb_build_object('accountId', gl_system_account(c.tenant_id, c.id, '{debit}'), 'currency', '{currency}', 'debit', {amount}),
              jsonb_build_object('accountId', gl_system_account(c.tenant_id, c.id, '{credit}'), 'currency', '{currency}', 'credit', {amount}))) FROM companies c WHERE c.tenant_id = '{a.Id.Value}'
            """);
        async Task<Guid> MonthAsync(int month) => (Guid)(await shop.SqlAsync($"SELECT id FROM fiscal_periods WHERE tenant_id = '{a.Id.Value}' AND year = {year} AND month = {month}"))!;
        async Task<string> BaseAsync(string key) => ((decimal)(await shop.SqlAsync($"SELECT coalesce(sum(l.debit - l.credit), 0) FROM journal_lines l JOIN gl_accounts g ON g.id = l.account_id WHERE g.system_key = '{key}'"))!).ToString("0");
        async Task<long> CountAsync(string kind) => (long)(await shop.SqlAsync($"SELECT count(*) FROM journal_entries WHERE kind = '{kind}'"))!;
        Task<PeriodResult> SetAsync(Guid month, bool close) => reports.SetPeriodAsync(a.Id, a.Finance, month, close, new PeriodReasonRequest("Counted"), None);

        await shop.SqlAsync($"SELECT ensure_fiscal_year('{a.Id.Value}', id, '{year}-01-01') FROM companies WHERE tenant_id = '{a.Id.Value}'");
        await shop.SqlAsync($"DELETE FROM exchange_rates WHERE false; INSERT INTO exchange_rates (tenant_id, company_id, rate_date, rate, created_by) SELECT tenant_id, id, d::date, r, '{a.Finance.Value}' FROM companies, (VALUES ('{year}-11-01', 1300), ('{year}-11-30', 1400), ('{year}-12-20', 1350)) v(d, r) WHERE tenant_id = '{a.Id.Value}'");
        await PostAsync("11-10", "receivable", "sales", "USD", 100);           // 130,000
        await PostAsync("11-11", "cost_of_goods", "payable", "USD", 40);       // 52,000
        await PostAsync("11-12", "rent", "capital", "IQD", 10_000);

        // Accounting not started: a month is closed as before and nothing is written.
        for (var m = 1; m <= 10; m++) Assert.Equal(PeriodResult.Success, await SetAsync(await MonthAsync(m), true));
        var (november, december) = (await MonthAsync(11), await MonthAsync(12));
        Assert.False((await statements.ClosingAsync(a.Id, a.Finance, november, None)).Preview!.Writes);
        Assert.Equal(PeriodResult.Success, await SetAsync(november, true));
        Assert.Equal(0, await CountAsync("revaluation"));
        Assert.Equal(PeriodResult.Success, await SetAsync(november, false));

        // Started: 100 dollars of a customer and 40 to a supplier at 1,400.
        await shop.SqlAsync($"UPDATE accounting_settings SET posting_enabled = true, start_date = '{year}-11-01' WHERE tenant_id = '{a.Id.Value}'");
        var preview = (await statements.ClosingAsync(a.Id, a.Manager, november, None)).Preview!;
        Assert.Equal((true, 1400m, null), (preview.Writes, preview.Rate, preview.YearProfit));
        Assert.Equal(["receivable 100 130000 10000", "payable -40 -52000 -4000"], preview.Rows.Select(r => $"{r.SystemKey} {r.Balance:0} {r.Base:0} {r.Difference:0}"));
        Assert.Equal(PeriodResult.Success, await SetAsync(november, true));
        Assert.Equal(("140000", "-56000", "-6000"), (await BaseAsync("receivable"), await BaseAsync("payable"), await BaseAsync("exchange_difference")));
        Assert.Equal((100m, -40m), (await shop.GlAsync("receivable", "USD"), await shop.GlAsync("payable", "USD")));   // the dollars themselves never change

        // Again after a reopening: nothing new to write, so no second entry; a correction in the month writes only its own part.
        Assert.Equal((PeriodResult.Success, PeriodResult.Success, 1L), (await SetAsync(november, false), await SetAsync(november, true), await CountAsync("revaluation")));
        Assert.Equal(PeriodResult.Success, await SetAsync(november, false));
        await PostAsync("11-15", "receivable", "sales", "USD", 10);            // at 1,300
        Assert.Equal((PeriodResult.Success, 2L, "154000"), (await SetAsync(november, true), await CountAsync("revaluation"), await BaseAsync("receivable")));

        // The customer pays all: no dollars are left on the account, and no dinars either.
        await PostAsync("12-21", "capital", "receivable", "USD", 110);         // at 1,350
        preview = (await statements.ClosingAsync(a.Id, a.Finance, december, None)).Preview!;
        Assert.Equal(["receivable 0 5500 -5500", "payable -40 -56000 2000"], preview.Rows.Select(r => $"{r.SystemKey} {r.Balance:0} {r.Base:0} {r.Difference:0}"));
        // 143,000 sales - 52,000 cost - 10,000 rent + 7,000 of November - 3,500 of December
        Assert.Equal(84_500m, preview.YearProfit);
        var before = (await statements.ProfitAsync(a.Id, a.Finance, new DateOnly(year, 1, 1), new DateOnly(year, 12, 31), None)).Statement!;
        Assert.Equal("143000 -52000 91000 -10000 7000 88000", Text(before.Totals));
        Assert.Equal((PeriodResult.Success, PeriodResult.Success), (await SetAsync(december, true), await SetAsync(december, true)));
        Assert.Equal((1L, "-84500", "0", "0", "0"), (await CountAsync("closing"), await BaseAsync("retained_earnings"), await BaseAsync("sales"), await BaseAsync("receivable"), await BaseAsync("exchange_difference")));

        // The statement of the closed year still shows its profit; the balance sheet has it in the retained earnings.
        var after = (await statements.ProfitAsync(a.Id, a.Finance, new DateOnly(year, 1, 1), new DateOnly(year, 12, 31), None)).Statement!;
        Assert.Equal("143000 -52000 91000 -10000 3500 84500", Text(after.Totals));
        var sheet = (await statements.BalanceSheetAsync(a.Id, a.Finance, new DateOnly(year, 12, 31), None)).Statement!;
        Assert.Equal((0m, sheet.Liabilities + sheet.Equity), (sheet.Profit, sheet.Assets));

        // The entries of a closing cannot be taken back by hand, and another company does not see the month.
        var closing = (Guid)(await shop.SqlAsync("SELECT id FROM journal_entries WHERE kind = 'closing'"))!;
        Assert.Equal("LD105", (await Assert.ThrowsAsync<Npgsql.PostgresException>(() => shop.SqlAsync($"SELECT reverse_journal('{a.Id.Value}', '{closing}', '{Today:yyyy-MM-dd}', 'No', '{a.Finance.Value}')"))).SqlState);
        Assert.Equal((LedgerResult.NotFound, LedgerResult.Forbidden), ((await statements.ClosingAsync(shop.B.Id, shop.B.Finance, december, None)).Result, (await statements.ClosingAsync(a.Id, a.Sales, december, None)).Result));
    }

    [Fact]
    public async Task ClosingAMonth_WithDollarsAndNoRate_IsRefused()
    {
        await using var shop = await ErpShop.OpenAsync(started: false);
        var a = shop.A;
        var year = Today.Year - 1;
        await shop.SqlAsync($"""
            SELECT ensure_fiscal_year('{a.Id.Value}', id, '{year}-01-01') FROM companies WHERE tenant_id = '{a.Id.Value}';
            UPDATE accounting_settings SET posting_enabled = true, start_date = '{year}-01-01' WHERE tenant_id = '{a.Id.Value}';
            SELECT post_journal_at('{a.Id.Value}', c.id, 'manual', '{year}-01-10', NULL, NULL, '{a.Finance.Value}', NULL, 1300, jsonb_build_array(jsonb_build_object('accountId', gl_system_account(c.tenant_id, c.id, 'receivable'), 'currency', 'USD', 'debit', 5),
              jsonb_build_object('accountId', gl_system_account(c.tenant_id, c.id, 'capital'), 'currency', 'USD', 'credit', 5))) FROM companies c WHERE c.tenant_id = '{a.Id.Value}'
            """);
        var january = (Guid)(await shop.SqlAsync($"SELECT id FROM fiscal_periods WHERE tenant_id = '{a.Id.Value}' AND year = {year} AND month = 1"))!;
        Assert.Equal(PeriodResult.NoExchangeRate, await Reports(shop).SetPeriodAsync(a.Id, a.Finance, january, true, new PeriodReasonRequest("Counted"), None));
        Assert.Equal("open", await shop.SqlAsync($"SELECT status FROM fiscal_periods WHERE id = '{january}'"));
    }
}
