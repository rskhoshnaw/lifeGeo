using LifeDrop.Application.Accounting;
using LifeDrop.Application.Orders;
using LifeDrop.Application.Payments;
using LifeDrop.Application.Transfers;
using LifeDrop.Domain.Common;
using LifeDrop.Infrastructure.Accounting;
using LifeDrop.Infrastructure.Roles;
using Npgsql;
using Xunit;

namespace LifeDrop.Database.Tests;

// Plan step 5.160: the accounting is started in the middle of the work; from then on the books say the same as the lists of the program.
public class OpeningTests
{
    private static readonly CancellationToken None = CancellationToken.None;
    private static Opening Books(ErpShop shop) => new(new PostgresOpeningStore(shop.App), new PostgresPermissionStore(shop.App), new PostgresWorkApprovalStore(shop.App));
    private static readonly OpeningRequest Nothing = new(null);

    // Work of every kind that is not finished: an invoice, goods with the driver, a transfer on the road, money with a sales person, goods without a bill, a supplier we owe.
    private static async Task<(Guid Invoiced, Guid OnTheWay, Guid Transfer, Guid Payment, Guid Failed)> HalfDoneAsync(ErpShop shop)
    {
        var (a, goods) = (shop.A, shop.Goods);
        await shop.BuyAsync("USD", (goods.B, 40, 1, 2));
        Assert.Equal(LedgerResult.Success, await shop.Owing.SetOpeningAsync(a.Id, a.Finance, shop.Supplier, new SupplierOpeningRequest("USD", 120), None));
        Assert.Equal(LedgerResult.Success, await shop.Owing.SetOpeningAsync(a.Id, a.Finance, shop.Supplier, new SupplierOpeningRequest("USD", 100), None));   // corrected: only the difference is written
        Assert.Equal((2L, 100m), (await shop.SqlAsync("SELECT count(*) FROM supplier_ledger"), await shop.SqlAsync("SELECT sum(amount) FROM supplier_ledger")));
        var done = await shop.SellAsync(goods.B, 2, 5000);
        Assert.Equal(OrderResult.Success, await shop.DeliverAsync(done, 2));
        var invoiced = await shop.SellAsync(goods.B, 3, 5000, onTheWay: false);
        var (onTheWay, failed) = (await shop.SellAsync(goods.B, 4, 5000, bonus: 1), await shop.SellAsync(goods.B, 1, 5000));
        var (result, transfer) = await shop.Transfers.CreateAsync(a.Id, goods.Worker, new NewTransfer(goods.Main, goods.Branch, Guid.NewGuid(), null, [new NewTransferLine(goods.B, 5, "sellable")]), null, None);
        Assert.Equal(TransferResult.Success, result);
        var payment = await shop.PayAsync(700);
        Assert.Equal(PaymentResult.Success, await shop.Payments.ConfirmAsync(a.Id, a.Finance, await shop.PayAsync(4000), None));
        return (invoiced, onTheWay, transfer!.Id, payment, failed);
    }

