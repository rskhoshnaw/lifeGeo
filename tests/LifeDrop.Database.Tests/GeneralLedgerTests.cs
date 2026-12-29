using LifeDrop.Application.Accounting;
using LifeDrop.Domain.Common;
using LifeDrop.Infrastructure.Accounting;
using LifeDrop.Infrastructure.Roles;
using Npgsql;
using Xunit;

namespace LifeDrop.Database.Tests;

// Plan step 5.148: the chart of accounts, voucher drafts, posted entries and their reversal. The services run as the restricted role of the API; the database rules are tried as the owner of the
// tables, who has every right, so what is refused there is refused by the rule and not by a missing grant.
public class GeneralLedgerTests
{
    private sealed class Clock : TimeProvider { public override DateTimeOffset GetUtcNow() => new(2027, 2, 15, 9, 0, 0, TimeSpan.Zero); }
    private static readonly CancellationToken None = CancellationToken.None;
    private static DateOnly Day(int year, int month, int day) => new(year, month, day);

    private sealed record Books(MigratedSchema Db, GeneralLedger Ledger, ErpCompany A, ErpCompany B, Dictionary<string, Guid> Account) : IAsyncDisposable
    {
        public ValueTask DisposeAsync() => Db.DisposeAsync();
        public JournalDraftLine Debit(string account, decimal amount, string currency = "IQD") => new(Account[account], currency, amount, 0);
        public JournalDraftLine Credit(string account, decimal amount, string currency = "IQD") => new(Account[account], currency, 0, amount);
        public Task<(LedgerResult Result, int Version)> SaveAsync(Guid id, DateOnly date, params JournalDraftLine[] lines) =>
            Ledger.SaveDraftAsync(A.Id, A.Finance, new SaveJournalDraftRequest(id, date, "Rent of the office", "R-1", lines), None);
        public async Task<(LedgerResult Result, PostedJournalDto? Entry)> PostAsync(DateOnly date, params JournalDraftLine[] lines)
        {
            var id = Guid.NewGuid();
            var saved = await SaveAsync(id, date, lines);
            return saved.Result == LedgerResult.Success ? await Ledger.PostDraftAsync(A.Id, A.Finance, id, saved.Version, None) : (saved.Result, null);
        }
        public Task<object?> SqlAsync(string sql) => Db.SqlAsync(A.Id.Value, sql);
        public async Task RefusedAsync(string state, string sql) => Assert.Equal(state, (await Assert.ThrowsAsync<PostgresException>(() => SqlAsync(sql))).SqlState);
    }

    private static async Task<Books> OpenBooksAsync()
    {
        var db = await MigratedSchema.CreateAsync();
        try
        {
            var a = await ErpCompany.AddAsync(db, "a");
            var b = await ErpCompany.AddAsync(db, "b");
            var app = await db.AsAppRoleAsync();
            var permissions = new PostgresPermissionStore(app);
            var ledger = new GeneralLedger(new PostgresGeneralLedgerStore(app), permissions, new Clock());
            var foundation = new AccountingFoundation(new PostgresAccountingFoundationStore(app), permissions, new Clock());
            foreach (var year in new[] { 2026, 2027 }) Assert.Equal(AccountingResult.Success, await foundation.CreateYearAsync(a.Id, a.Finance, new CreateFiscalYearRequest(year), None));
            var (_, accounts) = await ledger.ListAccountsAsync(a.Id, a.Finance, None);
            return new Books(db, ledger, a, b, accounts.ToDictionary(x => x.SystemKey!, x => x.Id));
        }
        catch
        {
            await db.DisposeAsync();
            throw;
        }
    }

