using LifeDrop.Application.Accounting;
using LifeDrop.Application.Orders;
using LifeDrop.Application.Payments;
using LifeDrop.Application.Returns;
using LifeDrop.Application.Transfers;
using LifeDrop.Domain.Common;
using LifeDrop.Infrastructure.Accounting;
using LifeDrop.Infrastructure.Orders;
using LifeDrop.Infrastructure.Payments;
using LifeDrop.Infrastructure.Returns;
using LifeDrop.Infrastructure.Roles;
using LifeDrop.Infrastructure.Transfers;
using Npgsql;
using Xunit;

namespace LifeDrop.Database.Tests;

// Plan steps 5.158-5.159: orders, payments, returns, goods and purchases write their own journal entries, once each, and only after the accounting was started.
// The work itself is done by the stores the API uses, as the restricted role of the API; the entries are dated by the database, so these tests live on the day they run.
public class AutoPostingTests
{
    private static readonly CancellationToken None = CancellationToken.None;
    private static DateOnly Today => ErpShop.Today;

    // The same work with the accounting off and on. Off: no entry, and everything the program knew before is the same.
    [Fact]
    public async Task Off_NothingIsWrittenAndTheWorkIsTheSame()
    {
        async Task<string> WorkAsync(bool started)
        {
            await using var shop = await ErpShop.OpenAsync(started);
            await shop.BuyAsync("IQD", (shop.Goods.B, 20, 1, 100));
            var order = await shop.SellAsync(shop.Goods.B, 5, 250, bonus: 1);
            Assert.Equal(OrderResult.Success, await shop.DeliverAsync(order, 4));
            var payment = await shop.PayAsync(600);
            Assert.Equal(PaymentResult.Success, await shop.Payments.ConfirmAsync(shop.A.Id, shop.A.Finance, payment, None));
            await shop.GiveBackAsync(order, shop.Goods.B, 1, 250, "warehouse");
            await shop.GiveBackAsync(order, shop.Goods.B, 1, 250, "damaged");
            Assert.Equal(started, await shop.EntriesAsync() > 0);
            Assert.Equal(started, (long)(await shop.SqlAsync("SELECT count(*) FROM gl_postings"))! > 0);
            return (string)(await shop.SqlAsync("""
                SELECT concat_ws(' ', (SELECT string_agg(entry_kind || amount, ',' ORDER BY amount, entry_kind) FROM customer_ledger), (SELECT string_agg(status, ',') FROM orders), (SELECT string_agg(status, ',') FROM payments),
                    (SELECT string_agg(kind || quantity, ',' ORDER BY kind, quantity) FROM stock_movements), (SELECT string_agg(quantity || ':' || value, ',' ORDER BY product_id) FROM product_costs))
                """))!;
        }
        Assert.Equal(await WorkAsync(false), await WorkAsync(true));
    }

