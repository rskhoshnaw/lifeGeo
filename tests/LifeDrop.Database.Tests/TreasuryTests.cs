using LifeDrop.Application.Accounting;
using LifeDrop.Domain.Common;
using LifeDrop.Infrastructure.Accounting;
using LifeDrop.Infrastructure.Roles;
using Npgsql;
using Xunit;

namespace LifeDrop.Database.Tests;

// Plan step 5.150: cash boxes and bank accounts, the account of a payment method, and transfers. Run as the restricted role of the API.
public class TreasuryTests
{
    private sealed class Clock : TimeProvider { public override DateTimeOffset GetUtcNow() => new(2027, 3, 15, 9, 0, 0, TimeSpan.Zero); }
    private static readonly CancellationToken None = CancellationToken.None;
    private static readonly DateOnly Today = new(2027, 3, 15);

    [Fact]
    public async Task MoneyAccounts_HaveTheirOwnBooksAndMoveMoneyOnceInBothCurrencies()
    {
        await using var db = await MigratedSchema.CreateAsync();
        var (a, b) = (await ErpCompany.AddAsync(db, "a"), await ErpCompany.AddAsync(db, "b"));
        var app = await db.AsAppRoleAsync();
        var permissions = new PostgresPermissionStore(app);
        var treasury = new Treasury(new PostgresTreasuryStore(app), permissions, new Clock());
        var foundation = new AccountingFoundation(new PostgresAccountingFoundationStore(app), permissions, new Clock());
        var ledger = new GeneralLedger(new PostgresGeneralLedgerStore(app), permissions, new Clock());
        await foundation.CreateYearAsync(a.Id, a.Finance, new CreateFiscalYearRequest(2027), None);
        await foundation.AddRateAsync(a.Id, a.Finance, new AddExchangeRateRequest(Today, 1500, null), None);

        async Task<Guid> New(string kind, string name, string currency)
        {
            var request = new CreateMoneyAccountRequest(Guid.NewGuid(), kind, name, null, null, currency);
            foreach (var _ in new[] { 1, 2 }) Assert.Equal(LedgerResult.Success, await treasury.CreateAccountAsync(a.Id, a.Finance, request, None));   // sent twice, made once
            return request.Id;
        }
        var (dinar, dollar, bank) = (await New("cash", "Dinar box", "IQD"), await New("cash", "Dollar box", "USD"), await New("bank", "Bank", "IQD"));
        async Task<MoneyAccountDto> Account(Guid id) => (await treasury.ListAccountsAsync(a.Id, a.Manager, None)).Rows.Single(x => x.Id == id);
        Assert.Equal(["1101", "1102", "1151"], (await treasury.ListAccountsAsync(a.Id, a.Manager, None)).Rows.Select(x => x.GlCode));
        Assert.Equal(LedgerResult.DuplicateCode, await treasury.CreateAccountAsync(a.Id, a.Finance, new CreateMoneyAccountRequest(Guid.NewGuid(), "bank", " dinar BOX", null, null, "IQD"), None));
        Assert.Equal(LedgerResult.InvalidData, await treasury.CreateAccountAsync(a.Id, a.Finance, new CreateMoneyAccountRequest(Guid.NewGuid(), "bank", "Euro", null, null, "EUR"), None));

        // 1,000 dollars become 1,490,000 dinars at a rate of 1,500: 10,000 is exchange difference.
        MoneyTransferRequest Move(Guid from, Guid to, decimal @out, decimal? @in = null, DateOnly? day = null) => new(Guid.NewGuid(), day ?? Today, from, to, @out, @in, "Exchange");
        var exchange = Move(dollar, dinar, 1000, 1_490_000);
        var results = await Task.WhenAll(Enumerable.Range(0, 6).Select(_ => treasury.TransferAsync(a.Id, a.Finance, exchange, None)));   // the same request at the same moment
        Assert.All(results, r => Assert.Equal(LedgerResult.Success, r));
        Assert.Equal(1L, await db.SqlAsync(a.Id.Value, "SELECT count(*) FROM journal_entries"));
        Assert.Equal((-1000m, -1_500_000m), ((await Account(dollar)).Balance, (await Account(dollar)).BaseBalance));
        Assert.Equal(1_490_000m, (await Account(dinar)).Balance);
        Assert.Equal(10_000m, await db.SqlAsync(a.Id.Value, "SELECT l.debit FROM journal_lines l JOIN gl_accounts g ON g.id = l.account_id WHERE g.system_key = 'exchange_difference'"));
        Assert.Equal(LedgerResult.Success, await treasury.TransferAsync(a.Id, a.Finance, Move(dinar, bank, 490_000), None));

        // Refused: one account, different amounts in one currency, a day to come, no open month, no rate, an account of another company.
        foreach (var bad in new[] { Move(bank, bank, 5), Move(dinar, bank, 5, 6), Move(dinar, bank, 5, day: Today.AddDays(1)), Move(dinar, bank, 0), Move(dinar, bank, 0.0001m), Move(dinar, Guid.NewGuid(), 5) })
            Assert.Equal(LedgerResult.InvalidData, await treasury.TransferAsync(a.Id, a.Finance, bad, None));
        Assert.Equal(LedgerResult.PeriodNotOpen, await treasury.TransferAsync(a.Id, a.Finance, Move(dinar, bank, 5, day: new DateOnly(2026, 12, 1)), None));
        Assert.Equal(LedgerResult.NoExchangeRate, await treasury.TransferAsync(a.Id, a.Finance, Move(dollar, bank, 5, 7500, new DateOnly(2027, 1, 1)), None));
        Assert.Equal(LedgerResult.InvalidData, await treasury.TransferAsync(b.Id, b.Finance, Move(dinar, bank, 5), None));

        // Back once, with the same numbers; neither of the two changes afterwards.
        var back = new ReverseTransferRequest(Guid.NewGuid(), Today, "Wrong box");
        foreach (var _ in new[] { 1, 2 }) Assert.Equal(LedgerResult.Success, await treasury.ReverseTransferAsync(a.Id, a.Finance, exchange.Id, back, None));
        Assert.Equal(LedgerResult.AlreadyReversed, await treasury.ReverseTransferAsync(a.Id, a.Finance, exchange.Id, back with { Id = Guid.NewGuid() }, None));
        Assert.Equal(LedgerResult.InvalidData, await treasury.ReverseTransferAsync(a.Id, a.Finance, back.Id, back with { Id = Guid.NewGuid() }, None));
        Assert.Equal((0m, 0m), ((await Account(dollar)).Balance, (await Account(dollar)).BaseBalance));
        var (_, transfers) = await treasury.ListTransfersAsync(a.Id, a.Manager, null, null, None);
        Assert.Equal(["TR-2027-00003", "TR-2027-00002", "TR-2027-00001"], transfers.Select(t => t.Number));
        Assert.Equal((exchange.Id, back.Id), (transfers[0].ReversesId!.Value, transfers[2].ReversedById!.Value));
        foreach (var sql in new[] { "UPDATE money_transfers SET amount_in = 1", "DELETE FROM money_transfers" })
            Assert.Equal(PostgresErrorCodes.RestrictViolation, (await Assert.ThrowsAsync<PostgresException>(() => db.SqlAsync(a.Id.Value, sql))).SqlState);

        // The account of a payment method has its currency; an account that is used or not empty stays in use.
        Assert.Equal(LedgerResult.InvalidData, await treasury.SetDefaultAsync(a.Id, a.Finance, new SetMoneyDefaultRequest("cash", "IQD", dollar), None));
        Assert.Equal(LedgerResult.Success, await treasury.SetDefaultAsync(a.Id, a.Finance, new SetMoneyDefaultRequest("cash", "USD", dollar), None));
        Assert.Equal(LedgerResult.InUse, await treasury.UpdateAccountAsync(a.Id, a.Finance, dollar, new UpdateMoneyAccountRequest("Dollar box", null, null, false), None));
        Assert.Equal(LedgerResult.InUse, await treasury.UpdateAccountAsync(a.Id, a.Finance, bank, new UpdateMoneyAccountRequest("Bank", null, null, false), None));
        Assert.Equal(LedgerResult.Success, await treasury.SetDefaultAsync(a.Id, a.Finance, new SetMoneyDefaultRequest("cash", "USD", null), None));
        Assert.Equal(LedgerResult.Success, await treasury.UpdateAccountAsync(a.Id, a.Finance, dollar, new UpdateMoneyAccountRequest("Old dollar box", null, null, false), None));
        Assert.Equal(("Old dollar box", false), (await ledger.ListAccountsAsync(a.Id, a.Finance, None)).Rows.Where(x => x.Code == "1102").Select(x => (x.Name, x.IsActive)).Single());
        Assert.Equal(LedgerResult.InvalidData, await treasury.TransferAsync(a.Id, a.Finance, Move(dollar, dinar, 1, 1500), None));

        // Only the finance manager writes; the sales manager sees nothing; another company sees nothing.
        Assert.Equal(LedgerResult.Forbidden, await treasury.TransferAsync(a.Id, a.Manager, Move(dinar, bank, 5), None));
        Assert.Equal(LedgerResult.Forbidden, await treasury.SetDefaultAsync(a.Id, a.Manager, new SetMoneyDefaultRequest("cash", "USD", null), None));
        Assert.Equal(LedgerResult.Forbidden, (await treasury.ListAccountsAsync(a.Id, a.Sales, None)).Result);
        Assert.Empty((await treasury.ListAccountsAsync(b.Id, b.Finance, None)).Rows);
        foreach (var table in new[] { "money_accounts", "money_transfers", "money_account_defaults" }) Assert.Equal(0L, await db.SqlAsync(b.Id.Value, $"SELECT count(*) FROM {table}"));
    }
}
