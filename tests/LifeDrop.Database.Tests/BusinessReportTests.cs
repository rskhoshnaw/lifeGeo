using LifeDrop.Application.Accounting;
using LifeDrop.Infrastructure.Accounting;
using LifeDrop.Infrastructure.Roles;
using Xunit;

namespace LifeDrop.Database.Tests;

// Plan step 5.166: how old the debts are, and what was earned on the goods.
public class BusinessReportTests
{
    private static readonly CancellationToken None = CancellationToken.None;
    private static DateOnly Today => ErpShop.Today;
    private static BusinessReports Service(ErpShop shop) => new(new PostgresBusinessReportStore(shop.App), new PostgresPermissionStore(shop.App), TimeProvider.System);

    [Fact]
    public async Task Ageing_PutsWhatIsOpenByItsAge_AndKeepsTheArea()
    {
        await using var shop = await ErpShop.OpenAsync(started: false);
        var a = shop.A;
        var second = Guid.NewGuid();
        await shop.SqlAsync($"INSERT INTO customers (id, tenant_id, type, code, name, status, approval_status, owner_user_id) VALUES ('{second}', '{a.Id.Value}', 'Pharmacy', 'C2', 'Second', 'no_location', 'approved', '{a.Sales.Value}')");
        foreach (var (customer, currency, kind, amount, days) in new[]
                 { (shop.Customer, "IQD", "invoice", 100, 90), (shop.Customer, "IQD", "invoice", 200, 31), (shop.Customer, "IQD", "invoice", 400, 30), (shop.Customer, "IQD", "payment", -150, 2), (second, "USD", "invoice", 7, 61), (second, "IQD", "payment", -30, 1) })
            await shop.SqlAsync($"INSERT INTO customer_ledger (tenant_id, customer_id, currency, entry_kind, amount, created_at) VALUES ('{a.Id.Value}', '{customer}', '{currency}', '{kind}', {amount}, now() - interval '{days} days')");
        await shop.SqlAsync($"INSERT INTO customer_credit_terms (tenant_id, customer_id, payment_days, updated_by) VALUES ('{a.Id.Value}', '{shop.Customer}', 30, '{a.Finance.Value}')");

        var report = (await Service(shop).AgeingAsync(a.Id, a.Finance, None)).Report!;
        Assert.Equal([new AgeingRowDto(shop.Customer, "C1", "Pharmacy", null, "IQD", 400, 150, 0, 550, 150, Today.AddDays(-31)), new AgeingRowDto(second, "C2", "Second", null, "USD", 0, 0, 7, 7, 0, Today.AddDays(-61))], report.Rows);
        Assert.Equal([new AgeingTotalDto("IQD", 1, 400, 150, 0, 550, 150, 1, 1, 0), new AgeingTotalDto("USD", 1, 0, 0, 7, 7, 0, 0, 0, 1)], report.Totals);
        Assert.Equal(550m, await shop.SqlAsync($"SELECT sum(amount) FROM customer_ledger WHERE customer_id = '{shop.Customer}'"));   // what the report says is the balance

        // Whoever sees only his own customers sees only their debts; a driver none; another company nothing.
        await shop.SqlAsync($"UPDATE roles SET data_scope = 'own' WHERE tenant_id = '{a.Id.Value}' AND id IN (SELECT role_id FROM user_roles WHERE user_id = '{a.Sales.Value}')");
        Assert.Equal(["C2"], (await Service(shop).AgeingAsync(a.Id, a.Sales, None)).Report!.Rows.Select(r => r.Code));
        Assert.Equal(LedgerResult.Forbidden, (await Service(shop).AgeingAsync(a.Id, shop.Driver, None)).Result);
        Assert.Empty((await Service(shop).AgeingAsync(shop.B.Id, shop.B.Finance, None)).Report!.Rows);
    }

