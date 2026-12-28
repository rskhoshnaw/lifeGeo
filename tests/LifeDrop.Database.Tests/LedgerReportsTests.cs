using LifeDrop.Application.Accounting;
using LifeDrop.Domain.Common;
using LifeDrop.Infrastructure.Accounting;
using LifeDrop.Infrastructure.Roles;
using Npgsql;
using Xunit;

namespace LifeDrop.Database.Tests;

// Plan step 5.149: the ledger of an account, the trial balance, and closing and reopening a month. Run as the restricted role of the API.
public class LedgerReportsTests
{
    private sealed class Clock : TimeProvider { public override DateTimeOffset GetUtcNow() => new(2027, 3, 15, 9, 0, 0, TimeSpan.Zero); }
    private static readonly CancellationToken None = CancellationToken.None;
    private static DateOnly Day(int month, int day, int year = 2027) => new(year, month, day);

    private sealed record Books(MigratedSchema Db, GeneralLedger Ledger, LedgerReports Reports, AccountingFoundation Foundation, ErpCompany A, ErpCompany B, Dictionary<string, Guid> Account) : IAsyncDisposable
    {
        public ValueTask DisposeAsync() => Db.DisposeAsync();
        public async Task<LedgerResult> PostAsync(DateOnly date, string debit, string credit, decimal amount)
        {
            var id = Guid.NewGuid();
            var (_, version) = await Ledger.SaveDraftAsync(A.Id, A.Finance, new SaveJournalDraftRequest(id, date, $"{debit} {amount}", null, [new(Account[debit], "IQD", amount, 0), new(Account[credit], "IQD", 0, amount)]), None);
            return (await Ledger.PostDraftAsync(A.Id, A.Finance, id, version, None)).Result;
        }
        public async Task<Guid> MonthAsync(int month, int year = 2027) => (await Foundation.ListPeriodsAsync(A.Id, A.Finance, year, None)).Rows.Single(p => p.Month == month).Id;
        public async Task<PeriodResult> SetAsync(int month, bool closed, string? reason = "Checked", int year = 2027) =>
            await Reports.SetPeriodAsync(A.Id, A.Finance, await MonthAsync(month, year), closed, new PeriodReasonRequest(reason), None);
    }

    private static async Task<Books> OpenBooksAsync()
    {
        var db = await MigratedSchema.CreateAsync();
        try
        {
            var (a, b) = (await ErpCompany.AddAsync(db, "a"), await ErpCompany.AddAsync(db, "b"));
            var app = await db.AsAppRoleAsync();
            var permissions = new PostgresPermissionStore(app);
            var ledger = new GeneralLedger(new PostgresGeneralLedgerStore(app), permissions, new Clock());
            var foundation = new AccountingFoundation(new PostgresAccountingFoundationStore(app), permissions, new Clock());
            Assert.Equal(AccountingResult.Success, await foundation.CreateYearAsync(a.Id, a.Finance, new CreateFiscalYearRequest(2027), None));
            var (_, accounts) = await ledger.ListAccountsAsync(a.Id, a.Finance, None);
            return new Books(db, ledger, new LedgerReports(new PostgresLedgerReportStore(app), permissions, new Clock()), foundation, a, b, accounts.ToDictionary(x => x.SystemKey!, x => x.Id));
        }
        catch
        {
            await db.DisposeAsync();
            throw;
        }
    }

