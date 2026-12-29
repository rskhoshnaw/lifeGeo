using LifeDrop.Application.Accounting;
using LifeDrop.Infrastructure.Accounting;
using LifeDrop.Infrastructure.Roles;
using Npgsql;
using Xunit;

namespace LifeDrop.Database.Tests;

// Plan steps 5.151-5.153: suppliers, purchase orders with approval, goods receipts into the stock. Run as the restricted role of the API.
public class PurchasingTests
{
    private sealed class Clock : TimeProvider { public override DateTimeOffset GetUtcNow() => new(2027, 3, 15, 9, 0, 0, TimeSpan.Zero); }
    private static readonly CancellationToken None = CancellationToken.None;
    private static readonly DateOnly Today = new(2027, 3, 15);
    private static readonly DateOnly Expiry = new(2028, 1, 31);

    private sealed record Shop(MigratedSchema Db, ErpCompany A, ErpCompany B, ErpGoods Goods, Purchasing Buying, Guid Supplier) : IAsyncDisposable
    {
        public ValueTask DisposeAsync() => Db.DisposeAsync();
        public PurchaseOrderRequest Order(params PurchaseLineRequest[] items) => new(Guid.NewGuid(), null, Supplier, Goods.Main, "USD", Today, Today.AddDays(10), "First", items);
        public async Task<Guid> ApprovedAsync(params PurchaseLineRequest[] items)
        {
            var order = Order(items);
            Assert.Equal(LedgerResult.Success, await Buying.SaveOrderAsync(A.Id, Goods.Central, order, None));
            Assert.Equal(LedgerResult.Success, await StatusAsync(order.Id, "submitted", 1, true));
            Assert.Equal(LedgerResult.Success, await StatusAsync(order.Id, "approved"));
            return order.Id;
        }
        public Task<LedgerResult> StatusAsync(Guid order, string status, int version = 1, bool central = false, string? note = null) => Buying.SetOrderStatusAsync(A.Id, central ? Goods.Central : A.Finance, order, new PurchaseStatusRequest(status, note, version), None);
        public async Task<PurchaseOrderDetailDto> GetAsync(Guid order) => (await Buying.GetOrderAsync(A.Id, A.Finance, order, None)).Order!;
        public async Task<decimal> StockAsync(Guid product) => (decimal)await Db.SqlAsync(A.Id.Value, $"SELECT coalesce(sum(quantity), 0) FROM warehouse_stock WHERE product_id = '{product}'");
        public async Task<decimal> DamagedAsync(Guid product) => (decimal)await Db.SqlAsync(A.Id.Value, $"SELECT coalesce(sum(quantity), 0) FROM warehouse_damaged_stock WHERE product_id = '{product}'");
    }

    private static SupplierRequest NewSupplier(string name) => new(Guid.NewGuid(), name, "0750", "City", null, null, 30, "USD", null, null);

    private static async Task<Shop> OpenAsync()
    {
        var db = await MigratedSchema.CreateAsync();
        var (a, b) = (await ErpCompany.AddAsync(db, "a"), await ErpCompany.AddAsync(db, "b"));
        var goods = await ErpGoods.AddAsync(db, a, "a");
        var app = await db.AsAppRoleAsync();
        var foundation = new AccountingFoundation(new PostgresAccountingFoundationStore(app), new PostgresPermissionStore(app), new Clock());
        await foundation.AddRateAsync(a.Id, a.Finance, new AddExchangeRateRequest(Today.AddDays(-5), 1500, null), None);
        var buying = new Purchasing(new PostgresPurchasingStore(app), new PostgresPermissionStore(app), new Clock());
        var supplier = NewSupplier("Medica");
        foreach (var _ in new[] { 1, 2 }) Assert.Equal(LedgerResult.Success, await buying.SaveSupplierAsync(a.Id, goods.Central, supplier, true, None));
        return new Shop(db, a, b, goods, buying, supplier.Id);
    }

