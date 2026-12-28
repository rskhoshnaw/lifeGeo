using LifeDrop.Application.Catalog;
using LifeDrop.Application.Orders;
using LifeDrop.Domain.Common;
using LifeDrop.Infrastructure.Catalog;
using LifeDrop.Infrastructure.Customers;
using LifeDrop.Infrastructure.Orders;
using LifeDrop.Infrastructure.Roles;
using LifeDrop.Infrastructure.Visits;
using Xunit;

namespace LifeDrop.Database.Tests;

// Plan step 5.168: the server searches and counts all orders, and a product has a barcode.
public class OrderSearchTests
{
    private static readonly CancellationToken None = CancellationToken.None;
    private static (OrderService Orders, CatalogService Catalog) Services(ErpShop shop)
    {
        var (permissions, customers) = (new PostgresPermissionStore(shop.App), new PostgresCustomerStore(shop.App));
        var visibility = new PriceVisibility(new PostgresPriceVisibilityStore(shop.App), permissions);
        return (new OrderService(new PostgresOrderStore(shop.App), new PostgresProductStore(shop.App), permissions, customers, new PostgresVisitStore(shop.App), TimeProvider.System, visibility),
            new CatalogService(new PostgresProductStore(shop.App), permissions, customers, TimeProvider.System, visibility));
    }

    [Fact]
    public async Task Orders_AreFoundAndCounted_OverAllOfThem_InsideTheAreaOfTheReader()
    {
        await using var shop = await ErpShop.OpenAsync(started: false);
        var (a, goods) = (shop.A, shop.Goods);
        var service = Services(shop).Orders;
        await shop.Orders.SetStockAsync(a.Id, a.Manager, goods.Main, goods.A, 100, null, None);
        var delivered = await shop.SellAsync(goods.A, 2, 100);
        await shop.DeliverAsync(delivered, 2);
        var driving = await shop.SellAsync(goods.A, 3, 100);
        var placed = await shop.SellAsync(goods.A, 4, 100, onTheWay: false);
        await shop.SqlAsync($"INSERT INTO payments (tenant_id, number, customer_id, order_id, method, currency, amount, received_by, recorded_by, status, client_ref) SELECT tenant_id, 900 + number, customer_id, id, 'cash', 'IQD', CASE WHEN id = '{delivered}' THEN 200 ELSE 1 END, created_by, created_by, 'collected', gen_random_uuid() FROM orders WHERE id IN ('{delivered}', '{driving}')");
        await shop.SqlAsync($"UPDATE orders SET created_at = '2026-01-31T21:30:00Z' WHERE id = '{placed}'");   // 00:30 of the first of February in Iraq

        async Task<List<Guid>> Find(OrderListFilter filter) { var (result, rows) = await service.ListAsync(a.Id, a.Manager, filter, null, null, null, None); Assert.Equal(OrderResult.Success, result); return [.. rows.Select(r => r.Id)]; }
        var number = (await service.GetAsync(a.Id, a.Manager, driving, None)).Order!.Number;
        Assert.Equal([driving], await Find(new(Text: number.ToLowerInvariant())));
        Assert.Equal([driving], await Find(new(Text: string.Concat(number.Select(c => char.IsAsciiDigit(c) ? (char)('۰' + c - '0') : c)))));   // typed with Persian digits
        Assert.Equal(3, (await Find(new(Text: "pharm"))).Count);
        Assert.Empty(await Find(new(Text: "%")));                       // a sign is a sign, not "everything"
        Assert.Equal([delivered], await Find(new(Status: "delivered")));   // refused before this step, although the app asks for it
        Assert.Equal([driving], await Find(new(Status: "on_the_way")));
        Assert.Equal([delivered], await Find(new(Payment: "paid")));
        Assert.Equal([driving], await Find(new(Payment: "partial")));
        Assert.Equal([placed], await Find(new(Payment: "unpaid")));
        Assert.Equal([driving, delivered], await Find(new(DriverId: shop.Driver.Value)));
        Assert.Equal([placed], await Find(new(From: new DateOnly(2026, 2, 1), To: new DateOnly(2026, 2, 1))));
        Assert.Empty(await Find(new(To: new DateOnly(2026, 1, 31))));
        Assert.Empty(await Find(new(SellerId: shop.Driver.Value)));

        // The counts are of the same filter, without the status.
        var counts = (await service.CountAsync(a.Id, a.Manager, new(), None)).Counts!;
        Assert.Equal((3L, "delivered 1, on_the_way 1, placed 1"), (counts.Total, string.Join(", ", counts.Statuses.Select(s => $"{s.Status} {s.Count}"))));
        Assert.Equal([(a.Sales.Value, 3L)], counts.Sellers.Select(s => (s.Id, s.Count)));
        Assert.Equal([(shop.Driver.Value, 2L)], counts.Drivers.Select(s => (s.Id, s.Count)));
        counts = (await service.CountAsync(a.Id, a.Manager, new(DriverId: shop.Driver.Value, Payment: "paid"), None)).Counts!;
        Assert.Equal((1L, 1), (counts.Total, counts.Sellers.Count));

        // Only the area of the reader; nobody without the permission; nothing of another company; nonsense is refused.
        await shop.SqlAsync($"UPDATE roles SET data_scope = 'own' WHERE tenant_id = '{a.Id.Value}' AND id IN (SELECT role_id FROM user_roles WHERE user_id = '{a.Sales.Value}')");
        await shop.SqlAsync($"UPDATE orders SET created_by = '{a.Manager.Value}' WHERE id = '{placed}'");
        await shop.SqlAsync($"UPDATE customers SET owner_user_id = NULL WHERE id = '{shop.Customer}'");
        Assert.Equal(2, (await service.CountAsync(a.Id, a.Sales, new(), None)).Counts!.Total);
        Assert.Equal(2, (await service.ListAsync(a.Id, a.Sales, new(Text: "pharm"), null, null, null, None)).Items.Count);
        Assert.Equal(OrderResult.Forbidden, (await service.CountAsync(a.Id, new UserId(Guid.NewGuid()), new(), None)).Result);
        Assert.Equal(0, (await service.CountAsync(shop.B.Id, shop.B.Manager, new(), None)).Counts!.Total);
        foreach (var bad in new OrderListFilter[] { new(Status: "sent"), new(Payment: "late"), new(Text: new string('x', 101)), new(From: new DateOnly(2026, 2, 1), To: new DateOnly(2026, 1, 1)) })
            Assert.Equal((OrderResult.InvalidData, OrderResult.InvalidData), ((await service.CountAsync(a.Id, a.Manager, bad, None)).Result, (await service.ListAsync(a.Id, a.Manager, bad, null, null, null, None)).Result));
    }