    [Fact]
    public async Task Start_BringsInWhatIsHalfDoneAndTheWorkGoesOn()
    {
        await using var shop = await ErpShop.OpenAsync(started: false);
        var (a, goods, books) = (shop.A, shop.Goods, Books(shop));
        var open = await HalfDoneAsync(shop);
        Assert.Equal(0L, await shop.EntriesAsync());
        var before = await shop.SqlAsync("SELECT string_agg(customer_id || currency || total, ',') FROM (SELECT customer_id, currency, sum(amount) AS total FROM customer_ledger GROUP BY 1, 2 ORDER BY 1, 2) x");

        var box = (await shop.Money.ListAccountsAsync(a.Id, a.Finance, None)).Rows.Single(x => x.Name == "Box").Id;
        var counted = new OpeningRequest([new MoneyBalanceRequest(box, 25000)]);
        var (result, report) = await books.PreviewAsync(a.Id, a.Finance, counted, None);
        Assert.Equal((LedgerResult.Success, 1500m), (result, report!.Rate));
        Assert.DoesNotContain(report.Problems, p => p.Blocking);
        Assert.Equal("Dollars", report.Problems.Single(p => p.Key == "money_not_counted").Detail);
        // 41 came for 3000 each, 40 of them sound; 8 sold or with the driver, 5 on the road.
        decimal Line(string key) => report.Lines.Where(l => l.SystemKey == key).Sum(l => l.Base);
        Assert.Equal((81000m, 18000m, 15000m, -123000m, -150000m, 700m), (Line("inventory"), Line("stock_with_driver"), Line("stock_in_transit"), Line("received_not_billed"), Line("payable"), Line("cash_with_reps")));
        Assert.Equal((45300m, -40000m), (Line("receivable"), Line("undelivered_sales")));
        Assert.Equal(25000m, report.Lines.Single(l => l.AccountId != Guid.Empty && l.SystemKey is null).Base);
        Assert.Equal(report.Lines.Sum(l => l.Base), report.Capital);
        Assert.Equal(0L, await shop.SqlAsync("SELECT count(*) FROM journal_entries"));   // it only tells

        Assert.Equal(LedgerResult.Success, await books.StartAsync(a.Id, a.Finance, counted, None));
        Assert.Equal(1L, await shop.SqlAsync("SELECT count(*) FROM journal_entries WHERE kind = 'opening'"));
        Assert.Equal(-report.Capital, await shop.GlAsync("capital"));
        await shop.ReconcileAsync();
        Assert.Equal(25000m, await shop.CashAsync("Box"));
        Assert.Equal(before, await shop.SqlAsync("SELECT string_agg(customer_id || currency || total, ',') FROM (SELECT customer_id, currency, sum(amount) AS total FROM customer_ledger GROUP BY 1, 2 ORDER BY 1, 2) x"));   // nobody's balance moved
        Assert.Equal(LedgerResult.WrongState, await books.StartAsync(a.Id, a.Finance, counted, None));

        // Everything that was half done is finished after the start.
        Assert.Equal(OrderResult.Success, await shop.DeliverAsync(open.OnTheWay, 4));
        Assert.Equal(OrderResult.Success, await shop.Orders.FailDeliveryAsync(a.Id, shop.Driver, open.Failed, "Closed", null, None));
        await shop.SendAsync(open.Invoiced, 3);
        Assert.Equal(OrderResult.Success, await shop.DeliverAsync(open.Invoiced, 3));
        Assert.Equal(TransferResult.Success, await shop.Transfers.ReceiveAsync(a.Id, a.Manager, open.Transfer, null, new Dictionary<int, decimal>(), null, None));
        Assert.Equal(PaymentResult.Success, await shop.Payments.ConfirmAsync(a.Id, a.Finance, open.Payment, None));
        Assert.Equal((-35000m, 0m, 0m, 0m, 0m), (await shop.GlAsync("sales"), await shop.GlAsync("undelivered_sales"), await shop.GlAsync("stock_with_driver"), await shop.GlAsync("stock_in_transit"), await shop.GlAsync("cash_with_reps")));
        // A payment from before the start is taken back: out of the box it was counted in.
        var old = (Guid)(await shop.SqlAsync("SELECT id FROM payments WHERE amount = 4000"))!;
        Assert.Equal(PaymentResult.Success, await shop.Payments.VoidAsync(a.Id, a.Finance, old, "Mistake", true, None));
        Assert.Equal(25000m + 700m - 4000m, await shop.CashAsync("Box"));
        await shop.ReconcileAsync();
        var integrity = (await books.IntegrityAsync(a.Id, a.Manager, None)).Report!;
        Assert.True(integrity is { Started: true, Agrees: true });
        Assert.All(integrity.Rows, r => Assert.Equal(0m, r.Difference));
        Assert.Equal(["started"], integrity.History.Select(h => h.Action));
    }