    [Fact]
    public async Task LedgerAndTrialBalance_CarryTheOpeningBalanceAndAgreeWithEachOther()
    {
        await using var books = await OpenBooksAsync();
        var (reports, a, b) = (books.Reports, books.A, books.B);
        await books.PostAsync(Day(2, 10), "rent", "capital", 300);   // posted before the January one: the day decides the order, not the posting
        await books.PostAsync(Day(1, 5), "rent", "capital", 1000);
        await books.PostAsync(Day(2, 10), "salaries", "rent", 50);
        await books.PostAsync(Day(3, 1), "salaries", "capital", 7);

        async Task<AccountLedgerDto> Ledger(string account, DateOnly from, DateOnly to, long? after = null, int? limit = null) => (await reports.GetLedgerAsync(a.Id, a.Manager, books.Account[account], from, to, after, limit, None)).Ledger!;
        var rent = await Ledger("rent", Day(2, 1), Day(2, 28));
        Assert.Equal((1000m, 300m, 50m, 1250m), (rent.Opening, rent.Debit, rent.Credit, rent.Closing));
        Assert.Equal([1300m, 1250m], rent.Rows.Select(r => r.Balance));
        // In pages: the same rows and the same balances.
        var first = await Ledger("rent", Day(1, 1), Day(12, 31), limit: 1);
        var rest = await Ledger("rent", Day(1, 1), Day(12, 31), after: first.Rows[0].LineId);
        Assert.Equal([1000m, 1300m, 1250m], first.Rows.Concat(rest.Rows).Select(r => r.Balance));
        // A group holds what stands below it; an account without an entry is empty, not missing.
        var expenses = await Ledger("expenses", Day(2, 1), Day(3, 31));
        Assert.Equal((1000m, 1307m, 4), (expenses.Opening, expenses.Closing, expenses.Rows.Count));
        Assert.Equal((0m, 0), ((await Ledger("sales", Day(1, 1), Day(12, 31))).Closing, (await Ledger("sales", Day(1, 1), Day(12, 31))).Rows.Count));

        var trial = (await reports.GetTrialBalanceAsync(a.Id, a.Manager, Day(2, 1), Day(2, 28), None)).Balance!;
        Assert.Equal([("capital", -1000m, 0m, 300m, -1300m), ("salaries", 0m, 50m, 0m, 50m), ("rent", 1000m, 300m, 50m, 1250m)], trial.Rows.Select(r => (r.SystemKey!, r.Opening, r.Debit, r.Credit, r.Closing)));
        Assert.Equal(new TrialBalanceTotalsDto(1000, 1000, 350, 350, 1300, 1300), trial.Totals);
        foreach (var row in trial.Rows) Assert.Equal(row.Closing, (await Ledger(row.SystemKey!, Day(2, 1), Day(2, 28))).Closing);
        Assert.Empty((await reports.GetTrialBalanceAsync(a.Id, a.Manager, Day(1, 1), Day(1, 4), None)).Balance!.Rows);

        // Who may read, wrong questions, and another company.
        Assert.Equal(LedgerResult.Forbidden, (await reports.GetTrialBalanceAsync(a.Id, a.Sales, Day(1, 1), Day(2, 1), None)).Result);
        Assert.Equal(LedgerResult.Forbidden, (await reports.GetLedgerAsync(a.Id, a.Sales, books.Account["rent"], Day(1, 1), Day(2, 1), null, null, None)).Result);
        Assert.Equal(LedgerResult.InvalidData, (await reports.GetTrialBalanceAsync(a.Id, a.Finance, Day(2, 1), Day(1, 1), None)).Result);
        Assert.Equal(LedgerResult.InvalidData, (await reports.GetLedgerAsync(a.Id, a.Finance, books.Account["rent"], Day(1, 1), Day(2, 1), null, 501, None)).Result);
        Assert.Equal(LedgerResult.NotFound, (await reports.GetLedgerAsync(b.Id, b.Finance, books.Account["rent"], Day(1, 1), Day(12, 31), null, null, None)).Result);
        Assert.Empty((await reports.GetTrialBalanceAsync(b.Id, b.Finance, Day(1, 1), Day(12, 31), None)).Balance!.Rows);
    }

