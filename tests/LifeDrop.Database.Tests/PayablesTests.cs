using LifeDrop.Application.Accounting;
using LifeDrop.Infrastructure.Accounting;
using LifeDrop.Infrastructure.Roles;
using Npgsql;
using Xunit;

namespace LifeDrop.Database.Tests;

// Plan steps 5.154-5.157: the weighted average cost, bills compared with what came, payments with approval and goods that go back. Run as the restricted role of the API.
public class PayablesTests
{
    private sealed class Clock : TimeProvider { public override DateTimeOffset GetUtcNow() => new(2027, 3, 15, 9, 0, 0, TimeSpan.Zero); }
    private static readonly CancellationToken None = CancellationToken.None;
    private static readonly DateOnly Today = new(2027, 3, 15);
    private static readonly DateOnly Expiry = new(2028, 1, 31);

    private sealed record Shop(MigratedSchema Db, ErpCompany A, ErpCompany B, ErpGoods Goods, Purchasing Buying, Payables Owing, ProductCosts Costs, Treasury Money, Guid Supplier) : IAsyncDisposable
    {
        public ValueTask DisposeAsync() => Db.DisposeAsync();
        public Task<object?> SqlAsync(string sql) => Db.SqlAsync(A.Id.Value, sql);
        // Orders, approves and receives; answers the receipt and its lines by product.
        public async Task<(Guid Receipt, Dictionary<Guid, Guid> Lines)> BuyAsync(string currency, params (Guid Product, decimal Good, decimal Damaged, decimal Price)[] items)
        {
            var order = new PurchaseOrderRequest(Guid.NewGuid(), null, Supplier, Goods.Main, currency, Today, null, null, items.Select(i => new PurchaseLineRequest(i.Product, i.Good + i.Damaged, i.Price)).ToList());
            Assert.Equal(LedgerResult.Success, await Buying.SaveOrderAsync(A.Id, A.Finance, order, None));
            foreach (var status in new[] { "submitted", "approved" }) Assert.Equal(LedgerResult.Success, await Buying.SetOrderStatusAsync(A.Id, A.Finance, order.Id, new PurchaseStatusRequest(status, null, 1), None));
            var lines = (await Buying.GetOrderAsync(A.Id, A.Finance, order.Id, None)).Order!.Items.ToDictionary(x => x.ProductId, x => x.Id);
            var receipt = new GoodsReceiptRequest(Guid.NewGuid(), order.Id, Today, null, null, items.Select(i => new ReceiptLineRequest(lines[i.Product], "L1", Expiry, i.Good, i.Damaged)).ToList());
            Assert.Equal(LedgerResult.Success, await Buying.ReceiveAsync(A.Id, Goods.Worker, receipt, None));
            return (receipt.Id, (await Buying.GetReceiptAsync(A.Id, A.Finance, receipt.Id, None)).Receipt!.Items.ToDictionary(x => x.ProductId, x => x.Id));
        }
        public Task MoveAsync(Guid product, decimal quantity, string kind, Guid? reference = null, Guid? warehouse = null, string type = "order") =>
            SqlAsync($"SELECT stock_move('{A.Id.Value}', '{warehouse ?? Goods.Main}', '{product}', {quantity}, '{kind}', NULL, '{type}', '{reference ?? Guid.NewGuid()}', NULL, NULL, true, NULL)");
        public async Task<(decimal Quantity, decimal? Value, decimal? Average)> CostAsync(Guid product) => (await Costs.ListAsync(A.Id, A.Manager, null, None)).Rows!.Where(x => x.ProductId == product).Select(x => (x.Quantity, x.Value, x.Average)).Single();
        public async Task<decimal> OwedAsync(string currency) => (decimal)(await SqlAsync($"SELECT coalesce(sum(amount), 0) FROM supplier_ledger WHERE currency = '{currency}'"))!;
        public async Task<decimal> LastValueAsync(Guid product) => (decimal)(await SqlAsync($"SELECT value FROM stock_movement_values v JOIN stock_movements m ON m.id = v.movement_id WHERE v.product_id = '{product}' ORDER BY m.created_at DESC LIMIT 1"))!;
        public SupplierBillRequest Bill(string number, string currency, params BillLineRequest[] items) => new(Guid.NewGuid(), Supplier, number, Today, null, currency, null, items, []);
        public ReverseDocumentRequest Back() => new(Guid.NewGuid(), Today, "Mistake");
        // Whatever happened: the value of a product is its quantity times its average, and its quantity is what the batches of our own warehouses hold.
        public async Task ConsistentAsync() => Assert.Equal(0L, await SqlAsync("""
            SELECT count(*) FROM product_costs c WHERE c.quantity <> (SELECT coalesce(sum(b.quantity), 0) FROM stock_batches b JOIN warehouses w ON w.id = b.warehouse_id WHERE b.product_id = c.product_id AND w.kind = 'company')
              OR (c.average IS NOT NULL AND abs(c.value - c.quantity * c.average) > 0.01)
            """));
    }

