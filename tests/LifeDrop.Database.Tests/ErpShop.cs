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

// A company at work for the tests of the automatic entries (steps 5.158 and after): goods, a driver, a customer, a supplier and two boxes. Everything is done by the stores the API uses, as the
// restricted role of the API. The entries are dated by the database, so these tests live on the day they run.
internal sealed record ErpShop(MigratedSchema Db, NpgsqlDataSource App, ErpCompany A, ErpCompany B, ErpGoods Goods, UserId Driver, Guid Customer, Guid Supplier, Purchasing Buying, Payables Owing, ProductCosts Costs, Treasury Money) : IAsyncDisposable
{
    private static readonly CancellationToken None = CancellationToken.None;
    public static DateOnly Today => LifeDrop.Application.Visits.IraqCalendar.Today(TimeProvider.System);

    public PostgresOrderStore Orders { get; } = new(App);
    public PostgresPaymentStore Payments { get; } = new(App);
    public PostgresReturnStore Returns { get; } = new(App);
    public PostgresTransferStore Transfers { get; } = new(App);
    public ValueTask DisposeAsync() => Db.DisposeAsync();
    public Task<object?> SqlAsync(string sql) => Db.SqlAsync(A.Id.Value, sql);
    public Task StartAsync() => SqlAsync($"UPDATE accounting_settings SET posting_enabled = true, start_date = '{Today:yyyy-MM-dd}'");
    // What one account holds in its own currency; above zero = debit.
    public async Task<decimal> GlAsync(string key, string currency = "IQD") => (decimal)(await SqlAsync($"SELECT coalesce(sum(CASE WHEN l.debit > 0 THEN l.amount ELSE -l.amount END), 0) FROM journal_lines l JOIN gl_accounts a ON a.id = l.account_id WHERE a.system_key = '{key}' AND l.currency = '{currency}'"))!;
    public async Task<decimal> CashAsync(string name) => (await Money.ListAccountsAsync(A.Id, A.Finance, None)).Rows.Single(x => x.Name == name).Balance;
    public async Task<long> EntriesAsync() => (long)(await SqlAsync("SELECT count(*) FROM journal_entries WHERE kind = 'auto'"))!;

    // The books say the same as the lists of the program: customers, suppliers, goods in the warehouse, on the road and with drivers, invoices of undelivered orders, goods without a bill.
    public async Task ReconcileAsync()
    {
        foreach (var currency in new[] { "IQD", "USD" })
        {
            Assert.Equal((decimal)(await SqlAsync($"SELECT coalesce(sum(l.amount), 0) FROM customer_ledger l LEFT JOIN orders o ON o.id = l.order_id LEFT JOIN warehouses w ON w.id = o.warehouse_id WHERE l.currency = '{currency}' AND (w.kind IS DISTINCT FROM 'wholesaler' OR l.payment_id IS NOT NULL)"))!, await GlAsync("receivable", currency));
            Assert.Equal(-(decimal)(await SqlAsync($"SELECT coalesce(sum(amount), 0) FROM supplier_ledger WHERE currency = '{currency}'"))!, await GlAsync("payable", currency));
        }
        Assert.Equal((decimal)(await SqlAsync("SELECT coalesce(sum(value), 0) FROM product_costs"))!, await GlAsync("inventory"));
        Assert.Equal(-(decimal)(await SqlAsync("SELECT coalesce(sum(v.value), 0) FROM stock_movement_values v JOIN stock_movements m ON m.id = v.movement_id JOIN orders o ON o.id = m.ref_id AND m.ref_type = 'order' WHERE o.status IN ('handed_over', 'picked_up', 'on_the_way')"))!, await GlAsync("stock_with_driver"));
        Assert.Equal(-(decimal)(await SqlAsync("SELECT coalesce(sum(v.value), 0) FROM stock_movement_values v JOIN stock_movements m ON m.id = v.movement_id JOIN stock_transfers t ON t.id = m.ref_id AND m.ref_type = 'transfer' WHERE t.status = 'sent'"))!, await GlAsync("stock_in_transit"));
        Assert.Equal(-(decimal)(await SqlAsync("SELECT coalesce(sum(l.amount), 0) FROM customer_ledger l JOIN orders o ON o.id = l.order_id JOIN warehouses w ON w.id = o.warehouse_id WHERE w.kind = 'company' AND l.payment_id IS NULL AND l.entry_kind IN ('invoice', 'adjustment') AND o.status NOT IN ('delivered', 'delivery_failed')"))!, await GlAsync("undelivered_sales"));
        Assert.Equal(-(decimal)(await SqlAsync("SELECT coalesce(sum(round(billable_quantity(i.tenant_id, i.id) * i.unit_cost, 3)), 0) FROM goods_receipt_items i JOIN goods_receipts r ON r.id = i.receipt_id WHERE r.reverses_id IS NULL AND NOT EXISTS (SELECT 1 FROM goods_receipts x WHERE x.reverses_id = r.id)"))!, await GlAsync("received_not_billed"));
        Assert.Equal(0L, await SqlAsync("SELECT count(*) FROM (SELECT 1 FROM journal_lines GROUP BY entry_id HAVING sum(debit) <> sum(credit)) x"));
    }