    [Fact]
    public async Task Suppliers_BelongToOneCompanyAndTheirBalanceIsForFinance()
    {
        await using var shop = await OpenAsync();
        var (db, a, b, goods, buying, supplier) = shop;
        Assert.Equal(LedgerResult.DuplicateCode, await buying.SaveSupplierAsync(a.Id, a.Finance, NewSupplier(" MEDICA "), true, None));
        Assert.Equal(LedgerResult.InvalidData, await buying.SaveSupplierAsync(a.Id, a.Finance, NewSupplier(" "), true, None));
        Assert.Equal(LedgerResult.InvalidData, await buying.SaveSupplierAsync(a.Id, a.Finance, NewSupplier("X") with { PaymentDays = 366 }, true, None));
        Assert.Equal(LedgerResult.NotFound, await buying.SaveSupplierAsync(b.Id, b.Finance, NewSupplier("Theirs") with { Id = supplier }, false, None));
        Assert.Equal(LedgerResult.Success, await buying.SaveSupplierAsync(a.Id, a.Finance, NewSupplier("Medica Ltd") with { Id = supplier }, false, None));

        await db.SqlAsync(a.Id.Value, $"""
            INSERT INTO supplier_ledger (tenant_id, company_id, supplier_id, currency, entry_kind, amount, entry_date, ref_type, ref_id, created_by)
            SELECT tenant_id, company_id, id, x.c, x.k, x.a, '2027-03-01', 'test', gen_random_uuid(), created_by FROM suppliers, (VALUES (1, 'USD', 'bill', 500.5), (2, 'USD', 'payment', -200), (3, 'IQD', 'bill', 1000)) x(n, c, k, a) ORDER BY x.n
            """);
        var seen = Assert.Single((await buying.ListSuppliersAsync(a.Id, a.Manager, None)).Rows!);
        Assert.Equal(("Medica Ltd", 1000m, 300.5m), (seen.Name, seen.BalanceIqd, seen.BalanceUsd));
        Assert.Null(Assert.Single((await buying.ListSuppliersAsync(a.Id, goods.Worker, None)).Rows!).BalanceUsd);
        Assert.Equal([500.5m, 300.5m, 1000m], (await buying.StatementAsync(a.Id, a.Finance, supplier, None)).Rows!.Select(x => x.Running));
        Assert.Equal(LedgerResult.Forbidden, (await buying.StatementAsync(a.Id, goods.Central, supplier, None)).Result);
        Assert.Equal(LedgerResult.NotFound, (await buying.StatementAsync(b.Id, b.Finance, supplier, None)).Result);
        Assert.Equal(PostgresErrorCodes.RestrictViolation, (await Assert.ThrowsAsync<PostgresException>(() => db.SqlAsync(a.Id.Value, "UPDATE supplier_ledger SET amount = 1"))).SqlState);

        Assert.Empty((await buying.ListSuppliersAsync(b.Id, b.Finance, None)).Rows!);
        Assert.Equal(LedgerResult.Forbidden, (await buying.ListSuppliersAsync(a.Id, a.Sales, None)).Result);
        Assert.Equal(LedgerResult.Forbidden, await buying.SaveSupplierAsync(a.Id, goods.Worker, NewSupplier("Y"), true, None));
        foreach (var table in new[] { "suppliers", "supplier_ledger" }) Assert.Equal(0L, await db.SqlAsync(b.Id.Value, $"SELECT count(*) FROM {table}"));
    }