    [Fact]
    public async Task Sale_BecomesProfitOnTheDayOfDelivery()
    {
        await using var shop = await ErpShop.OpenAsync();
        var b = shop.Goods.B;
        await shop.BuyAsync("IQD", (b, 20, 0, 100));
        Assert.Equal((2000m, -2000m), (await shop.GlAsync("inventory"), await shop.GlAsync("received_not_billed")));

        var order = await shop.SellAsync(b, 5, 250, bonus: 1);
        // On the way: owed by the customer, but no sale and no cost yet.
        Assert.Equal((1250m, -1250m, 0m), (await shop.GlAsync("receivable"), await shop.GlAsync("undelivered_sales"), await shop.GlAsync("sales")));
        Assert.Equal((1400m, 600m, 0m), (await shop.GlAsync("inventory"), await shop.GlAsync("stock_with_driver"), await shop.GlAsync("cost_of_goods")));
        await shop.ReconcileAsync();

        Assert.Equal(OrderResult.Success, await shop.DeliverAsync(order, 4));   // one box comes back
        Assert.Equal((1000m, 0m, -1000m), (await shop.GlAsync("receivable"), await shop.GlAsync("undelivered_sales"), await shop.GlAsync("sales")));
        Assert.Equal((1500m, 0m, 400m, 100m), (await shop.GlAsync("inventory"), await shop.GlAsync("stock_with_driver"), await shop.GlAsync("cost_of_goods"), await shop.GlAsync("bonus_cost")));

        // One comes back sound, one broken: less sold, less cost, and one loss.
        await shop.GiveBackAsync(order, b, 1, 250, "warehouse");
        await shop.GiveBackAsync(order, b, 1, 250, "damaged");
        Assert.Equal((500m, 500m, 1600m, 200m, 100m), (await shop.GlAsync("receivable"), await shop.GlAsync("sales_returns"), await shop.GlAsync("inventory"), await shop.GlAsync("cost_of_goods"), await shop.GlAsync("stock_loss")));

        // A delivery that failed leaves nothing behind.
        var failed = await shop.SellAsync(b, 2, 250, bonus: 1);
        Assert.Equal(OrderResult.Success, await shop.Orders.FailDeliveryAsync(shop.A.Id, shop.Driver, failed, "Closed", null, None));
        Assert.Equal((500m, 0m, -1000m, 1600m, 0m, 200m), (await shop.GlAsync("receivable"), await shop.GlAsync("undelivered_sales"), await shop.GlAsync("sales"), await shop.GlAsync("inventory"), await shop.GlAsync("stock_with_driver"), await shop.GlAsync("cost_of_goods")));

        // In dollars, with the rate of the day; and an order that is cancelled after its invoice.
        await shop.SqlAsync($"UPDATE products SET currency = 'USD' WHERE id = '{shop.Goods.C}'");
        var dollars = await shop.SellAsync(shop.Goods.C, 2, 3, currency: "USD", onTheWay: false);
        Assert.Equal((6m, -6m), (await shop.GlAsync("receivable", "USD"), await shop.GlAsync("undelivered_sales", "USD")));
        Assert.Equal(9000m, await shop.SqlAsync("SELECT debit FROM journal_lines WHERE currency = 'USD' AND debit > 0"));
        Assert.Equal(OrderResult.Success, await shop.Orders.CancelAsync(shop.A.Id, shop.A.Sales, dollars, new LifeDrop.Application.Roles.AccessScope(LifeDrop.Application.Roles.DataScope.Tenant, shop.A.Sales, null), true, "Mistake", None));
        Assert.Equal((0m, 0m), (await shop.GlAsync("receivable", "USD"), await shop.GlAsync("undelivered_sales", "USD")));
        await shop.ReconcileAsync();
    }

    [Fact]
    public async Task Payments_GoFromThePersonToTheBoxOnceAndBack()
    {
        await using var shop = await ErpShop.OpenAsync();
        var payment = await shop.PayAsync(700);
        Assert.Equal((-700m, 700m), (await shop.GlAsync("receivable"), await shop.GlAsync("cash_with_reps")));
        Assert.Equal(shop.A.Sales.Value, await shop.SqlAsync("SELECT party_id FROM journal_lines l JOIN gl_accounts a ON a.id = l.account_id WHERE a.system_key = 'cash_with_reps'"));   // whose pocket

        // Ten confirmations at the same moment: one entry.
        var confirmed = await Task.WhenAll(Enumerable.Range(0, 10).Select(_ => shop.Payments.ConfirmAsync(shop.A.Id, shop.A.Finance, payment, None)));
        Assert.Single(confirmed, PaymentResult.Success);
        Assert.Equal((0m, 700m, 2L), (await shop.GlAsync("cash_with_reps"), await shop.CashAsync("Box"), await shop.EntriesAsync()));

        // Taken back: out of the box again, also when the default account was changed in between.
        await shop.SqlAsync("DELETE FROM money_account_defaults");
        Assert.Equal(PaymentResult.Success, await shop.Payments.VoidAsync(shop.A.Id, shop.A.Finance, payment, "Mistake", true, None));
        Assert.Equal((0m, 0m, 0m), (await shop.GlAsync("receivable"), await shop.GlAsync("cash_with_reps"), await shop.CashAsync("Box")));

        // Without an account for the method the money stays with the person; nothing is lost and nothing stops.
        var loose = await shop.PayAsync(50);
        Assert.Equal(PaymentResult.Success, await shop.Payments.ConfirmAsync(shop.A.Id, shop.A.Finance, loose, None));
        Assert.Equal((50m, -50m), (await shop.GlAsync("cash_with_reps"), await shop.GlAsync("receivable")));
        Assert.Equal(PaymentResult.Success, await shop.Payments.VoidAsync(shop.A.Id, shop.A.Finance, loose, "Mistake", true, None));
        Assert.Equal(0m, await shop.GlAsync("cash_with_reps"));

        // Confirmed at once (typed in the office), a refund, and a correction of the amount.
        var box = (await shop.Money.ListAccountsAsync(shop.A.Id, shop.A.Finance, None)).Rows.Single(x => x.Name == "Box");
        Assert.Equal(LedgerResult.Success, await shop.Money.SetDefaultAsync(shop.A.Id, shop.A.Finance, new SetMoneyDefaultRequest("cash", "IQD", box.Id), None));
        var typed = await shop.PayAsync(300, "confirmed");
        await shop.PayAsync(100, "confirmed", direction: "out");
        Assert.Equal((200m, -200m), (await shop.CashAsync("Box"), await shop.GlAsync("receivable")));
        Assert.Equal(PaymentResult.Success, (await shop.Payments.CorrectAsync(shop.A.Id, shop.A.Finance, typed, new NewPayment(shop.Customer, null, "cash", "IQD", 350, null, null, Guid.NewGuid()), "Typed wrong", None)).Result);
        Assert.Equal((250m, -250m, 0m), (await shop.CashAsync("Box"), await shop.GlAsync("receivable"), await shop.GlAsync("cash_with_reps")));
        await shop.ReconcileAsync();
    }

