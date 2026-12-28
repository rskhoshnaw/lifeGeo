using LifeDrop.Application.Accounting;
using LifeDrop.Infrastructure.Accounting;
using LifeDrop.Infrastructure.Roles;
using Npgsql;
using Xunit;

namespace LifeDrop.Database.Tests;

// Plan step 5.161: expenses, and a money account beside the statement of the bank.
public class ExpenseTests
{
    private static readonly CancellationToken None = CancellationToken.None;
    private static DateOnly Today => ErpShop.Today;

    private static async Task<(Expenses Service, Guid Box, Guid Dollars, Guid Rent)> SetAsync(ErpShop shop) =>
        (new Expenses(new PostgresExpenseStore(shop.App), new PostgresPermissionStore(shop.App), TimeProvider.System), (Guid)(await shop.SqlAsync("SELECT id FROM money_accounts WHERE name = 'Box'"))!,
            (Guid)(await shop.SqlAsync("SELECT id FROM money_accounts WHERE name = 'Dollars'"))!, (Guid)(await shop.SqlAsync("SELECT id FROM gl_accounts WHERE system_key = 'rent'"))!);

    [Fact]
    public async Task Expense_IsWrittenOnceAndTakenBackOnce()
    {
        await using var shop = await ErpShop.OpenAsync(started: false);   // works before the accounting is started
        var a = shop.A;
        var (expenses, box, dollars, rent) = await SetAsync(shop);
        Assert.Equal(LedgerResult.PeriodNotOpen, await expenses.PostAsync(a.Id, a.Finance, new ExpenseRequest(Guid.NewGuid(), Today, rent, box, 1, null, null), None));
        await shop.SqlAsync($"SELECT ensure_fiscal_year('{a.Id.Value}', id, '{Today:yyyy-MM-dd}')::text FROM companies");
        var request = new ExpenseRequest(Guid.NewGuid(), Today, rent, box, 250_000, " R-7 ", "Office");
        Assert.All(await Task.WhenAll(Enumerable.Range(0, 6).Select(_ => expenses.PostAsync(a.Id, a.Finance, request, None))), r => Assert.Equal(LedgerResult.Success, r));
        Assert.Equal(LedgerResult.Success, await expenses.PostAsync(a.Id, a.Finance, new ExpenseRequest(Guid.NewGuid(), Today, rent, dollars, 20.5m, null, null), None));
        Assert.Equal((-250_000m, -20.5m, 250_000m), (await shop.CashAsync("Box"), await shop.CashAsync("Dollars"), await shop.GlAsync("rent")));
        var rows = (await expenses.ListAsync(a.Id, a.Manager, Today, Today, rent, null, null, None)).Rows!;
        Assert.Equal([$"EX-{Today.Year}-00002", $"EX-{Today.Year}-00001"], rows.Select(r => r.Number));
        Assert.Equal(("rent", "Box", "IQD", "R-7", "Office"), (rows[1].AccountSystemKey, rows[1].PaidFrom, rows[1].Currency, rows[1].ReceiptNumber, rows[1].Note));
        Assert.Single((await expenses.ListAsync(a.Id, a.Manager, null, null, null, rows[0].Seq, 10, None)).Rows!);
        Assert.Empty((await expenses.ListAsync(a.Id, a.Manager, null, Today.AddDays(-1), null, null, null, None)).Rows!);

        // Refused: a sales account, no such box, nothing, a day to come, no open month, the wrong person, another company.
        var sales = (Guid)(await shop.SqlAsync("SELECT id FROM gl_accounts WHERE system_key = 'sales'"))!;
        foreach (var bad in new[] { request with { AccountId = sales }, request with { MoneyAccountId = Guid.NewGuid() }, request with { Amount = 0 }, request with { Amount = 0.0001m }, request with { Date = Today.AddDays(1) } })
            Assert.Equal(LedgerResult.InvalidData, await expenses.PostAsync(a.Id, a.Finance, bad with { Id = Guid.NewGuid() }, None));
        Assert.Equal(LedgerResult.PeriodNotOpen, await expenses.PostAsync(a.Id, a.Finance, request with { Id = Guid.NewGuid(), Date = Today.AddYears(-3) }, None));
        Assert.Equal((LedgerResult.Forbidden, LedgerResult.Forbidden), (await expenses.PostAsync(a.Id, a.Manager, request, None), (await expenses.ListAsync(a.Id, a.Sales, null, null, null, null, null, None)).Result));
        Assert.Equal(LedgerResult.InvalidData, await expenses.PostAsync(shop.B.Id, shop.B.Finance, request with { Id = Guid.NewGuid() }, None));
        Assert.Empty((await expenses.ListAsync(shop.B.Id, shop.B.Finance, null, null, null, null, null, None)).Rows!);

        var back = new ReverseTransferRequest(Guid.NewGuid(), Today, "Typed twice");
        foreach (var _ in new[] { 1, 2 }) Assert.Equal(LedgerResult.Success, await expenses.ReverseAsync(a.Id, a.Finance, request.Id, back, None));
        Assert.Equal(LedgerResult.AlreadyReversed, await expenses.ReverseAsync(a.Id, a.Finance, request.Id, back with { Id = Guid.NewGuid() }, None));
        Assert.Equal(LedgerResult.InvalidData, await expenses.ReverseAsync(a.Id, a.Finance, back.Id, back with { Id = Guid.NewGuid() }, None));
        Assert.Equal(LedgerResult.NotFound, await expenses.ReverseAsync(a.Id, a.Finance, Guid.NewGuid(), back with { Id = Guid.NewGuid() }, None));
        Assert.Equal((0m, 0m), (await shop.CashAsync("Box"), await shop.GlAsync("rent")));
        var journal = (await new GeneralLedger(new PostgresGeneralLedgerStore(shop.App), new PostgresPermissionStore(shop.App), TimeProvider.System).ListEntriesAsync(a.Id, a.Finance, null, null, null, null, null, None)).Rows;
        Assert.Equal(["expense_taken_back", "expense", "expense"], journal.Select(j => j.Event));
        foreach (var sql in new[] { "UPDATE expenses SET amount = 1", "DELETE FROM expenses" }) Assert.Equal("23001", (await Assert.ThrowsAsync<PostgresException>(() => shop.SqlAsync(sql))).SqlState);
    }