    [Fact]
    public async Task Voucher_IsPostedOnceNumberedPerYearAndCorrectedOnlyByOneReversal()
    {
        await using var books = await OpenBooksAsync();
        var (ledger, a) = (books.Ledger, books.A);
        var id = Guid.NewGuid();

        // A draft may be unfinished; it cannot be posted so, and it can be corrected by whoever has its latest version.
        Assert.Equal((LedgerResult.Success, 1), await books.SaveAsync(id, Day(2027, 1, 31), books.Debit("rent", 500_000)));
        Assert.Equal((LedgerResult.Success, 2), await books.SaveAsync(id, Day(2027, 1, 31), books.Debit("rent", 500_000), books.Credit("capital", 400_000)));   // the same new draft sent again: still one draft
        Assert.Single((await ledger.ListDraftsAsync(a.Id, a.Manager, None)).Rows);
        Assert.Equal(LedgerResult.NotBalanced, (await ledger.PostDraftAsync(a.Id, a.Finance, id, 2, None)).Result);
        SaveJournalDraftRequest Version(int version) => new(id, Day(2027, 1, 31), "Rent", null, [books.Debit("rent", 500_000), books.Credit("capital", 500_000)], version);
        Assert.Equal((LedgerResult.Success, 3), await ledger.SaveDraftAsync(a.Id, a.Finance, Version(2), None));
        Assert.Equal(LedgerResult.VersionConflict, (await ledger.SaveDraftAsync(a.Id, a.Finance, Version(2), None)).Result);
        Assert.Equal(LedgerResult.VersionConflict, (await ledger.PostDraftAsync(a.Id, a.Finance, id, 2, None)).Result);

        // Five requests at once and one later: one entry, one number.
        var posts = await Task.WhenAll(Enumerable.Range(0, 5).Select(_ => ledger.PostDraftAsync(a.Id, a.Finance, id, 3, None)));
        var (_, first) = await ledger.PostDraftAsync(a.Id, a.Finance, id, 3, None);
        Assert.All(posts, p => Assert.Equal((LedgerResult.Success, first), p));
        Assert.Equal("JV-2027-00001", first!.Number);
        Assert.Equal(1L, await books.SqlAsync("SELECT count(*) FROM journal_entries"));
        Assert.Equal(1L, await books.SqlAsync("SELECT count(*) FROM audit_logs WHERE action = 'accounting.entry_posted'"));
        Assert.Empty((await ledger.ListDraftsAsync(a.Id, a.Finance, None)).Rows);
        Assert.Equal(LedgerResult.NotFound, (await ledger.SaveDraftAsync(a.Id, a.Finance, Version(3), None)).Result);
        Assert.Equal(LedgerResult.NotFound, (await books.SaveAsync(id, Day(2027, 1, 31), books.Debit("rent", 1))).Result);   // the id of a posted voucher makes no new draft

        // Different vouchers at the same moment get different numbers without a gap; every year starts from 1.
        var many = await Task.WhenAll(Enumerable.Range(1, 6).Select(n => books.PostAsync(Day(2027, 2, n), books.Debit("salaries", n * 1000), books.Credit("capital", n * 1000))));
        Assert.Equal(Enumerable.Range(2, 6).Select(n => $"JV-2027-0000{n}"), many.Select(m => m.Entry!.Number).Order());
        Assert.Equal("JV-2026-00001", (await books.PostAsync(Day(2026, 12, 31), books.Debit("rent", 10), books.Credit("capital", 10))).Entry!.Number);

        // One reversal, also with two requests at once; a reversal is not reversed; the reason is needed and the day is not before the entry.
        Task<(LedgerResult Result, PostedJournalDto? Entry)> Reverse(Guid entry, DateOnly date, string? reason) => ledger.ReverseAsync(a.Id, a.Finance, entry, new ReverseJournalRequest(date, reason), None);
        Assert.Equal(LedgerResult.InvalidData, (await Reverse(first.Id, Day(2027, 2, 1), " ")).Result);
        Assert.Equal(LedgerResult.InvalidData, (await Reverse(first.Id, Day(2027, 1, 30), "Wrong month")).Result);
        Assert.Equal(LedgerResult.InvalidData, (await Reverse(first.Id, Day(2027, 2, 16), "Not a day to come")).Result);
        var reversals = await Task.WhenAll(Reverse(first.Id, Day(2027, 2, 1), "Wrong amount"), Reverse(first.Id, Day(2027, 2, 1), "Wrong amount"));
        Assert.Equal([LedgerResult.Success, LedgerResult.AlreadyReversed], reversals.Select(r => r.Result).Order());
        var reversal = reversals.Single(r => r.Result == LedgerResult.Success).Entry!;
        Assert.Equal(LedgerResult.InvalidData, (await Reverse(reversal.Id, Day(2027, 2, 2), "Back again")).Result);
        var (_, detail) = await ledger.GetEntryAsync(a.Id, a.Manager, reversal.Id, None);
        Assert.Equal(("reversal", "Wrong amount", first.Number), (detail!.Entry.Kind, detail.Entry.Description, detail.Entry.ReversesNumber));
        Assert.Equal([("rent", 0m, 500_000m), ("capital", 500_000m, 0m)], detail.Lines.Select(l => (l.AccountSystemKey!, l.Debit, l.Credit)));
        Assert.Equal(reversal.Number, (await ledger.GetEntryAsync(a.Id, a.Manager, first.Id, None)).Entry!.Entry.ReversedByNumber);
        Assert.Equal(0m, await books.SqlAsync($"SELECT sum(debit - credit) FROM journal_lines WHERE account_id = '{books.Account["rent"]}' AND entry_id IN ('{first.Id}', '{reversal.Id}')"));

        // The list: newest day first, in parts, by period and by text.
        async Task<List<string>> List(DateOnly? from = null, DateOnly? to = null, string? query = null, long? before = null, int? limit = null) =>
            (await ledger.ListEntriesAsync(a.Id, a.Manager, from, to, query, before, limit, None)).Rows.Select(r => r.Number).ToList();
        var all = await List();
        Assert.Equal(9, all.Count);
        Assert.Equal("JV-2026-00001", all[^1]);
        var (_, part) = await ledger.ListEntriesAsync(a.Id, a.Manager, null, null, null, null, 4, None);
        Assert.Equal(all, part.Select(p => p.Number).Concat(await List(before: part[^1].Seq)));
        Assert.Equal(["JV-2027-00001"], await List(Day(2027, 1, 1), Day(2027, 1, 31)));
        Assert.Equal([reversal.Number], await List(query: "WRONG am"));
        Assert.Empty(await List(query: "%"));
    }