    [Fact]
    public async Task Purchases_AgreeWithTheSuppliersAndTheStock()
    {
        await using var shop = await ErpShop.OpenAsync();
        var (a, goods) = (shop.A, shop.Goods);
        // 10 good and 1 broken at 2 dollars = 3000 dinars a piece.
        var (receipt, lines) = await shop.BuyAsync("USD", (goods.B, 10, 1, 2));
        Assert.Equal((30000m, 3000m, -33000m), (await shop.GlAsync("inventory"), await shop.GlAsync("stock_loss"), await shop.GlAsync("received_not_billed")));
        await shop.ReconcileAsync();

        // Billed dearer, with freight, after 4 were sold: the part of the goods that are here goes to the stock, the rest to the cost.
        var order = await shop.SellAsync(goods.B, 4, 5000);
        Assert.Equal(OrderResult.Success, await shop.DeliverAsync(order, 4));
        var bill = new SupplierBillRequest(Guid.NewGuid(), shop.Supplier, "F-1", Today, null, "USD", null, [new BillLineRequest(lines[goods.B], 11, 2.2m)], [new LandedCostRequest("freight", receipt, 5.5m, null)]);
        foreach (var _ in new[] { 1, 2 }) Assert.Equal(LedgerResult.Success, await shop.Owing.PostBillAsync(a.Id, a.Finance, bill, None));
        Assert.Equal((-29.7m, 0m), (await shop.GlAsync("payable", "USD"), await shop.GlAsync("received_not_billed")));
        await shop.ReconcileAsync();

        // Paid from the dollar box; then a part in dinars at another rate than the day's: the rest is exchange difference.
        async Task PayAsync(string account, decimal amount, decimal? settled)
        {
            var from = (await shop.Money.ListAccountsAsync(a.Id, a.Finance, None)).Rows.Single(x => x.Name == account).Id;
            var request = new SupplierPaymentRequest(Guid.NewGuid(), shop.Supplier, null, from, amount, "USD", settled, Today, null, null);
            Assert.Equal(LedgerResult.Success, await shop.Owing.AskPaymentAsync(a.Id, a.Finance, request, None));
            var before = await shop.EntriesAsync();
            Assert.Equal(LedgerResult.Success, await shop.Owing.DecidePaymentAsync(a.Id, a.Finance, request.Id, new PaymentDecisionRequest("approved", null), None));
            Assert.Equal(before + 1, await shop.EntriesAsync());
        }
        await PayAsync("Dollars", 20, null);
        await PayAsync("Box", 14700, 9.7m);
        Assert.Equal((0m, -20m, -14700m, 150m), (await shop.GlAsync("payable", "USD"), await shop.CashAsync("Dollars"), await shop.CashAsync("Box"), await shop.GlAsync("exchange_difference")));
        await shop.ReconcileAsync();

        // Goods go back, a receipt is taken back, a payment is taken back.
        var (second, more) = await shop.BuyAsync("IQD", (goods.B, 5, 1, 4000));
        var back = new SupplierReturnRequest(Guid.NewGuid(), second, Today, "damaged", null, [new ReturnLineRequest(more[goods.B], 1, 1, 4000)]);
        Assert.Equal(LedgerResult.Success, await shop.Owing.PostReturnAsync(a.Id, a.Finance, back, None));
        Assert.Equal(3000m, await shop.GlAsync("stock_loss"));   // the broken one of this receipt is no loss any more; the one of the first receipt is
        await shop.ReconcileAsync();
        Assert.Equal(LedgerResult.Success, await shop.Owing.ReverseReturnAsync(a.Id, a.Finance, back.Id, shop.Back(), None));
        await shop.ReconcileAsync();
        Assert.Equal(LedgerResult.Success, await shop.Buying.ReverseReceiptAsync(a.Id, goods.Worker, second, shop.Back(), None));
        var paid = (Guid)(await shop.SqlAsync("SELECT id FROM supplier_payments WHERE currency = 'USD' LIMIT 1"))!;
        Assert.Equal(LedgerResult.Success, await shop.Owing.ReversePaymentAsync(a.Id, a.Finance, paid, shop.Back(), None));
        Assert.Equal((-20m, 0m), (await shop.GlAsync("payable", "USD"), await shop.CashAsync("Dollars")));
        await shop.ReconcileAsync();
        var bills = shop.Back();
        Assert.Equal(LedgerResult.Success, await shop.Owing.ReverseBillAsync(a.Id, a.Finance, bill.Id, bills, None));
        await shop.ReconcileAsync();
    }