    private static async Task<Shop> OpenAsync()
    {
        var db = await MigratedSchema.CreateAsync();
        var (a, b) = (await ErpCompany.AddAsync(db, "a"), await ErpCompany.AddAsync(db, "b"));
        var goods = await ErpGoods.AddAsync(db, a, "a");
        var app = await db.AsAppRoleAsync();
        var (permissions, clock) = (new PostgresPermissionStore(app), new Clock());
        await new AccountingFoundation(new PostgresAccountingFoundationStore(app), permissions, clock).AddRateAsync(a.Id, a.Finance, new AddExchangeRateRequest(Today.AddDays(-30), 1500, null), None);
        var buying = new Purchasing(new PostgresPurchasingStore(app), permissions, clock);
        var supplier = new SupplierRequest(Guid.NewGuid(), "Medica", null, null, null, null, 30, "IQD", null, null);
        Assert.Equal(LedgerResult.Success, await buying.SaveSupplierAsync(a.Id, a.Finance, supplier, true, None));
        return new Shop(db, a, b, goods, buying, new Payables(new PostgresPayablesStore(app), permissions, clock), new ProductCosts(new PostgresProductCostStore(app), permissions, clock), new Treasury(new PostgresTreasuryStore(app), permissions, clock), supplier.Id);
    }