    [Fact]
    public async Task StoppedAndStartedAgain_NothingIsMissing()
    {
        await using var shop = await ErpShop.OpenAsync(started: false);
        var (a, books) = (shop.A, Books(shop));
        var open = await HalfDoneAsync(shop);
        Assert.Equal(LedgerResult.Success, await books.StartAsync(a.Id, a.Finance, Nothing, None));
        await shop.PayAsync(300);
        Assert.Equal(LedgerResult.InvalidData, await books.StopAsync(a.Id, a.Finance, new StopAccountingRequest(" "), None));
        Assert.Equal(LedgerResult.Success, await books.StopAsync(a.Id, a.Finance, new StopAccountingRequest("Something is wrong"), None));
        Assert.Equal(LedgerResult.WrongState, await books.StopAsync(a.Id, a.Finance, new StopAccountingRequest("Again"), None));
        var entries = await shop.EntriesAsync();
        Assert.Equal(OrderResult.Success, await shop.DeliverAsync(open.OnTheWay, 3));
        await shop.BuyAsync("IQD", (shop.Goods.C, 5, 0, 70));
        Assert.Equal(entries, await shop.EntriesAsync());
        var report = (await books.IntegrityAsync(a.Id, a.Finance, None)).Report!;
        Assert.Equal((false, false), (report.Started, report.Agrees));
        Assert.NotEqual(0m, report.Rows.Single(r => r.SystemKey == "undelivered_sales").Difference);

        Assert.Equal(LedgerResult.Success, await books.StartAsync(a.Id, a.Finance, Nothing, None));
        await shop.ReconcileAsync();
        Assert.Equal(["started", "stopped", "started"], (await books.IntegrityAsync(a.Id, a.Finance, None)).Report!.History.Select(h => h.Action));
    }

    [Fact]
    public async Task Start_IsRefusedWhileSomethingIsMissingAndForOthers()
    {
        await using var shop = await ErpShop.OpenAsync(started: false);
        var (a, books) = (shop.A, Books(shop));
        await shop.PayAsync(100, method: "fib");
        async Task<string[]> Blocking() => (await books.PreviewAsync(a.Id, a.Finance, Nothing, None)).Report!.Problems.Where(p => p.Blocking).Select(p => $"{p.Key}:{p.Detail}").ToArray();
        Assert.Equal(["no_account_for_method:fib IQD"], await Blocking());
        Assert.Equal(LedgerResult.InvalidData, await books.StartAsync(a.Id, a.Finance, Nothing, None));
        await shop.SqlAsync("INSERT INTO money_account_defaults (tenant_id, company_id, method, currency, account_id) SELECT tenant_id, company_id, 'fib', currency, id FROM money_accounts WHERE name = 'Box'");
        Assert.Empty(await Blocking());

        // Only the finance manager starts and stops; the company manager reads; another company sees nothing of it.
        foreach (var user in new[] { a.Manager, a.Sales })
        {
            Assert.Equal(LedgerResult.Forbidden, await books.StartAsync(a.Id, user, Nothing, None));
            Assert.Equal(LedgerResult.Forbidden, await books.StopAsync(a.Id, user, new StopAccountingRequest("No"), None));
            Assert.Equal(LedgerResult.Forbidden, (await books.PreviewAsync(a.Id, user, Nothing, None)).Result);
        }
        Assert.Equal((LedgerResult.Success, LedgerResult.Forbidden), ((await books.IntegrityAsync(a.Id, a.Manager, None)).Result, (await books.IntegrityAsync(a.Id, a.Sales, None)).Result));
        Assert.Equal(LedgerResult.Forbidden, await shop.Owing.SetOpeningAsync(a.Id, a.Manager, shop.Supplier, new SupplierOpeningRequest("IQD", 5), None));
        Assert.Equal(LedgerResult.NotFound, await shop.Owing.SetOpeningAsync(shop.B.Id, shop.B.Finance, shop.Supplier, new SupplierOpeningRequest("IQD", 5), None));
        // An account of nobody, twice the same account.
        Assert.Equal(LedgerResult.InvalidData, await books.StartAsync(a.Id, a.Finance, new OpeningRequest([new MoneyBalanceRequest(Guid.NewGuid(), 5)]), None));
        var box = (Guid)(await shop.SqlAsync("SELECT id FROM money_accounts WHERE name = 'Box'"))!;
        Assert.Equal(LedgerResult.InvalidData, await books.StartAsync(a.Id, a.Finance, new OpeningRequest([new MoneyBalanceRequest(box, 5), new MoneyBalanceRequest(box, 6)]), None));
        Assert.Equal(0L, await shop.SqlAsync("SELECT count(*) FROM accounting_starts"));

        Assert.Equal(LedgerResult.Success, await books.StartAsync(a.Id, a.Finance, Nothing, None));
        Assert.Equal(0L, await shop.Db.SqlAsync(shop.B.Id.Value, "SELECT count(*) FROM accounting_starts"));
        foreach (var sql in new[] { "UPDATE accounting_starts SET action = 'stopped'", "DELETE FROM accounting_starts" }) Assert.Equal("23001", (await Assert.ThrowsAsync<PostgresException>(() => shop.SqlAsync(sql))).SqlState);
        // Without a rate nothing starts.
        await using var other = await ErpShop.OpenAsync(started: false);
        await other.SqlAsync("ALTER TABLE exchange_rates DISABLE TRIGGER USER; DELETE FROM exchange_rates");
        Assert.Contains((await Books(other).PreviewAsync(other.A.Id, other.A.Finance, Nothing, None)).Report!.Problems, p => p is { Key: "no_rate", Blocking: true });
        Assert.Equal(LedgerResult.InvalidData, await Books(other).StartAsync(other.A.Id, other.A.Finance, Nothing, None));
    }