    public async Task<(Guid Receipt, Dictionary<Guid, Guid> Lines)> BuyAsync(string currency, params (Guid Product, decimal Good, decimal Damaged, decimal Price)[] items)
    {
        var order = new PurchaseOrderRequest(Guid.NewGuid(), null, Supplier, Goods.Main, currency, Today, null, null, items.Select(i => new PurchaseLineRequest(i.Product, i.Good + i.Damaged, i.Price)).ToList());
        Assert.Equal(LedgerResult.Success, await Buying.SaveOrderAsync(A.Id, A.Finance, order, None));
        foreach (var status in new[] { "submitted", "approved" }) Assert.Equal(LedgerResult.Success, await Buying.SetOrderStatusAsync(A.Id, A.Finance, order.Id, new PurchaseStatusRequest(status, null, 1), None));
        var lines = (await Buying.GetOrderAsync(A.Id, A.Finance, order.Id, None)).Order!.Items.ToDictionary(x => x.ProductId, x => x.Id);
        var receipt = new GoodsReceiptRequest(Guid.NewGuid(), order.Id, Today, null, null, items.Select(i => new ReceiptLineRequest(lines[i.Product], "L1", Today.AddYears(1), i.Good, i.Damaged)).ToList());
        Assert.Equal(LedgerResult.Success, await Buying.ReceiveAsync(A.Id, Goods.Worker, receipt, None));
        return (receipt.Id, (await Buying.GetReceiptAsync(A.Id, A.Finance, receipt.Id, None)).Receipt!.Items.ToDictionary(x => x.ProductId, x => x.Id));
    }

    // An order of one product, with its invoice, up to the driver being on his way.
    public async Task<Guid> SellAsync(Guid product, decimal quantity, decimal price, decimal bonus = 0, string currency = "IQD", bool onTheWay = true, Guid? warehouse = null)
    {
        var (result, order) = await Orders.CreateAsync(A.Id, A.Sales, new NewOrder(Customer, warehouse ?? Goods.Main, null, Guid.NewGuid(), currency, quantity * price, null, [new PricedLine(product, "P", "Product", "box", quantity, price, price, quantity * price, [])]), None);
        Assert.Equal(OrderResult.Success, result);
        Assert.Equal(OrderResult.Success, await Orders.FinalizeAsync(A.Id, A.Sales, order!.Id, 0, [new FinalizeLineRequest(1, bonus, "L1", Today.AddYears(1))], null, None));
        if (onTheWay) await SendAsync(order.Id, quantity);
        return order.Id;
    }
    public async Task SendAsync(Guid order, decimal quantity)
    {
        Assert.Equal(OrderResult.Success, await Orders.StartPreparingAsync(A.Id, Goods.Worker, order, None));
        Assert.Equal(OrderResult.Success, await Orders.MarkReadyAsync(A.Id, Goods.Worker, order, [new PreparedLineRequest(1, quantity)], None));
        // Goods without a batch: the sales manager has let this order go (step 5.170).
        await SqlAsync($"INSERT INTO work_requests (id, tenant_id, company_id, kind, order_id, title, payload, status, requested_by, decided_by, decided_at) SELECT gen_random_uuid(), '{A.Id.Value}', id, 'unbatched_handover', '{order}', 'Order', '{{}}', 'approved', '{Goods.Worker.Value}', '{A.Sales.Value}', now() FROM companies WHERE tenant_id = '{A.Id.Value}' LIMIT 1");
        Assert.Equal(OrderResult.Success, await Orders.HandOverAsync(A.Id, Goods.Worker, order, Driver.Value, None));
        foreach (var step in new[] { "pickup", "depart" }) Assert.Equal(OrderResult.Success, await Orders.DriverStepAsync(A.Id, Driver, order, step, null, None));
    }
    public Task<OrderResult> DeliverAsync(Guid order, decimal quantity) => Orders.DeliverAsync(A.Id, Driver, order, "Ali", null, [new DeliveredLineRequest(1, quantity, "Less")], null, None);
    public async Task<Guid> PayAsync(decimal amount, string status = "collected", string currency = "IQD", string direction = "in", string method = "cash")
    {
        var (result, payment) = await Payments.CreateAsync(A.Id, A.Sales, new NewPayment(Customer, null, method, currency, amount, method == "cash" ? null : "R-1", null, Guid.NewGuid(), direction), status, false, None);
        Assert.Equal(PaymentResult.Success, result);
        return payment!.Id;
    }
    public async Task GiveBackAsync(Guid order, Guid product, decimal quantity, decimal price, string destination)
    {
        var (result, back) = await Returns.CreateAsync(A.Id, A.Sales, new NewReturn(Customer, order, Goods.Main, "IQD", quantity * price, null, Guid.NewGuid(), [new NewReturnLine(product, "P", "Product", "box", quantity, price, quantity * price, "other", destination)]), None);
        Assert.Equal(ReturnResult.Success, result);
        Assert.Equal(ReturnResult.Success, await Returns.ApproveAsync(A.Id, A.Sales, back!.Id, null, null, None));
    }
    public ReverseDocumentRequest Back() => new(Guid.NewGuid(), Today, "Mistake");