    [Fact]
    public async Task Costs_AreAWeightedAverageOfTheWholeCompany()
    {
        await using var shop = await OpenAsync();
        var (a, goods) = (shop.A, shop.Goods);
        // Goods without a cost move as always and are "not known", not zero.
        await shop.MoveAsync(goods.C, 8, "count");
        await shop.MoveAsync(goods.C, -3, "issue");
        Assert.Equal((5m, null, null), await shop.CostAsync(goods.C));
        Assert.Equal([goods.C], (await shop.Costs.ListAsync(a.Id, a.Finance, true, None)).Rows!.Select(x => x.ProductId));
        Assert.Equal(0L, await shop.SqlAsync("SELECT count(*) FROM stock_movement_values"));

        await shop.BuyAsync("IQD", (goods.A, 10, 0, 100));
        Assert.Equal((10m, 1000m, 100m), await shop.CostAsync(goods.A));
        await shop.BuyAsync("USD", (goods.A, 20, 0, 0.1m));   // 150 dinars a piece
        Assert.Equal((30m, 4000m, 133.33333333m), await shop.CostAsync(goods.A));
        var order = Guid.NewGuid();
        await shop.MoveAsync(goods.A, -7, "issue", order);
        Assert.Equal(-933.333m, await shop.LastValueAsync(goods.A));
        // The average changes; what comes back comes back at what it left with, also between two warehouses.
        await shop.BuyAsync("IQD", (goods.A, 17, 0, 300));
        await shop.MoveAsync(goods.A, 2, "delivery_back", order);
        Assert.Equal(266.667m, await shop.LastValueAsync(goods.A));
        var before = await shop.CostAsync(goods.A);
        var transfer = Guid.NewGuid();
        await shop.MoveAsync(goods.A, -10, "transfer_out", transfer, type: "transfer");
        await shop.MoveAsync(goods.A, 10, "transfer_in", transfer, goods.Branch, "transfer");
        Assert.Equal((before.Quantity, before.Value), ((await shop.CostAsync(goods.A)).Quantity, (await shop.CostAsync(goods.A)).Value));
        await shop.ConsistentAsync();

        // The last pieces take the whole value that is left; the average stays known for the next count.
        await shop.MoveAsync(goods.A, -32, "issue");
        await shop.MoveAsync(goods.A, -10, "issue", warehouse: goods.Branch);
        var empty = await shop.CostAsync(goods.A);
        Assert.Equal((0m, 0m, true), (empty.Quantity, empty.Value, empty.Average > 0));

        // Two warehouses move the same two products in opposite order at the same moment: neither waits for ever.
        await shop.BuyAsync("IQD", (goods.A, 100, 0, 10), (goods.B, 100, 0, 20));
        foreach (var product in new[] { goods.A, goods.B }) await shop.MoveAsync(product, 100, "count", warehouse: goods.Branch);
        await Task.WhenAll(Enumerable.Range(0, 20).Select(i =>
        {
            var (first, second, at) = i % 2 == 0 ? (goods.A, goods.B, goods.Main) : (goods.B, goods.A, goods.Branch);
            string Out(Guid product) => $"SELECT stock_move('{a.Id.Value}', '{at}', '{product}', -1, 'issue', NULL, 'order', gen_random_uuid(), NULL, NULL, false, NULL)";
            return shop.SqlAsync($"{Out(first)}; {Out(second)}");
        }));
        Assert.Equal((180m, 180m), ((await shop.CostAsync(goods.A)).Quantity, (await shop.CostAsync(goods.B)).Quantity));
        await shop.ConsistentAsync();

        // A wholesaler's goods are not ours.
        var wholesaler = Guid.NewGuid();
        await shop.SqlAsync($"INSERT INTO warehouses (id, tenant_id, code, name, kind) VALUES ('{wholesaler}', '{a.Id.Value}', 'W', 'Wholesaler', 'wholesaler')");
        await shop.MoveAsync(goods.A, 50, "count", warehouse: wholesaler);
        Assert.Equal(180m, (await shop.CostAsync(goods.A)).Quantity);
        var value = (await shop.Costs.StockValueAsync(a.Id, a.Manager, None)).Value!;
        Assert.Equal((2, 1), (value.Warehouses.Count, value.WithoutCost));
        Assert.Equal(value.Value, value.Warehouses.Sum(w => w.Value));
    }