    [Fact]
    public async Task Stock_CountsTransfersAndLateCostsAgree()
    {
        await using var shop = await ErpShop.OpenAsync();
        var (a, goods) = (shop.A, shop.Goods);
        // Goods nobody knows the cost of: they move and are sold without an entry of their value.
        foreach (var warehouse in new[] { goods.Main, goods.Branch }) Assert.Equal(OrderResult.Success, await shop.Orders.SetStockAsync(a.Id, a.Manager, warehouse, goods.C, 10, null, None));
        var sold = await shop.SellAsync(goods.C, 3, 500);
        Assert.Equal(OrderResult.Success, await shop.DeliverAsync(sold, 3));
        var open = await shop.SellAsync(goods.C, 2, 500);
        Assert.Equal((0m, 0m, -1500m), (await shop.GlAsync("inventory"), await shop.GlAsync("cost_of_goods"), await shop.GlAsync("sales")));

        // The cost becomes known: 15 are here, 2 are with the driver, 3 were sold.
        var set = await shop.Costs.SetAsync(a.Id, a.Finance, new SetCostsRequest(false, "IQD", null, [new CostRowRequest("P-C", 100)]), None);
        Assert.Equal(LedgerResult.Success, set.Result);
        Assert.Equal((1500m, 200m, 300m), (await shop.GlAsync("inventory"), await shop.GlAsync("stock_with_driver"), await shop.GlAsync("cost_of_goods")));
        await shop.ReconcileAsync();
        Assert.Equal(OrderResult.Success, await shop.DeliverAsync(open, 2));
        Assert.Equal((0m, 500m), (await shop.GlAsync("stock_with_driver"), await shop.GlAsync("cost_of_goods")));

        // A correction of the cost, a count with less, a write-off.
        Assert.Equal(LedgerResult.Success, (await shop.Costs.SetAsync(a.Id, a.Finance, new SetCostsRequest(false, "IQD", null, [new CostRowRequest("P-C", 120)]), None)).Result);
        Assert.Equal((1800m, -300m), (await shop.GlAsync("inventory"), await shop.GlAsync("purchase_variance")));
        Assert.Equal(OrderResult.Success, await shop.Orders.SetStockAsync(a.Id, a.Manager, goods.Main, goods.C, 4, null, None));   // 5 were expected
        Assert.Equal((1680m, 120m), (await shop.GlAsync("inventory"), await shop.GlAsync("stock_loss")));

        // On the road to the other warehouse: ours, but in neither. One of the three is lost.
        var (sent, transfer) = await shop.Transfers.CreateAsync(a.Id, goods.Worker, new NewTransfer(goods.Main, goods.Branch, Guid.NewGuid(), null, [new NewTransferLine(goods.C, 3, "sellable")]), null, None);
        Assert.Equal(TransferResult.Success, sent);
        Assert.Equal((1320m, 360m), (await shop.GlAsync("inventory"), await shop.GlAsync("stock_in_transit")));
        await shop.ReconcileAsync();
        Assert.Equal(TransferResult.Success, await shop.Transfers.ReceiveAsync(a.Id, a.Manager, transfer!.Id, null, new Dictionary<int, decimal> { [1] = 2 }, null, None));
        Assert.Equal((1560m, 0m, 240m), (await shop.GlAsync("inventory"), await shop.GlAsync("stock_in_transit"), await shop.GlAsync("stock_loss")));
        await shop.ReconcileAsync();
    }