    [Fact]
    public async Task Voucher_InDollarsUsesTheRateOfItsDayAndLosesNoFraction()
    {
        await using var books = await OpenBooksAsync();
        var usd = (string account, decimal amount, bool debit) => debit ? books.Debit(account, amount, "USD") : books.Credit(account, amount, "USD");
        Assert.Equal(LedgerResult.NoExchangeRate, (await books.PostAsync(Day(2027, 1, 5), usd("rent", 10, true), usd("capital", 10, false))).Result);
        await books.SqlAsync($"""
            INSERT INTO exchange_rates (tenant_id, company_id, rate_date, rate, created_by) SELECT tenant_id, id, d, r, '{books.A.Finance.Value}' FROM companies, (VALUES (date '2027-01-01', 1500.3333), (date '2027-01-10', 1510)) v(d, r)
            """);
        Assert.Equal(1500.3333m, (await books.Ledger.RateOnAsync(books.A.Id, books.A.Manager, Day(2027, 1, 9), None)).Rate);
        async Task<IReadOnlyList<JournalLineDto>> Lines(PostedJournalDto? entry) => (await books.Ledger.GetEntryAsync(books.A.Id, books.A.Finance, entry!.Id, None)).Entry!.Lines;

        // 3 x 0.01 USD = 3 x 15.003 dinars, 0.03 USD = 45.010: the last dollar line takes the thousandth.
        var split = await Lines((await books.PostAsync(Day(2027, 1, 9), usd("rent", 0.01m, true), usd("rent", 0.01m, true), usd("rent", 0.01m, true), usd("capital", 0.03m, false))).Entry);
        Assert.Equal([15.003m, 15.003m, 15.003m], split.Take(3).Select(l => l.Debit));
        Assert.Equal((45.009m, 0.03m, "USD", 1500.3333m), (split[3].Credit, split[3].Amount, split[3].Currency, split[3].Rate));

        // Dollars against whole dinars: 33.33 USD x 1510 = 50328.3, paid with 50,328 dinars.
        var mixed = await Lines((await books.PostAsync(Day(2027, 1, 10), usd("rent", 33.33m, true), books.Credit("capital", 50_328))).Entry);
        Assert.Equal([(50_328m, 33.33m), (0m, 50_328m)], mixed.Select(l => (l.Debit, l.Amount)));
        // One dinar or more is not rounding.
        Assert.Equal(LedgerResult.NotBalanced, (await books.PostAsync(Day(2027, 1, 10), usd("rent", 33.33m, true), books.Credit("capital", 50_330))).Result);
        // Dinars have no fraction, dollars two decimals; a line has one side.
        Assert.Equal(LedgerResult.InvalidData, (await books.PostAsync(Day(2027, 1, 10), books.Debit("rent", 1.5m), books.Credit("capital", 1.5m))).Result);
        Assert.Equal(LedgerResult.InvalidData, (await books.PostAsync(Day(2027, 1, 10), usd("rent", 1.555m, true), usd("capital", 1.555m, false))).Result);
        Assert.Equal(LedgerResult.InvalidData, (await books.PostAsync(Day(2027, 1, 10), books.Debit("rent", 5) with { Credit = 5 }, books.Credit("capital", 5))).Result);
        Assert.Equal(0m, await books.SqlAsync("SELECT sum(debit) - sum(credit) FROM journal_lines"));
    }