    // Started in the middle of a busy moment: what was being saved is in the opening entry or has its own, never both and never neither.
    [Fact]
    public async Task Start_InTheMiddleOfTheWorkLosesNothing()
    {
        await using var shop = await ErpShop.OpenAsync(started: false);
        var (a, books) = (shop.A, Books(shop));
        await shop.BuyAsync("IQD", (shop.Goods.B, 100, 0, 100));
        var orders = new List<Guid>();
        for (var i = 0; i < 6; i++) orders.Add(await shop.SellAsync(shop.Goods.B, 5, 300));
        var work = orders.Select(o => (Task)shop.DeliverAsync(o, 4)).Concat(Enumerable.Range(0, 12).Select(_ => (Task)shop.PayAsync(10))).ToList();
        work.Insert(6, books.StartAsync(a.Id, a.Finance, Nothing, None));
        await Task.WhenAll(work);
        Assert.Equal(LedgerResult.Success, await (Task<LedgerResult>)work[6]);
        await shop.ReconcileAsync();
    }

    // A payment of a method without an account waits with the person; choosing the account later moves it.
    [Fact]
    public async Task WaitingPayments_GoToTheAccountWhenOneIsChosen()
    {
        await using var shop = await ErpShop.OpenAsync();
        var a = shop.A;
        await shop.PayAsync(80, "confirmed", method: "fastpay");
        Assert.Equal(PaymentResult.Success, await shop.Payments.ConfirmAsync(a.Id, a.Finance, await shop.PayAsync(20, method: "fastpay"), None));
        await shop.PayAsync(5, method: "fastpay");
        var report = (await Books(shop).IntegrityAsync(a.Id, a.Finance, None)).Report!;
        Assert.Equal((true, 2L, 100m), (report.Agrees, report.Notes.Single(n => n.Key == "payments_without_account").Count, report.Notes.Single(n => n.Key == "payments_without_account").Amount));
        var box = (await shop.Money.ListAccountsAsync(a.Id, a.Finance, None)).Rows.Single(x => x.Name == "Box").Id;
        foreach (var _ in new[] { 1, 2 }) Assert.Equal(LedgerResult.Success, await shop.Money.SetDefaultAsync(a.Id, a.Finance, new SetMoneyDefaultRequest("fastpay", "IQD", box), None));
        Assert.Equal((100m, 5m), (await shop.CashAsync("Box"), await shop.GlAsync("cash_with_reps")));
        Assert.DoesNotContain((await Books(shop).IntegrityAsync(a.Id, a.Finance, None)).Report!.Notes, n => n.Key == "payments_without_account");
        await shop.ReconcileAsync();
    }
}