    public static async Task<ErpShop> OpenAsync(bool started = true)
    {
        var db = await MigratedSchema.CreateAsync();
        var (a, b) = (await ErpCompany.AddAsync(db, "a"), await ErpCompany.AddAsync(db, "b"));
        var goods = await ErpGoods.AddAsync(db, a, "a");
        var (driver, customer) = (new UserId(Guid.NewGuid()), Guid.NewGuid());
        await db.SqlAsync(a.Id.Value, $"""
            INSERT INTO users (id, tenant_id, email) VALUES ('{driver.Value}', '{a.Id.Value}', 'driver@a.test');
            INSERT INTO user_roles (tenant_id, user_id, role_id) SELECT '{a.Id.Value}', '{driver.Value}', id FROM roles WHERE tenant_id = '{a.Id.Value}' AND name = 'Driver';
            INSERT INTO customers (id, tenant_id, type, code, name, status, approval_status) VALUES ('{customer}', '{a.Id.Value}', 'Pharmacy', 'C1', 'Pharmacy', 'no_location', 'approved');
            """);
        var app = await db.AsAppRoleAsync();
        var (permissions, clock) = (new PostgresPermissionStore(app), TimeProvider.System);
        Assert.Equal(AccountingResult.Success, (await new AccountingFoundation(new PostgresAccountingFoundationStore(app), permissions, clock).AddRateAsync(a.Id, a.Finance, new AddExchangeRateRequest(Today.AddDays(-3), 1500, null), None)).Result);
        var money = new Treasury(new PostgresTreasuryStore(app), permissions, clock);
        foreach (var (name, currency) in new[] { ("Box", "IQD"), ("Dollars", "USD") })
        {
            var id = Guid.NewGuid();
            Assert.Equal(LedgerResult.Success, await money.CreateAccountAsync(a.Id, a.Finance, new CreateMoneyAccountRequest(id, "cash", name, null, null, currency), None));
            Assert.Equal(LedgerResult.Success, await money.SetDefaultAsync(a.Id, a.Finance, new SetMoneyDefaultRequest("cash", currency, id), None));
        }
        var buying = new Purchasing(new PostgresPurchasingStore(app), permissions, clock);
        var supplier = new SupplierRequest(Guid.NewGuid(), "Medica", null, null, null, null, 30, "IQD", null, null);
        Assert.Equal(LedgerResult.Success, await buying.SaveSupplierAsync(a.Id, a.Finance, supplier, true, None));
        var shop = new ErpShop(db, app, a, b, goods, driver, customer, supplier.Id, buying, new Payables(new PostgresPayablesStore(app), permissions, clock), new ProductCosts(new PostgresProductCostStore(app), permissions, clock), money);
        if (started) await shop.StartAsync();
        return shop;
    }
}