    [Fact]
    public async Task Database_RefusesAnUnbalancedChangedOrLateEntryEvenFromTheOwnerOfTheTables()
    {
        await using var books = await OpenBooksAsync();
        var (_, entry) = await books.PostAsync(Day(2027, 1, 5), books.Debit("rent", 100), books.Credit("capital", 100));

        await books.RefusedAsync(PostgresErrorCodes.RestrictViolation, "UPDATE journal_entries SET description = 'x'");
        await books.RefusedAsync(PostgresErrorCodes.RestrictViolation, "DELETE FROM journal_entries");
        await books.RefusedAsync(PostgresErrorCodes.RestrictViolation, "UPDATE journal_lines SET debit = 5 WHERE debit > 0");
        await books.RefusedAsync(PostgresErrorCodes.RestrictViolation, "DELETE FROM journal_lines");
        await books.RefusedAsync(PostgresErrorCodes.RestrictViolation, "TRUNCATE journal_lines CASCADE");

        string Line(string entrySql, int no, string account, int debit, int credit) =>
            $"INSERT INTO journal_lines (tenant_id, company_id, entry_id, line_no, account_id, debit, credit, currency, amount, rate) SELECT tenant_id, company_id, id, {no}, '{books.Account[account]}', {debit}, {credit}, 'IQD', {debit + credit}, 1 FROM journal_entries WHERE {entrySql};";
        string Entry(string number, string date, int total) =>
            $"INSERT INTO journal_entries (tenant_id, company_id, number, kind, entry_date, total, line_count) SELECT tenant_id, id, '{number}', 'manual', '{date}', {total}, 2 FROM companies;";
        // Lines added to a posted entry later, balanced or not; an entry without lines; an entry whose sides differ.
        await books.RefusedAsync("LD102", Line($"id = '{entry!.Id}'", 3, "rent", 7, 0) + Line($"id = '{entry.Id}'", 4, "capital", 0, 7));
        await books.RefusedAsync("LD102", Entry("X-1", "2027-01-05", 5));
        await books.RefusedAsync("LD102", Entry("X-2", "2027-01-05", 5) + Line("number = 'X-2'", 1, "rent", 5, 0) + Line("number = 'X-2'", 2, "capital", 0, 4));
        await books.RefusedAsync("LD103", Entry("X-3", "2027-01-05", 5) + Line("number = 'X-3'", 1, "expenses", 5, 0) + Line("number = 'X-3'", 2, "capital", 0, 5));   // a group takes no entry
        await books.SqlAsync(Entry("X-4", "2027-01-05", 5) + Line("number = 'X-4'", 1, "rent", 5, 0) + Line("number = 'X-4'", 2, "capital", 0, 5));                      // the same way, but right

        // A month that is closed or was never opened takes nothing: no voucher, no reversal, no direct insert.
        await books.SqlAsync("UPDATE fiscal_periods SET status = 'closed' WHERE year = 2027 AND month = 1");
        await books.RefusedAsync("LD101", Entry("X-5", "2027-01-05", 5));
        Assert.Equal(LedgerResult.PeriodNotOpen, (await books.PostAsync(Day(2027, 1, 31), books.Debit("rent", 1), books.Credit("capital", 1))).Result);
        Assert.Equal(LedgerResult.PeriodNotOpen, (await books.PostAsync(Day(2025, 12, 31), books.Debit("rent", 1), books.Credit("capital", 1))).Result);
        Assert.Equal(LedgerResult.PeriodNotOpen, (await books.Ledger.ReverseAsync(books.A.Id, books.A.Finance, entry.Id, new ReverseJournalRequest(Day(2027, 1, 31), "Late"), None)).Result);
        Assert.Equal(LedgerResult.Success, (await books.Ledger.ReverseAsync(books.A.Id, books.A.Finance, entry.Id, new ReverseJournalRequest(Day(2027, 2, 1), "In the open month"), None)).Result);
        // A number that was refused is not used up.
        Assert.Equal("JV-2027-00003", (await books.PostAsync(Day(2027, 2, 2), books.Debit("rent", 1), books.Credit("capital", 1))).Entry!.Number);
    }