    [Fact]
    public async Task CostList_IsTriedFirstAndTakenWholeOrNotAtAll()
    {
        await using var shop = await OpenAsync();
        var (a, b, goods, costs) = (shop.A, shop.B, shop.Goods, shop.Costs);
        await shop.MoveAsync(goods.A, 10, "count");
        await shop.MoveAsync(goods.B, 4, "count");
        SetCostsRequest List(bool dry, params (string Code, decimal Cost)[] rows) => new(dry, "USD", "Start", rows.Select(r => new CostRowRequest(r.Code, r.Cost)).ToList());
        var tried = (await costs.SetAsync(a.Id, a.Finance, List(true, (" p-a", 0.5m), ("P-B", 1), ("P-B", 2), ("NONE", 1)), None)).Rows!;
        Assert.Equal(["new", "repeated", "repeated", "unknown"], tried.Select(r => r.State));
        Assert.Equal((750m, 7500m), (tried[0].NewAverage, tried[0].ValueChange));
        Assert.Equal((10m, null, null), await shop.CostAsync(goods.A));   // only tried
        Assert.Equal(LedgerResult.InvalidData, (await costs.SetAsync(a.Id, a.Finance, List(false, ("P-A", 0.5m), ("NONE", 1)), None)).Result);
        Assert.Equal((10m, null, null), await shop.CostAsync(goods.A));   // nothing of a wrong list
        Assert.Equal(LedgerResult.Success, (await costs.SetAsync(a.Id, a.Finance, List(false, ("P-A", 0.5m), ("P-B", 0)), None)).Result);
        Assert.Equal(((10m, 7500m, 750m), (4m, 0m, 0m)), (await shop.CostAsync(goods.A), await shop.CostAsync(goods.B)));   // a cost of zero is known
        Assert.Equal(["changed", "same"], (await costs.SetAsync(a.Id, a.Finance, List(false, ("P-A", 1), ("P-B", 0)), None)).Rows!.Select(r => r.State));
        Assert.Equal([7500m, 7500m], (await costs.ListEventsAsync(a.Id, a.Manager, goods.A, None)).Rows!.Select(e => e.ValueChange));

        Assert.Equal(LedgerResult.Forbidden, (await costs.SetAsync(a.Id, a.Manager, List(true, ("P-A", 1)), None)).Result);
        foreach (var who in new[] { a.Sales, goods.Worker, goods.Central })
        {
            Assert.Equal(LedgerResult.Forbidden, (await costs.ListAsync(a.Id, who, null, None)).Result);
            Assert.Equal(LedgerResult.Forbidden, (await costs.StockValueAsync(a.Id, who, None)).Result);
        }
        Assert.Empty((await costs.ListAsync(b.Id, b.Finance, null, None)).Rows!);
        Assert.Equal(PostgresErrorCodes.RestrictViolation, (await Assert.ThrowsAsync<PostgresException>(() => shop.SqlAsync("DELETE FROM product_cost_events"))).SqlState);
        foreach (var table in new[] { "product_costs", "stock_movement_values", "product_cost_events" }) Assert.Equal(0L, await shop.Db.SqlAsync(b.Id.Value, $"SELECT count(*) FROM {table}"));
    }