    [Fact]
    public async Task PurchaseOrder_IsWrittenApprovedAndFixedAfterwards()
    {
        await using var shop = await OpenAsync();
        var (db, a, b, goods, buying, _) = shop;
        var order = shop.Order(new(goods.A, 100, 2.5m), new(goods.B, 3, 0.33333333m));
        await Task.WhenAll(Enumerable.Range(0, 5).Select(_ => buying.SaveOrderAsync(a.Id, goods.Central, order, None)));   // the same request at the same moment
        var written = await shop.GetAsync(order.Id);
        Assert.Equal(("PO-2027-00001", "draft", 251m, 1), (written.Order.Number, written.Order.Status, written.Order.Total, written.Order.Version));
        Assert.Single((await buying.ListOrdersAsync(a.Id, a.Finance, null, null, null, "medi", null, null, None)).Rows!);

        foreach (var bad in new[] { order with { Id = Guid.NewGuid(), Items = [] }, order with { Id = Guid.NewGuid(), Items = [new(goods.A, 1, 1), new(goods.A, 2, 1)] }, order with { Id = Guid.NewGuid(), Items = [new(Guid.NewGuid(), 1, 1)] },
                     order with { Id = Guid.NewGuid(), Items = [new(goods.A, 0, 1)] }, order with { Id = Guid.NewGuid(), Date = Today.AddDays(1) }, order with { Id = Guid.NewGuid(), SupplierId = Guid.NewGuid() }, order with { Id = Guid.NewGuid(), WarehouseId = Guid.NewGuid() } })
            Assert.Equal(LedgerResult.InvalidData, await buying.SaveOrderAsync(a.Id, goods.Central, bad, None));

        // Two people change it: the second does not overwrite the first.
        Assert.Equal(LedgerResult.Success, await buying.SaveOrderAsync(a.Id, goods.Central, order with { Version = 1, Items = [new(goods.A, 50, 2)] }, None));
        Assert.Equal(LedgerResult.VersionConflict, await buying.SaveOrderAsync(a.Id, a.Finance, order with { Version = 1 }, None));
        Assert.Equal(LedgerResult.WrongState, await shop.StatusAsync(order.Id, "approved", 2));   // not sent yet
        Assert.Equal(LedgerResult.Success, await shop.StatusAsync(order.Id, "submitted", 2, central: true));
        Assert.Equal(LedgerResult.WrongState, await buying.SaveOrderAsync(a.Id, goods.Central, order with { Version = 2 }, None));
        Assert.Equal(LedgerResult.Forbidden, await shop.StatusAsync(order.Id, "approved", 2, central: true));
        Assert.Equal(LedgerResult.Forbidden, await shop.Buying.SetOrderStatusAsync(shop.A.Id, shop.A.Manager, order.Id, new PurchaseStatusRequest("approved", null, 2), None));   // reads everything, approves nothing
        Assert.Equal(LedgerResult.InvalidData, await shop.StatusAsync(order.Id, "rejected", 2));   // without a reason
        Assert.Equal(LedgerResult.VersionConflict, await shop.StatusAsync(order.Id, "approved", 1));   // approves something that is not there any more
        Assert.Equal(LedgerResult.Success, await shop.StatusAsync(order.Id, "rejected", 2, note: "Too dear"));
        Assert.Equal(LedgerResult.Success, await buying.SaveOrderAsync(a.Id, goods.Central, order with { Version = 2, Items = [new(goods.A, 50, 1.9m)] }, None));
        Assert.Equal(LedgerResult.Success, await shop.StatusAsync(order.Id, "submitted", 3, central: true));
        foreach (var _ in new[] { 1, 2 }) Assert.Equal(LedgerResult.Success, await shop.StatusAsync(order.Id, "approved", 3));
        var approved = await shop.GetAsync(order.Id);
        Assert.Equal(["created", "submitted", "rejected", "submitted", "approved"], approved.Events.Select(e => e.Action));
        Assert.Equal((95m, "finance@a.test"), (approved.Order.Total, approved.Order.ApprovedBy));

        // Also in the database itself nothing of a sent order changes, and nothing is deleted.
        foreach (var sql in new[] { "UPDATE purchase_order_items SET unit_price = 1", "DELETE FROM purchase_order_items", "UPDATE purchase_orders SET currency = 'IQD'", "UPDATE purchase_orders SET status = 'draft'" })
            Assert.Equal("LD110", (await Assert.ThrowsAsync<PostgresException>(() => db.SqlAsync(a.Id.Value, sql))).SqlState);
        foreach (var sql in new[] { "DELETE FROM purchase_orders", "DELETE FROM purchase_order_events" })
            Assert.Equal(PostgresErrorCodes.RestrictViolation, (await Assert.ThrowsAsync<PostgresException>(() => db.SqlAsync(a.Id.Value, sql))).SqlState);

        // Prices: the writer and the finance and company managers, not the worker of the warehouse, who also sees nothing of another warehouse.
        Assert.Equal(1.9m, (await buying.GetOrderAsync(a.Id, goods.Central, order.Id, None)).Order!.Items[0].UnitPrice);
        var worker = (await buying.GetOrderAsync(a.Id, goods.Worker, order.Id, None)).Order!;
        Assert.Equal((null, null), (worker.Order.Total, worker.Items[0].UnitPrice));
        var elsewhere = shop.Order(new PurchaseLineRequest(goods.B, 1, 1)) with { WarehouseId = goods.Branch };
        Assert.Equal(LedgerResult.Success, await buying.SaveOrderAsync(a.Id, a.Finance, elsewhere, None));
        Assert.Equal(LedgerResult.NotFound, (await buying.GetOrderAsync(a.Id, goods.Worker, elsewhere.Id, None)).Result);
        Assert.Single((await buying.ListOrdersAsync(a.Id, goods.Worker, null, null, null, null, null, null, None)).Rows!);
        Assert.Null((await buying.GetOrderAsync(a.Id, goods.Central, elsewhere.Id, None)).Order!.Order.Total);
        Assert.Equal(LedgerResult.Forbidden, await buying.SaveOrderAsync(a.Id, goods.Worker, shop.Order(new PurchaseLineRequest(goods.B, 1, 1)), None));
        Assert.Equal(LedgerResult.NotFound, (await buying.GetOrderAsync(b.Id, b.Finance, order.Id, None)).Result);
        foreach (var table in new[] { "purchase_orders", "purchase_order_items", "purchase_order_events" }) Assert.Equal(0L, await db.SqlAsync(b.Id.Value, $"SELECT count(*) FROM {table}"));
    }