    [Fact]
    public async Task Wholesalers_AndOtherCompaniesStayOutside()
    {
        await using var shop = await ErpShop.OpenAsync();
        var wholesaler = Guid.NewGuid();
        await shop.SqlAsync($"INSERT INTO warehouses (id, tenant_id, code, name, kind) VALUES ('{wholesaler}', '{shop.A.Id.Value}', 'W', 'Wholesaler', 'wholesaler')");
        await shop.SellAsync(shop.Goods.B, 2, 1000, onTheWay: false, warehouse: wholesaler);
        Assert.Equal(0L, await shop.EntriesAsync());   // the customer owes the wholesaler
        await shop.PayAsync(100);
        Assert.Equal(1L, await shop.EntriesAsync());
        await shop.ReconcileAsync();
        Assert.Equal(0L, await shop.Db.SqlAsync(shop.B.Id.Value, "SELECT count(*) FROM gl_postings"));
        // Nobody changes which row made which entry, and one row never makes a second one.
        foreach (var sql in new[] { "UPDATE gl_postings SET event = 'x'", "DELETE FROM gl_postings", "TRUNCATE gl_postings" }) Assert.Equal("23001", (await Assert.ThrowsAsync<PostgresException>(() => shop.SqlAsync(sql))).SqlState);
        Assert.Equal("23505", (await Assert.ThrowsAsync<PostgresException>(() => shop.SqlAsync("INSERT INTO gl_postings (tenant_id, company_id, source, source_id, event, entry_id) SELECT tenant_id, company_id, source, source_id, event, entry_id FROM gl_postings"))).SqlState);
        // An entry of the program is not taken back by hand: the document is.
        var entry = (Guid)(await shop.SqlAsync("SELECT entry_id FROM gl_postings"))!;
        var ledger = new GeneralLedger(new PostgresGeneralLedgerStore(shop.App), new PostgresPermissionStore(shop.App), TimeProvider.System);
        Assert.Equal(LedgerResult.InvalidData, (await ledger.ReverseAsync(shop.A.Id, shop.A.Finance, entry, new ReverseJournalRequest(Today, "By hand"), None)).Result);

        // No rate for a dollar row: nothing is saved, neither the payment nor an entry.
        await shop.SqlAsync("ALTER TABLE exchange_rates DISABLE TRIGGER USER; DELETE FROM exchange_rates");
        Assert.Equal("LD104", (await Assert.ThrowsAsync<PostgresException>(() => shop.PayAsync(5, currency: "USD"))).SqlState);
        Assert.Equal((1L, 1L), (await shop.SqlAsync("SELECT count(*) FROM payments"), await shop.EntriesAsync()));
    }

    // Many people at the same moment: every event has one entry and nobody waits for ever.
    [Fact]
    public async Task ManyAtOnce_EveryEventHasOneEntry()
    {
        await using var shop = await ErpShop.OpenAsync();
        await shop.BuyAsync("IQD", (shop.Goods.B, 200, 0, 100), (shop.Goods.C, 200, 0, 50));
        var orders = new List<(Guid Order, Guid Product)>();
        for (var i = 0; i < 8; i++) orders.Add((await shop.SellAsync(i % 2 == 0 ? shop.Goods.B : shop.Goods.C, 5, 300), i % 2 == 0 ? shop.Goods.B : shop.Goods.C));
        var work = orders.SelectMany(o => new[] { shop.DeliverAsync(o.Order, 4), shop.DeliverAsync(o.Order, 4) }).Cast<Task>()
            .Concat(Enumerable.Range(0, 8).Select(_ => (Task)shop.PayAsync(10)))
            .Concat(Enumerable.Range(0, 4).Select(_ => (Task)shop.BuyAsync("IQD", (shop.Goods.C, 5, 0, 60), (shop.Goods.B, 5, 0, 110)))).ToList();
        await Task.WhenAll(work);
        Assert.Equal(8L, await shop.SqlAsync("SELECT count(*) FROM gl_postings WHERE event = 'order_delivered'"));
        await shop.ReconcileAsync();
        // The numbers of the entries have no gap.
        Assert.Equal(await shop.EntriesAsync(), await shop.SqlAsync("SELECT max(right(number, 5)::bigint) FROM journal_entries"));
    }
}