    [Fact]
    public async Task Bill_IsComparedWithTheGoodsAndItsDifferenceGoesToTheirCost()
    {
        await using var shop = await OpenAsync();
        var (a, b, goods, owing) = (shop.A, shop.B, shop.Goods, shop.Owing);
        var (receipt, lines) = await shop.BuyAsync("IQD", (goods.A, 8, 2, 100), (goods.B, 10, 0, 300));
        await shop.MoveAsync(goods.A, -4, "issue");
        Assert.Equal([10m, 10m], (await owing.ListBillableAsync(a.Id, a.Finance, shop.Supplier, None)).Rows!.Select(x => x.Billable));

        var bill = shop.Bill("INV-1", "IQD", new BillLineRequest(lines[goods.A], 10, 120));
        Assert.All(await Task.WhenAll(Enumerable.Range(0, 5).Select(_ => owing.PostBillAsync(a.Id, a.Finance, bill, None))), r => Assert.Equal(LedgerResult.Success, r));
        Assert.Equal(1200m, await shop.OwedAsync("IQD"));
        // 200 more than expected for ten pieces, four of them still here: 80 to the stock, 120 to what is gone.
        Assert.Equal((4m, 480m, 120m), await shop.CostAsync(goods.A));
        var change = (await shop.Costs.ListEventsAsync(a.Id, a.Finance, goods.A, None)).Rows![0];
        Assert.Equal((80m, 120m, "bill"), (change.ValueChange, change.ExpenseChange, change.Kind));
        var written = (await owing.GetBillAsync(a.Id, a.Manager, bill.Id, None)).Bill!;
        Assert.Equal(("SB-2027-00001", Today.AddDays(30), 1200m, 100m), (written.Bill.Number, written.Bill.DueDate, written.Bill.Remaining, written.Items[0].OrderPrice));

        Assert.Equal(LedgerResult.DuplicateCode, await owing.PostBillAsync(a.Id, a.Finance, shop.Bill(" inv-1", "IQD", new BillLineRequest(lines[goods.B], 1, 300)), None));
        Assert.Equal(LedgerResult.MoreThanOrdered, await owing.PostBillAsync(a.Id, a.Finance, shop.Bill("INV-2", "IQD", new BillLineRequest(lines[goods.A], 1, 100)), None));
        Assert.Equal(LedgerResult.InvalidData, await owing.PostBillAsync(a.Id, a.Finance, shop.Bill("INV-2", "IQD"), None));
        Assert.Equal(LedgerResult.InvalidData, await owing.PostBillAsync(a.Id, a.Finance, shop.Bill("INV-2", "IQD", new BillLineRequest(Guid.NewGuid(), 1, 100)), None));
        // Two different bills for the same goods at the same moment: only one fits.
        var both = await Task.WhenAll(Enumerable.Range(0, 2).Select(i => owing.PostBillAsync(a.Id, a.Finance, shop.Bill($"INV-3{i}", "IQD", new BillLineRequest(lines[goods.B], 6, 300)), None)));
        Assert.Equal([LedgerResult.Success, LedgerResult.MoreThanOrdered], both.Order());
        Assert.Equal(LedgerResult.InUse, await shop.Buying.ReverseReceiptAsync(a.Id, goods.Worker, receipt, shop.Back(), None));

        // Freight of 2 dollars is 3,000 dinars: by amount 1,000 of 4,000 for A (four of ten here) and 3,000 of 4,000 for B (all here).
        var freight = shop.Bill("F-1", "USD") with { Costs = [new LandedCostRequest("freight", receipt, 2, null)] };
        Assert.Equal(LedgerResult.Success, await owing.PostBillAsync(a.Id, a.Finance, freight, None));
        Assert.Equal((780m, 5250m), ((await shop.CostAsync(goods.A)).Value, (await shop.CostAsync(goods.B)).Value));
        Assert.Equal(2m, await shop.OwedAsync("USD"));
        await shop.ConsistentAsync();

        // Taken back once: the debt and the cost are as before, and the number can be used again.
        var back = shop.Back();
        foreach (var _ in new[] { 1, 2 }) Assert.Equal(LedgerResult.Success, await owing.ReverseBillAsync(a.Id, a.Finance, freight.Id, back, None));
        Assert.Equal(LedgerResult.AlreadyReversed, await owing.ReverseBillAsync(a.Id, a.Finance, freight.Id, shop.Back(), None));
        Assert.Equal((480m, 3000m, 0m), ((await shop.CostAsync(goods.A)).Value, (await shop.CostAsync(goods.B)).Value, await shop.OwedAsync("USD")));
        Assert.Equal(LedgerResult.Success, await owing.PostBillAsync(a.Id, a.Finance, freight with { Id = Guid.NewGuid() }, None));

        Assert.Equal(LedgerResult.Forbidden, await owing.PostBillAsync(a.Id, a.Manager, bill, None));
        Assert.Equal(LedgerResult.Forbidden, (await owing.ListBillsAsync(a.Id, goods.Central, null, null, null, null, None)).Result);
        Assert.Equal(LedgerResult.NotFound, await owing.PostBillAsync(b.Id, b.Finance, bill with { Id = Guid.NewGuid() }, None));
        Assert.Equal(LedgerResult.NotFound, (await owing.GetBillAsync(b.Id, b.Finance, bill.Id, None)).Result);
        foreach (var sql in new[] { "UPDATE supplier_bills SET total = 1", "DELETE FROM supplier_bill_items", "DELETE FROM landed_costs" }) Assert.Equal(PostgresErrorCodes.RestrictViolation, (await Assert.ThrowsAsync<PostgresException>(() => shop.SqlAsync(sql))).SqlState);
        foreach (var table in new[] { "supplier_bills", "supplier_bill_items", "landed_costs" }) Assert.Equal(0L, await shop.Db.SqlAsync(b.Id.Value, $"SELECT count(*) FROM {table}"));
    }