    [Fact]
    public async Task Statement_IsSavedOnlyWhenItAgreesAndItsLinesAreUsedOnce()
    {
        await using var shop = await ErpShop.OpenAsync();
        var a = shop.A;
        var (expenses, box, _, rent) = await SetAsync(shop);
        foreach (var amount in new[] { 1000m, 300m }) await shop.PayAsync(amount, "confirmed");
        Assert.Equal(LedgerResult.Success, await expenses.PostAsync(a.Id, a.Finance, new ExpenseRequest(Guid.NewGuid(), Today, rent, box, 50, null, "Fee"), None));
        async Task<OpenStatementDto> Open() => (await expenses.OpenLinesAsync(a.Id, a.Finance, box, Today, None)).Statement!;
        var open = await Open();
        Assert.Equal((0m, 1250m), (open.LastBalance, open.BooksBalance));
        Assert.Equal([1000m, 300m, -50m], open.Lines.Select(l => l.Amount));
        Assert.Equal(["payment", "payment", "expense"], open.Lines.Select(l => l.Event));
        ReconciliationRequest Of(decimal balance, params StatementLineDto[] lines) => new(Guid.NewGuid(), box, Today, balance, "December", lines.Select(l => new ReconciledLineRequest(l.EntryId, l.LineNo)).ToArray());

        Assert.Equal(LedgerResult.NotBalanced, await expenses.ReconcileAsync(a.Id, a.Finance, Of(1000, open.Lines[0], open.Lines[2]), None));
        Assert.Equal(LedgerResult.InvalidData, await expenses.ReconcileAsync(a.Id, a.Finance, Of(2000, open.Lines[0], open.Lines[0]), None));
        Assert.Equal(LedgerResult.Forbidden, await expenses.ReconcileAsync(a.Id, a.Manager, Of(950, open.Lines[0], open.Lines[2]), None));
        Assert.Equal(LedgerResult.InvalidData, await expenses.ReconcileAsync(shop.B.Id, shop.B.Finance, Of(950, open.Lines[0], open.Lines[2]), None));
        var first = Of(950, open.Lines[0], open.Lines[2]);
        Assert.All(await Task.WhenAll(Enumerable.Range(0, 5).Select(_ => expenses.ReconcileAsync(a.Id, a.Finance, first, None))), r => Assert.Equal(LedgerResult.Success, r));
        Assert.Equal((950m, 300m), ((await Open()).LastBalance, Assert.Single((await Open()).Lines).Amount));
        Assert.Equal(LedgerResult.InvalidData, await expenses.ReconcileAsync(a.Id, a.Finance, Of(1950, open.Lines[0]), None));   // it was on a statement before
        Assert.Equal(LedgerResult.InvalidData, await expenses.ReconcileAsync(a.Id, a.Finance, Of(1250, open.Lines[1]) with { Date = Today.AddDays(-1) }, None));
        var second = Of(1250, open.Lines[1]);
        Assert.Equal(LedgerResult.Success, await expenses.ReconcileAsync(a.Id, a.Finance, second, None));

        var list = (await expenses.ListReconciliationsAsync(a.Id, a.Manager, None)).Rows!;
        Assert.Equal([(1250m, 1, true), (950m, 2, false)], list.Select(r => (r.Balance, r.Lines, r.MayCancel)));
        Assert.Equal([1000m, -50m], (await expenses.ReconciledLinesAsync(a.Id, a.Manager, first.Id, None)).Rows!.Select(l => l.Amount));
        Assert.Empty((await expenses.ReconciledLinesAsync(shop.B.Id, shop.B.Finance, first.Id, None)).Rows!);

        var why = new CancelReconciliationRequest("Wrong paper");
        Assert.Equal(LedgerResult.InUse, await expenses.CancelAsync(a.Id, a.Finance, first.Id, why, None));   // a later one stands on it
        Assert.Equal((LedgerResult.Forbidden, LedgerResult.InvalidData, LedgerResult.NotFound), (await expenses.CancelAsync(a.Id, a.Manager, second.Id, why, None), await expenses.CancelAsync(a.Id, a.Finance, second.Id, null, None), await expenses.CancelAsync(shop.B.Id, shop.B.Finance, second.Id, why, None)));
        Assert.Equal(LedgerResult.Success, await expenses.CancelAsync(a.Id, a.Finance, second.Id, why, None));
        Assert.Equal(LedgerResult.AlreadyReversed, await expenses.CancelAsync(a.Id, a.Finance, second.Id, why, None));
        Assert.Equal(950m, (await Open()).LastBalance);
        Assert.Equal(LedgerResult.Success, await expenses.ReconcileAsync(a.Id, a.Finance, Of(1250, open.Lines[1]), None));   // its line is open again
        foreach (var sql in new[] { "UPDATE bank_reconciliations SET statement_balance = 1", "DELETE FROM bank_reconciliations", "DELETE FROM bank_reconciliation_lines", "UPDATE bank_reconciliations SET cancelled_at = NULL, cancelled_by = NULL, cancel_reason = NULL" })
            Assert.Equal("23001", (await Assert.ThrowsAsync<PostgresException>(() => shop.SqlAsync(sql))).SqlState);
    }
}