    [Fact]
    public async Task Accounts_AreATreeWithFixedPlacesAndControlAccountsAreClosedToHandWriting()
    {
        await using var books = await OpenBooksAsync();
        var (ledger, a) = (books.Ledger, books.A);
        Assert.Equal(31, books.Account.Count);
        foreach (var control in new[] { "receivable", "payable", "inventory", "stock_in_transit", "stock_with_driver", "received_not_billed", "undelivered_sales", "cash_with_reps" })
            Assert.Equal(LedgerResult.AccountNotAllowed, (await books.PostAsync(Day(2027, 1, 5), books.Debit(control, 1), books.Credit("capital", 1))).Result);

        Task<(LedgerResult Result, Guid Id)> Create(string code, string parent, string? currency = null, bool group = false) => ledger.CreateAccountAsync(a.Id, a.Finance, new CreateGlAccountRequest(code, "Account " + code, books.Account[parent], group, currency), None);
        var (created, box) = await Create("1101", "cash", "USD");
        Assert.Equal(LedgerResult.Success, created);
        Assert.Equal(LedgerResult.DuplicateCode, (await Create("1101", "bank")).Result);
        Assert.Equal(LedgerResult.AccountNotAllowed, (await Create("6101", "salaries")).Result);   // only below a group
        Assert.Equal(LedgerResult.InvalidData, (await Create("61-A", "expenses")).Result);
        Assert.Equal("asset", (await ledger.ListAccountsAsync(a.Id, a.Finance, None)).Rows.Single(x => x.Id == box).Type);
        Assert.Equal(LedgerResult.AccountNotAllowed, (await books.PostAsync(Day(2027, 1, 5), new JournalDraftLine(box, "IQD", 1, 0), books.Credit("capital", 1))).Result);   // a dollar box takes dollars

        Task<LedgerResult> Update(Guid id, string? name, bool active) => ledger.UpdateAccountAsync(a.Id, a.Finance, id, new UpdateGlAccountRequest(name, active), None);
        Assert.Equal(LedgerResult.InvalidData, await Update(box, " ", true));
        Assert.Equal(LedgerResult.InvalidData, await Update(books.Account["rent"], null, false));   // a system account stays in use
        Assert.Equal(LedgerResult.Success, await Update(books.Account["rent"], "Rent and water", true));
        Assert.Equal(LedgerResult.Success, await Update(books.Account["rent"], null, true));
        Assert.Equal(LedgerResult.Success, await Update(box, "Dollar box", false));
        Assert.Equal(LedgerResult.AccountNotAllowed, (await books.PostAsync(Day(2027, 1, 5), new JournalDraftLine(box, "USD", 1, 0), books.Credit("capital", 1500))).Result);
        var (_, group) = await Create("6500", "expenses", group: true);
        var (_, inside) = await ledger.CreateAccountAsync(a.Id, a.Finance, new CreateGlAccountRequest("6510", "Fuel", group), None);
        Assert.Equal(LedgerResult.AccountNotAllowed, await Update(group, "Cars", false));           // something below it is still used
        Assert.Equal(LedgerResult.Success, await Update(inside, "Fuel", false));
        Assert.Equal(LedgerResult.Success, await Update(group, "Cars", false));
        await books.RefusedAsync("LD103", $"UPDATE gl_accounts SET is_group = true WHERE id = '{box}'");
        await books.RefusedAsync("LD103", $"UPDATE gl_accounts SET code = '9999' WHERE id = '{box}'");
    }