    [Fact]
    public async Task Payment_ChangesTheDebtOnlyAfterApprovalAndSettlesTheOldestFirst()
    {
        await using var shop = await OpenAsync();
        var (a, b, goods, owing) = (shop.A, shop.B, shop.Goods, shop.Owing);
        var (_, lines) = await shop.BuyAsync("USD", (goods.A, 100, 0, 1));
        async Task<Guid> Bill(string number, decimal quantity, DateOnly date, DateOnly due)
        {
            var bill = shop.Bill(number, "USD", new BillLineRequest(lines[goods.A], quantity, 1)) with { Date = date, DueDate = due };
            Assert.Equal(LedgerResult.Success, await owing.PostBillAsync(a.Id, a.Finance, bill, None));
            return bill.Id;
        }
        var late = await Bill("1", 40, Today, Today.AddDays(3));
        var early = await Bill("2", 60, Today.AddDays(-10), Today.AddDays(-2));
        var dinars = new CreateMoneyAccountRequest(Guid.NewGuid(), "cash", "Dinars", null, null, "IQD");
        var dollars = new CreateMoneyAccountRequest(Guid.NewGuid(), "bank", "Dollars", null, null, "USD");
        foreach (var account in new[] { dinars, dollars }) await shop.Money.CreateAccountAsync(a.Id, a.Finance, account, None);
        SupplierPaymentRequest Pay(Guid account, decimal amount, decimal? settled = null) => new(Guid.NewGuid(), shop.Supplier, null, account, amount, "USD", settled, Today, "T-1", null);
        Task<LedgerResult> Decide(Guid id, string status, string? note = null, bool manager = false) => owing.DecidePaymentAsync(a.Id, manager ? a.Manager : a.Finance, id, new PaymentDecisionRequest(status, note), None);

        var first = Pay(dollars.Id, 50);
        foreach (var _ in new[] { 1, 2 }) Assert.Equal(LedgerResult.Success, await owing.AskPaymentAsync(a.Id, a.Finance, first, None));
        Assert.Equal(100m, await shop.OwedAsync("USD"));   // only asked for
        Assert.Equal(LedgerResult.Forbidden, await Decide(first.Id, "approved", manager: true));
        Assert.All(await Task.WhenAll(Enumerable.Range(0, 5).Select(_ => Decide(first.Id, "approved"))), r => Assert.Equal(LedgerResult.Success, r));
        Assert.Equal(50m, await shop.OwedAsync("USD"));
        async Task<(decimal?, decimal?)> Open() { var rows = (await owing.ListBillsAsync(a.Id, a.Manager, null, true, null, null, None)).Rows!; return (rows.SingleOrDefault(x => x.Id == early)?.Remaining, rows.SingleOrDefault(x => x.Id == late)?.Remaining); }
        Assert.Equal((10m, 40m), await Open());
        Assert.Equal(new PayablesDto("USD", 50, 0, 10, 40), Assert.Single((await owing.PayablesAsync(a.Id, a.Manager, None)).Rows!));

        // Dinars pay a debt in dollars: both numbers are kept.
        var second = Pay(dinars.Id, 90_000, 60);
        Assert.Equal(LedgerResult.Success, await owing.AskPaymentAsync(a.Id, a.Finance, second, None));
        Assert.Equal(LedgerResult.Success, await Decide(second.Id, "approved"));
        Assert.Equal((null, null), await Open());
        Assert.Equal(new PayablesDto("USD", 0, 10, 0, 0), Assert.Single((await owing.PayablesAsync(a.Id, a.Manager, None)).Rows!));

        var third = Pay(dollars.Id, 5);
        await owing.AskPaymentAsync(a.Id, a.Finance, third, None);
        Assert.Equal(LedgerResult.InvalidData, await Decide(third.Id, "rejected"));   // without a reason
        Assert.Equal(LedgerResult.Success, await Decide(third.Id, "rejected", "Twice"));
        Assert.Equal(LedgerResult.WrongState, await Decide(third.Id, "approved"));
        Assert.Equal(-10m, await shop.OwedAsync("USD"));
        foreach (var bad in new[] { Pay(dollars.Id, 5, 6), Pay(Guid.NewGuid(), 5), Pay(dollars.Id, 0), Pay(dollars.Id, 5) with { Date = Today.AddDays(1) }, Pay(dollars.Id, 5) with { BillId = Guid.NewGuid() } })
            Assert.Equal(LedgerResult.InvalidData, await owing.AskPaymentAsync(a.Id, a.Finance, bad, None));

        var back = shop.Back();
        foreach (var _ in new[] { 1, 2 }) Assert.Equal(LedgerResult.Success, await owing.ReversePaymentAsync(a.Id, a.Finance, second.Id, back, None));
        Assert.Equal(LedgerResult.AlreadyReversed, await owing.ReversePaymentAsync(a.Id, a.Finance, second.Id, shop.Back(), None));
        Assert.Equal(LedgerResult.WrongState, await owing.ReversePaymentAsync(a.Id, a.Finance, third.Id, shop.Back(), None));
        Assert.Equal(50m, await shop.OwedAsync("USD"));
        Assert.Equal((10m, 40m), await Open());
        foreach (var sql in new[] { "UPDATE supplier_payments SET amount = 1, settled_amount = 1 WHERE reverses_id IS NULL", "UPDATE supplier_payments SET status = 'rejected' WHERE status = 'approved'" })
            Assert.Equal("LD110", (await Assert.ThrowsAsync<PostgresException>(() => shop.SqlAsync(sql))).SqlState);
        Assert.Equal(PostgresErrorCodes.RestrictViolation, (await Assert.ThrowsAsync<PostgresException>(() => shop.SqlAsync("DELETE FROM supplier_payments"))).SqlState);
        Assert.Equal(LedgerResult.Forbidden, await owing.AskPaymentAsync(a.Id, a.Manager, Pay(dollars.Id, 1), None));
        Assert.Equal(LedgerResult.Forbidden, (await owing.ListPaymentsAsync(a.Id, a.Sales, null, null, null, null, None)).Result);
        Assert.Equal(LedgerResult.InvalidData, await owing.AskPaymentAsync(b.Id, b.Finance, Pay(dollars.Id, 1), None));
        Assert.Empty((await owing.ListPaymentsAsync(b.Id, b.Finance, null, null, null, null, None)).Rows!);
        Assert.Equal(0L, await shop.Db.SqlAsync(b.Id.Value, "SELECT count(*) FROM supplier_payments"));
    }