    [Fact]
    public async Task ABarcode_BelongsToOneProduct_AndOldAppsDoNotEraseIt()
    {
        await using var shop = await ErpShop.OpenAsync(started: false);
        var (a, goods) = (shop.A, shop.Goods);
        var catalog = Services(shop).Catalog;
        Task<CatalogResult> Set(Guid product, string? barcode, string? notes = null) => catalog.SetDetailsAsync(a.Id, a.Sales, product, new ProductDetailsRequest(null, null, null, null, notes, Barcode: barcode), None);
        async Task<string?> Of(Guid product) => (await catalog.ListAsync(a.Id, a.Sales, true, null, None)).Items.Single(p => p.Id == product).Barcode;

        Assert.Equal(CatalogResult.Success, await Set(goods.A, " 6260152300017 "));
        Assert.Equal(CatalogResult.Success, await Set(goods.A, null, "Saved by an app that knows no barcode"));
        Assert.Equal("6260152300017", await Of(goods.A));
        Assert.Equal([goods.A], (await catalog.ListAsync(a.Id, a.Sales, false, "6260152300017", None)).Items.Select(p => p.Id));
        Assert.Equal(CatalogResult.DuplicateBarcode, await Set(goods.B, "6260152300017"));
        Assert.Equal(CatalogResult.InvalidData, await Set(goods.B, "12 34"));
        Assert.Equal(CatalogResult.InvalidData, await Set(goods.B, "123"));
        Assert.Equal(CatalogResult.Forbidden, await catalog.SetDetailsAsync(a.Id, goods.Worker, goods.B, new ProductDetailsRequest(null, null, null, null, null, Barcode: "1234"), None));
        Assert.Equal(CatalogResult.Success, await Set(goods.A, ""));
        Assert.Null(await Of(goods.A));
        Assert.Equal(CatalogResult.Success, await Set(goods.B, "6260152300017"));

        // Another company may sell the same goods.
        await shop.Db.SqlAsync(shop.B.Id.Value, $"INSERT INTO products (tenant_id, code, name, unit, currency, base_price, barcode) VALUES ('{shop.B.Id.Value}', 'X', 'X', 'box', 'IQD', 1, '6260152300017')");
    }
}