    [Fact]
    public async Task Month_IsClosedInOrderWhenItIsOverAndReopenedFromTheLastWithAReason()
    {
        await using var books = await OpenBooksAsync();
        var (reports, a, b) = (books.Reports, books.A, books.B);
        Assert.Equal(LedgerResult.Success, await books.PostAsync(Day(1, 31), "rent", "capital", 5));
        Assert.Equal(PeriodResult.InvalidData, await books.SetAsync(1, true, " "));
        Assert.Equal(PeriodResult.OutOfOrder, await books.SetAsync(2, true));      // January is still open
        Assert.Equal(PeriodResult.Success, await books.SetAsync(1, true, " All checked "));
        Assert.Equal(PeriodResult.Success, await books.SetAsync(1, true, "Again"));   // a repeated request changes nothing and leaves no trace
        Assert.Equal(PeriodResult.Success, await books.SetAsync(2, true));
        Assert.Equal(PeriodResult.NotFinished, await books.SetAsync(3, true));      // the month of today
        Assert.Equal(LedgerResult.PeriodNotOpen, await books.PostAsync(Day(2, 28), "rent", "capital", 5));
        Assert.Equal(LedgerResult.Success, await books.PostAsync(Day(3, 1), "rent", "capital", 5));

        Assert.Equal(PeriodResult.OutOfOrder, await books.SetAsync(1, false));     // February is closed
        Assert.Equal(PeriodResult.InvalidData, await books.SetAsync(2, false, null));
        Assert.Equal(PeriodResult.Success, await books.SetAsync(2, false, "A bill came late"));
        Assert.Equal(LedgerResult.Success, await books.PostAsync(Day(2, 28), "rent", "capital", 5));
        var (_, events) = await reports.ListPeriodEventsAsync(a.Id, a.Manager, 2027, None);
        Assert.Equal([(2, "reopened", "A bill came late"), (2, "closed", "Checked"), (1, "closed", "All checked")], events.Select(e => (e.Month, e.Action, e.Reason)));
        Assert.Equal(3L, await books.Db.SqlAsync(a.Id.Value, "SELECT count(*) FROM audit_logs WHERE action LIKE 'accounting.period_%'"));

        // January is closed: a year before it would change its opening balance. Asking for the same year again is still fine.
        Assert.Equal(AccountingResult.PeriodOrder, await books.Foundation.CreateYearAsync(a.Id, a.Finance, new CreateFiscalYearRequest(2026), None));
        Assert.Empty((await books.Foundation.ListPeriodsAsync(a.Id, a.Finance, 2026, None)).Rows);
        foreach (var year in new[] { 2027, 2028 }) Assert.Equal(AccountingResult.Success, await books.Foundation.CreateYearAsync(a.Id, a.Finance, new CreateFiscalYearRequest(year), None));

        // Not by who may only read, not by another company, and the history stays as it is, also for the owner of the table.
        var january = await books.MonthAsync(1);
        foreach (var user in new[] { a.Manager, a.Sales }) Assert.Equal(PeriodResult.Forbidden, await reports.SetPeriodAsync(a.Id, user, january, false, new PeriodReasonRequest("X"), None));
        Assert.Equal(PeriodResult.Forbidden, (await reports.ListPeriodEventsAsync(a.Id, a.Sales, 2027, None)).Result);
        Assert.Equal(PeriodResult.NotFound, await reports.SetPeriodAsync(b.Id, b.Finance, january, false, new PeriodReasonRequest("X"), None));
        Assert.Equal(0L, await books.Db.SqlAsync(b.Id.Value, "SELECT count(*) FROM fiscal_period_events"));
        foreach (var sql in new[] { "UPDATE fiscal_period_events SET reason = 'x'", "DELETE FROM fiscal_period_events", "TRUNCATE fiscal_period_events" })
            Assert.Equal(PostgresErrorCodes.RestrictViolation, (await Assert.ThrowsAsync<PostgresException>(() => books.Db.SqlAsync(a.Id.Value, sql))).SqlState);
    }

    // Closing waits for an entry that is being written in the month, and an entry that comes after it is refused: none slips into a closed month.
    [Fact]
    public async Task Month_ClosedWhileEntriesAreWrittenTakesNoneAfterwards()
    {
        await using var books = await OpenBooksAsync();
        var posts = Enumerable.Range(1, 8).Select(n => books.PostAsync(Day(1, n), "rent", "capital", n)).ToList();
        var closing = books.SetAsync(1, true);
        var results = await Task.WhenAll(posts);
        Assert.Equal(PeriodResult.Success, await closing);
        Assert.All(results, r => Assert.True(r is LedgerResult.Success or LedgerResult.PeriodNotOpen));
        Assert.Equal((long)results.Count(r => r == LedgerResult.Success), await books.Db.SqlAsync(books.A.Id.Value, "SELECT count(*) FROM journal_entries"));
        Assert.Equal(LedgerResult.PeriodNotOpen, await books.PostAsync(Day(1, 9), "rent", "capital", 9));
    }
}