    [Fact]
    public async Task ReturnToSupplier_TakesTheRightBatchAndOnlyTheBilledPartIsMoney()
    {
        await using var shop = await OpenAsync();
        var (a, b, goods, owing) = (shop.A, shop.B, shop.Goods, shop.Owing);
        var (receipt, lines) = await shop.BuyAsync("IQD", (goods.A, 8, 2, 100));
        var line = lines[goods.A];
        await shop.SqlAsync($"SELECT stock_move('{a.Id.Value}', '{goods.Main}', '{goods.A}', 5, 'count', NULL, 'count', gen_random_uuid(), 'OLD', '2027-06-01', true, NULL)");   // expires first, stays
        SupplierReturnRequest Go(decimal good, decimal damaged = 0, decimal price = 100) => new(Guid.NewGuid(), receipt, Today, "damaged", null, [new ReturnLineRequest(line, good, damaged, price)]);
        async Task<decimal> Batch(string batch) => (decimal)(await shop.SqlAsync($"SELECT quantity FROM stock_batches WHERE batch_number = '{batch}'"))!;

        // Nothing is billed: no money, but a bill can ask for less.
        var first = Go(1, 2);
        Assert.All(await Task.WhenAll(Enumerable.Range(0, 5).Select(_ => owing.PostReturnAsync(a.Id, a.Finance, first, None))), r => Assert.Equal(LedgerResult.Success, r));
        Assert.Equal((7m, 5m, 0m), (await Batch("L1"), await Batch("OLD"), await shop.OwedAsync("IQD")));
        Assert.Equal(0m, await shop.SqlAsync("SELECT quantity FROM warehouse_damaged_stock"));
        Assert.Equal(LedgerResult.MoreThanOrdered, await owing.PostBillAsync(a.Id, a.Finance, shop.Bill("1", "IQD", new BillLineRequest(line, 8, 100)), None));
        var bill = shop.Bill("1", "IQD", new BillLineRequest(line, 5, 110));
        Assert.Equal(LedgerResult.Success, await owing.PostBillAsync(a.Id, a.Finance, bill, None));
        var can = Assert.Single((await owing.ListReturnableAsync(a.Id, a.Finance, receipt, None)).Rows!);
        Assert.Equal((7m, 0m, 2m, 7m, 110m), (can.Good, can.Damaged, can.Unbilled, can.InStock, can.Price));

        // Two were not billed, two were: only those two are money.
        var second = Go(4, price: 110);
        Assert.Equal(LedgerResult.Success, await owing.PostReturnAsync(a.Id, a.Finance, second, None));
        Assert.Equal(330m, await shop.OwedAsync("IQD"));
        Assert.Equal((2m, 220m), ((await owing.GetReturnAsync(a.Id, a.Manager, second.Id, None)).Return!.Items[0].Billed, (await owing.GetReturnAsync(a.Id, a.Manager, second.Id, None)).Return!.Return.Total));
        Assert.Equal(LedgerResult.MoreThanOrdered, await owing.PostReturnAsync(a.Id, a.Finance, Go(4), None));
        Assert.Equal(LedgerResult.MoreThanOrdered, await owing.PostReturnAsync(a.Id, a.Finance, Go(0, 1), None));
        Assert.Equal(LedgerResult.InvalidData, await owing.PostReturnAsync(a.Id, a.Finance, Go(0), None));
        Assert.Equal(LedgerResult.InUse, await owing.ReverseBillAsync(a.Id, a.Finance, bill.Id, shop.Back(), None));   // its goods went back for money
        await shop.MoveAsync(goods.A, -7, "issue");   // OLD first, then two of L1: one is left
        Assert.Equal(LedgerResult.StockGone, await owing.PostReturnAsync(a.Id, a.Finance, Go(3), None));
        await shop.ConsistentAsync();

        var back = shop.Back();
        foreach (var _ in new[] { 1, 2 }) Assert.Equal(LedgerResult.Success, await owing.ReverseReturnAsync(a.Id, a.Finance, second.Id, back, None));
        Assert.Equal(LedgerResult.AlreadyReversed, await owing.ReverseReturnAsync(a.Id, a.Finance, second.Id, shop.Back(), None));
        Assert.Equal((5m, 550m), (await Batch("L1"), await shop.OwedAsync("IQD")));
        Assert.Equal(LedgerResult.Success, await owing.ReverseBillAsync(a.Id, a.Finance, bill.Id, shop.Back(), None));
        await shop.ConsistentAsync();
        Assert.Equal(LedgerResult.InUse, await shop.Buying.ReverseReceiptAsync(a.Id, goods.Worker, receipt, shop.Back(), None));

        Assert.Equal(3, (await owing.ListReturnsAsync(a.Id, a.Finance, null, null, null, None)).Rows!.Count);
        Assert.Equal(LedgerResult.Forbidden, await owing.PostReturnAsync(a.Id, goods.Worker, Go(1), None));
        Assert.Equal(LedgerResult.Forbidden, (await owing.ListReturnsAsync(a.Id, goods.Worker, null, null, null, None)).Result);
        Assert.Equal(LedgerResult.NotFound, await owing.PostReturnAsync(b.Id, b.Finance, Go(1), None));
        Assert.Equal(PostgresErrorCodes.RestrictViolation, (await Assert.ThrowsAsync<PostgresException>(() => shop.SqlAsync("DELETE FROM supplier_returns"))).SqlState);
        foreach (var table in new[] { "supplier_returns", "supplier_return_items" }) Assert.Equal(0L, await shop.Db.SqlAsync(b.Id.Value, $"SELECT count(*) FROM {table}"));
    }
}