    [Fact]
    public async Task GoodsReceipt_BringsGoodsInOnceNeverMoreThanOrderedAndGoesBackWhole()
    {
        await using var shop = await OpenAsync();
        var (db, a, b, goods, buying, supplier) = shop;
        var order = await shop.ApprovedAsync(new(goods.A, 100, 2), new(goods.B, 10, 1));
        var lines = (await shop.GetAsync(order)).Items.ToDictionary(x => x.ProductId, x => x.Id);
        GoodsReceiptRequest Come(params ReceiptLineRequest[] items) => new(Guid.NewGuid(), order, Today, "DN-7", null, items);
        ReceiptLineRequest A(decimal good, decimal damaged = 0, string? batch = "L1", DateOnly? expiry = null) => new(lines[goods.A], batch, batch is null ? null : expiry ?? Expiry, good, damaged);

        var first = Come(A(40), A(20, 5, "L2"), new(lines[goods.B], null, null, 4, 0));
        Assert.All(await Task.WhenAll(Enumerable.Range(0, 5).Select(_ => buying.ReceiveAsync(a.Id, goods.Worker, first, None))), r => Assert.Equal(LedgerResult.Success, r));
        Assert.Equal((60m, 5m, 4m), (await shop.StockAsync(goods.A), await shop.DamagedAsync(goods.A), await shop.StockAsync(goods.B)));
        Assert.Equal("L1:40.000,L2:20.000", await db.SqlAsync(a.Id.Value, $"SELECT string_agg(batch_number || ':' || quantity, ',' ORDER BY batch_number) FROM stock_movements WHERE product_id = '{goods.A}' AND kind = 'receive'"));
        Assert.Equal((110m, 69m), ((await shop.GetAsync(order)).Order.Ordered, (await shop.GetAsync(order)).Order.Received));

        Assert.Equal(LedgerResult.NoExchangeRate, await buying.ReceiveAsync(a.Id, goods.Worker, Come(A(1)) with { Date = Today.AddDays(-6) }, None));
        // Refused: a tracked product without a batch, a batch without its date, expired goods, more than ordered (damaged goods count), another warehouse's worker, another company.
        Assert.Equal(LedgerResult.BatchRequired, await buying.ReceiveAsync(a.Id, goods.Worker, Come(A(1, batch: null)), None));
        Assert.Equal(LedgerResult.BatchRequired, await buying.ReceiveAsync(a.Id, goods.Worker, Come(new ReceiptLineRequest(lines[goods.B], "X", null, 1, 0)), None));
        Assert.Equal(LedgerResult.BatchRequired, await buying.ReceiveAsync(a.Id, goods.Worker, Come(A(1, expiry: Today.AddDays(-1))), None));
        Assert.Equal(LedgerResult.MoreThanOrdered, await buying.ReceiveAsync(a.Id, goods.Worker, Come(A(20), A(16, batch: "L3")), None));
        Assert.Equal(LedgerResult.InvalidData, await buying.ReceiveAsync(a.Id, goods.Worker, Come(new ReceiptLineRequest(Guid.NewGuid(), null, null, 1, 0)), None));
        Assert.Equal(LedgerResult.Forbidden, await buying.ReceiveAsync(a.Id, a.Finance, Come(A(1)), None));
        Assert.Equal(60m, await shop.StockAsync(goods.A));   // a refused receipt leaves nothing behind
        var branch = shop.Order(new PurchaseLineRequest(goods.B, 5, 1)) with { WarehouseId = goods.Branch };
        await buying.SaveOrderAsync(a.Id, a.Finance, branch, None);
        Assert.Equal(LedgerResult.NotFound, await buying.ReceiveAsync(a.Id, goods.Worker, first with { Id = Guid.NewGuid(), OrderId = branch.Id }, None));
        var draft = shop.Order(new PurchaseLineRequest(goods.B, 5, 1));
        await buying.SaveOrderAsync(a.Id, a.Finance, draft, None);
        Assert.Equal(LedgerResult.WrongState, await buying.ReceiveAsync(a.Id, goods.Worker, first with { Id = Guid.NewGuid(), OrderId = draft.Id }, None));

        // Two different receipts at the same moment never bring more than was ordered: 35 are missing, each brings 20.
        var both = await Task.WhenAll(Enumerable.Range(0, 2).Select(_ => buying.ReceiveAsync(a.Id, goods.Worker, Come(A(20)), None)));
        Assert.Equal([LedgerResult.Success, LedgerResult.MoreThanOrdered], both.Order());
        // The supplier sends more: only an approver allows it, and never less than what came.
        Assert.Equal(LedgerResult.Forbidden, await buying.ChangeQuantityAsync(a.Id, goods.Central, order, lines[goods.A], new PurchaseQuantityRequest(200, "Bonus"), None));
        Assert.Equal(LedgerResult.InvalidData, await buying.ChangeQuantityAsync(a.Id, a.Finance, order, lines[goods.A], new PurchaseQuantityRequest(84, "Less"), None));
        Assert.Equal(LedgerResult.Success, await buying.ChangeQuantityAsync(a.Id, a.Finance, order, lines[goods.A], new PurchaseQuantityRequest(120, "Agreed"), None));
        Assert.Equal((250m, "P-A: 100 -> 120. Agreed"), ((await shop.GetAsync(order)).Order.Total, (await shop.GetAsync(order)).Events[^1].Note));
        Assert.Equal(LedgerResult.WrongState, await shop.StatusAsync(order, "cancelled", 2, central: true, note: "Goods came"));

        // Back once and whole; not when the goods have left.
        var back = new ReverseDocumentRequest(Guid.NewGuid(), Today, "Wrong order");
        await db.SqlAsync(a.Id.Value, $"SELECT stock_move('{a.Id.Value}', '{goods.Main}', '{goods.B}', -1, 'issue', NULL, 'order', gen_random_uuid(), NULL, NULL, false, NULL)");
        Assert.Equal(LedgerResult.StockGone, await buying.ReverseReceiptAsync(a.Id, goods.Worker, first.Id, back, None));
        Assert.Equal(80m, await shop.StockAsync(goods.A));
        await db.SqlAsync(a.Id.Value, $"SELECT stock_move('{a.Id.Value}', '{goods.Main}', '{goods.B}', 1, 'return_in', NULL, 'return', gen_random_uuid(), NULL, NULL, false, NULL)");
        foreach (var _ in new[] { 1, 2 }) Assert.Equal(LedgerResult.Success, await buying.ReverseReceiptAsync(a.Id, goods.Worker, first.Id, back, None));
        Assert.Equal(LedgerResult.AlreadyReversed, await buying.ReverseReceiptAsync(a.Id, goods.Worker, first.Id, back with { Id = Guid.NewGuid() }, None));
        Assert.Equal(LedgerResult.InvalidData, await buying.ReverseReceiptAsync(a.Id, goods.Worker, back.Id, back with { Id = Guid.NewGuid() }, None));
        Assert.Equal((20m, 0m, 0m), (await shop.StockAsync(goods.A), await shop.DamagedAsync(goods.A), await shop.StockAsync(goods.B)));
        Assert.Equal(0L, await db.SqlAsync(a.Id.Value, "SELECT count(*) FROM (SELECT s.product_id FROM warehouse_stock s JOIN stock_batches b USING (tenant_id, warehouse_id, product_id) GROUP BY s.product_id, s.quantity HAVING sum(b.quantity) <> s.quantity) x"));

        var (_, receipts) = await buying.ListReceiptsAsync(a.Id, a.Manager, order, supplier, null, null, null, None);
        Assert.Equal(3, receipts!.Count);
        Assert.Equal((-64m, -5m, first.Id), (receipts[0].Quantity, receipts[0].Damaged, receipts[0].ReversesId!.Value));
        Assert.Equal(3, (await buying.GetReceiptAsync(a.Id, goods.Worker, first.Id, None)).Receipt!.Items.Count);
        foreach (var sql in new[] { "UPDATE goods_receipt_items SET quantity = 1", "DELETE FROM goods_receipts" })
            Assert.Equal(PostgresErrorCodes.RestrictViolation, (await Assert.ThrowsAsync<PostgresException>(() => db.SqlAsync(a.Id.Value, sql))).SqlState);
        Assert.Equal((1, 1, 0, 1), ((await buying.SummaryAsync(a.Id, a.Finance, None)).Summary! is var s ? (s.ActiveSuppliers, s.OpenOrders, s.AwaitingApproval, s.AwaitingGoods) : default));
        Assert.Equal([(goods.Main, true)], (await buying.OptionsAsync(a.Id, goods.Worker, None)).Options!.Warehouses.Select(w => (w.Id, w.MayReceive)));
        Assert.Equal(LedgerResult.NotFound, (await buying.GetReceiptAsync(b.Id, b.Finance, first.Id, None)).Result);
        foreach (var table in new[] { "goods_receipts", "goods_receipt_items" }) Assert.Equal(0L, await db.SqlAsync(b.Id.Value, $"SELECT count(*) FROM {table}"));
    }
}