    [Fact]
    public async Task Profitability_AgreesWithTheBooks()
    {
        await using var shop = await ErpShop.OpenAsync();
        var (a, goods) = (shop.A, shop.Goods);
        await shop.SqlAsync($"UPDATE products SET manufacturer = 'Maker' WHERE id = '{goods.A}'");
        await shop.BuyAsync("IQD", (goods.A, 100, 0, 100), (goods.B, 50, 0, 40));
        var first = await shop.SellAsync(goods.A, 10, 150, bonus: 1);
        await shop.DeliverAsync(first, 8);                                               // sales 1,200, cost 900 (the bonus too)
        await shop.DeliverAsync(await shop.SellAsync(goods.B, 5, 2, currency: "USD"), 5); // 10 dollars at 1,500 = 15,000, cost 200
        await shop.SellAsync(goods.A, 3, 150);                                           // not delivered: nothing earned yet
        await shop.GiveBackAsync(first, goods.A, 2, 150, "warehouse");                   // -300, cost back 200
        await shop.GiveBackAsync(first, goods.A, 1, 150, "damaged");                     // -150, the goods are lost

        var report = (await Service(shop).ProfitabilityAsync(a.Id, a.Finance, Today, Today, "product", None)).Report!;
        Assert.Equal(["P-B 1 5 15000 200 14800", "P-A 1 5 750 700 50"], report.Rows.Select(r => $"{r.Code} {r.Orders} {r.Quantity:0} {r.Sales:0} {r.Cost:0} {r.Profit:0}"));
        Assert.Equal((2L, 15_750m, 900m, 14_850m, false), (report.Total.Orders, report.Total.Sales, report.Total.Cost, report.Total.Profit, report.Total.Missing));
        var books = (await new Statements(new PostgresStatementStore(shop.App), new PostgresPermissionStore(shop.App)).ProfitAsync(a.Id, a.Finance, Today, Today, None)).Statement!.Totals;
        Assert.Equal((report.Total.Sales, report.Total.Profit), (books.NetSales, books.GrossProfit));

        // Every way to group adds up to the same; goods without a maker stand in a line of their own.
        foreach (var by in BusinessReports.Groups)
        {
            var other = (await Service(shop).ProfitabilityAsync(a.Id, a.Manager, Today, Today, by, None)).Report!;
            Assert.Equal((report.Total, report.Total.Sales, report.Total.Cost), (other.Total, other.Rows.Sum(r => r.Sales), other.Rows.Sum(r => r.Cost)));
        }
        Assert.Equal([null, "Maker"], (await Service(shop).ProfitabilityAsync(a.Id, a.Finance, Today, Today, "manufacturer", None)).Report!.Rows.Select(r => r.Name));

        // Goods nobody knows the cost of are marked.
        await shop.Orders.SetStockAsync(a.Id, a.Manager, goods.Main, goods.C, 10, null, None);
        await shop.DeliverAsync(await shop.SellAsync(goods.C, 1, 50), 1);
        report = (await Service(shop).ProfitabilityAsync(a.Id, a.Finance, Today, Today, null, None)).Report!;
        Assert.Equal(["P-C"], report.Rows.Where(r => r.Missing).Select(r => r.Code));

        foreach (var user in new[] { a.Sales, goods.Worker, goods.Central }) Assert.Equal(LedgerResult.Forbidden, (await Service(shop).ProfitabilityAsync(a.Id, user, Today, Today, "product", None)).Result);
        Assert.Equal((LedgerResult.InvalidData, LedgerResult.InvalidData), ((await Service(shop).ProfitabilityAsync(a.Id, a.Finance, Today, Today, "name; --", None)).Result, (await Service(shop).ProfitabilityAsync(a.Id, a.Finance, Today, Today.AddDays(-1), "product", None)).Result));
        Assert.Empty((await Service(shop).ProfitabilityAsync(shop.B.Id, shop.B.Finance, Today, Today, "product", None)).Report!.Rows);
    }
}