    [Fact]
    public async Task Ledger_IsReadByTheCompanyManagerWrittenByTheFinanceManagerAndUnseenByOthers()
    {
        await using var books = await OpenBooksAsync();
        var (ledger, a, b) = (books.Ledger, books.A, books.B);
        var (_, entry) = await books.PostAsync(Day(2027, 1, 5), books.Debit("rent", 100), books.Credit("capital", 100));
        var draft = new SaveJournalDraftRequest(Guid.NewGuid(), Day(2027, 1, 5), null, null, [books.Debit("rent", 1), books.Credit("capital", 1)]);
        Assert.Equal(LedgerResult.Success, (await ledger.SaveDraftAsync(a.Id, a.Finance, draft, None)).Result);

        async Task<LedgerResult[]> Reads(TenantId tenant, UserId user) =>
        [
            (await ledger.ListAccountsAsync(tenant, user, None)).Result, (await ledger.ListDraftsAsync(tenant, user, None)).Result, (await ledger.RateOnAsync(tenant, user, Day(2027, 1, 5), None)).Result,
            (await ledger.ListEntriesAsync(tenant, user, null, null, null, null, null, None)).Result, (await ledger.GetEntryAsync(tenant, user, entry!.Id, None)).Result
        ];
        async Task<LedgerResult[]> Writes(TenantId tenant, UserId user) =>
        [
            (await ledger.CreateAccountAsync(tenant, user, new CreateGlAccountRequest("6999", "X", books.Account["expenses"]), None)).Result, await ledger.UpdateAccountAsync(tenant, user, books.Account["rent"], new UpdateGlAccountRequest("X", true), None),
            (await ledger.SaveDraftAsync(tenant, user, draft with { Version = 1 }, None)).Result, (await ledger.PostDraftAsync(tenant, user, draft.Id, 1, None)).Result, await ledger.DeleteDraftAsync(tenant, user, draft.Id, None),
            (await ledger.ReverseAsync(tenant, user, entry!.Id, new ReverseJournalRequest(Day(2027, 1, 6), "X"), None)).Result
        ];
        Assert.All(await Reads(a.Id, a.Manager), r => Assert.Equal(LedgerResult.Success, r));
        Assert.All(await Writes(a.Id, a.Manager), r => Assert.Equal(LedgerResult.Forbidden, r));
        Assert.All((await Reads(a.Id, a.Sales)).Concat(await Writes(a.Id, a.Sales)).Concat(await Reads(b.Id, a.Finance)).Concat(await Writes(b.Id, a.Finance)), r => Assert.Equal(LedgerResult.Forbidden, r));

        // The finance manager of another company: nothing of this one is there.
        Assert.Equal([LedgerResult.NotFound, LedgerResult.NotFound, LedgerResult.AccountNotAllowed, LedgerResult.NotFound, LedgerResult.NotFound, LedgerResult.NotFound], await Writes(b.Id, b.Finance));
        Assert.Equal(LedgerResult.NotFound, (await ledger.GetEntryAsync(b.Id, b.Finance, entry!.Id, None)).Result);
        Assert.Empty((await ledger.ListEntriesAsync(b.Id, b.Finance, null, null, null, null, null, None)).Rows);
        foreach (var table in new[] { "gl_accounts", "document_counters", "journal_drafts", "journal_entries", "journal_lines" })
        {
            Assert.NotEqual(0L, await books.SqlAsync($"SELECT count(*) FROM {table}"));
            Assert.Equal(0L, await books.Db.SqlAsync(b.Id.Value, $"SELECT count(*) FROM {table} WHERE tenant_id = '{a.Id.Value}'"));
            Assert.Equal(0L, await books.Db.SqlAsync(null, $"SELECT count(*) FROM {table}"));
        }

        // finance.post alone (a role of the owner's own) writes vouchers and does not touch the chart.
        await books.SqlAsync($"INSERT INTO role_permissions (tenant_id, role_id, permission_key) SELECT tenant_id, id, 'finance.post' FROM roles WHERE name = 'SalesManager'");
        Assert.All(await Reads(a.Id, a.Sales), r => Assert.Equal(LedgerResult.Success, r));
        Assert.Equal([LedgerResult.Forbidden, LedgerResult.Forbidden, LedgerResult.Success, LedgerResult.VersionConflict, LedgerResult.Success, LedgerResult.Success], await Writes(a.Id, a.Sales));
    }

    [Fact]
    public async Task Migration_GivesExistingCompaniesTheChartAndOnlyTheNewPermission()
    {
        await using var db = await MigratedSchema.CreateAsync("0102");
        var a = await ErpCompany.AddAsync(db, "a");
        await db.SqlAsync(a.Id.Value, "DELETE FROM role_permissions WHERE permission_key = 'finance.read'");   // the owner took it away: it stays away
        await db.MigrateAsync("0102");
        Assert.Equal(31L, await db.SqlAsync(a.Id.Value, "SELECT count(*) FROM gl_accounts"));
        Assert.Equal("FinanceManager:finance.approve,FinanceManager:finance.manage,FinanceManager:finance.post", await db.SqlAsync(a.Id.Value,
            "SELECT string_agg(r.name || ':' || p.permission_key, ',' ORDER BY p.permission_key) FROM role_permissions p JOIN roles r ON r.id = p.role_id WHERE p.permission_key LIKE 'finance.%'"));
    }
}
