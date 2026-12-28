using LifeDrop.Application.Accounting;
using LifeDrop.Application.Orders;
using LifeDrop.Infrastructure.Accounting;
using LifeDrop.Infrastructure.Roles;
using Xunit;

namespace LifeDrop.Database.Tests;

// Plan step 5.164: the credit limit and the payment days of a customer. They warn and refuse nothing.
public class CustomerCreditTests
{
    private static readonly CancellationToken None = CancellationToken.None;
    private static DateOnly Today => ErpShop.Today;

    private static CustomerCredit Service(ErpShop shop) => new(new PostgresCustomerCreditStore(shop.App), new PostgresPermissionStore(shop.App), new LifeDrop.Infrastructure.Customers.PostgresCustomerStore(shop.App));
    private static Task<object?> LedgerAsync(ErpShop shop, string kind, decimal amount, int daysAgo, string currency = "IQD", Guid? order = null) =>
        shop.SqlAsync($"INSERT INTO customer_ledger (tenant_id, customer_id, currency, entry_kind, amount, order_id, created_at) VALUES ('{shop.A.Id.Value}', '{shop.Customer}', '{currency}', '{kind}', {amount}, {(order is { } id ? $"'{id}'" : "NULL")}, now() - interval '{daysAgo} days')");
    private static async Task<IReadOnlyList<string>?> OrderAsync(ErpShop shop, decimal total)
    {
        var (result, order) = await shop.Orders.CreateAsync(shop.A.Id, shop.A.Sales, new NewOrder(shop.Customer, shop.Goods.Main, null, Guid.NewGuid(), "IQD", total, null, [new PricedLine(shop.Goods.A, "P", "Product", "box", 1, total, total, total, [])]), None);
        Assert.Equal(OrderResult.Success, result);   // a warning never refuses
        return order!.CreditWarnings;
    }

    [Fact]
    public async Task OpenItems_PayTheOldestFirstAndAddUpToTheBalance()
    {
        await using var shop = await ErpShop.OpenAsync(started: false);
        var a = shop.A;
        var credit = Service(shop);
        var (linked, other) = (Guid.NewGuid(), Guid.NewGuid());
        await LedgerAsync(shop, "invoice", 1000, 60);
        await LedgerAsync(shop, "invoice", 500, 40, order: linked);
        await LedgerAsync(shop, "adjustment", -100, 38, order: linked);   // delivered less
        await LedgerAsync(shop, "payment", -150, 37, order: linked);      // paid for this one
        await LedgerAsync(shop, "invoice", 700, 5, order: other);
        await LedgerAsync(shop, "payment", -1100, 1);                     // not for one invoice: 1000 for the oldest, 100 for the next
        await LedgerAsync(shop, "invoice", 9, 45, "USD");
        async Task<string> OpenAsync(int daysAgo) => (string)(await shop.SqlAsync($"SELECT coalesce(string_agg(currency || trim_scale(amount) || ':' || trim_scale(remaining) || ':' || ('{Today:yyyy-MM-dd}'::date - item_date) || ':' || coalesce(('{Today:yyyy-MM-dd}'::date - due_date)::text, '-'), ' ' ORDER BY currency, item_date), '') FROM customer_open_items('{a.Id.Value}', NULL, '{Today.AddDays(-daysAgo):yyyy-MM-dd}')"))!;
        Assert.Equal("IQD1000:0:60:- IQD250:150:40:- IQD700:700:5:- USD9:9:45:-", await OpenAsync(0));
        Assert.Equal("IQD1000:1000:60:- IQD500:500:40:- USD9:9:45:-", await OpenAsync(39));   // as it was then

        // Without terms nothing is late and nothing is over; with 30 days only what is left of the second invoice.
        var state = (await credit.GetAsync(a.Id, a.Finance, shop.Customer, None)).Credit!;
        Assert.Equal((null, null, null), (state.LimitIqd, state.PaymentDays, state.UpdatedBy));
        Assert.Equal((850m, 0m, 0m, null, false), (state.Currencies[0].Balance, state.Currencies[0].OpenOrders, state.Currencies[0].Overdue, state.Currencies[0].Limit, state.Currencies[0].OverLimit));
        Assert.Null(await OrderAsync(shop, 200));
        Assert.Equal(LedgerResult.Success, await credit.SetAsync(a.Id, a.Finance, shop.Customer, new CreditTermsRequest(1050, null, 30), None));
        state = (await credit.GetAsync(a.Id, a.Sales, shop.Customer, None)).Credit!;
        Assert.Equal((1050m, 30, "finance@a.test"), (state.LimitIqd, state.PaymentDays, state.UpdatedBy));
        Assert.Equal(new CreditStateDto("IQD", 850, 200, 150, Today.AddDays(-10), 1050), state.Currencies[0]);
        Assert.Equal(new CreditStateDto("USD", 9, 0, 9, Today.AddDays(-15), null), state.Currencies[1]);
        Assert.False(state.Currencies[0].OverLimit);   // exactly the limit

        // The next order is over it: it is placed, with both warnings; without the late invoices only the limit; a limit of nothing means cash.
        Assert.Equal(["over_limit", "overdue"], await OrderAsync(shop, 1));
        Assert.Equal(LedgerResult.Success, await credit.SetAsync(a.Id, a.Finance, shop.Customer, new CreditTermsRequest(0, null, null), None));
        Assert.Equal(["over_limit"], await OrderAsync(shop, 1));
        Assert.Equal(LedgerResult.Success, await credit.SetAsync(a.Id, a.Finance, shop.Customer, new CreditTermsRequest(null, null, null), None));
        Assert.Null(await OrderAsync(shop, 1));
        Assert.Equal(850m, await shop.SqlAsync("SELECT sum(amount) FROM customer_ledger WHERE currency = 'IQD'"));   // no balance changed
        Assert.Equal(3L, await shop.SqlAsync("SELECT count(*) FROM audit_logs WHERE action = 'customer.credit_changed'"));

        foreach (var bad in new[] { new CreditTermsRequest(-1, null, null), new CreditTermsRequest(null, 0.0001m, null), new CreditTermsRequest(null, null, 366), new CreditTermsRequest(null, null, -1) })
            Assert.Equal(LedgerResult.InvalidData, await credit.SetAsync(a.Id, a.Finance, shop.Customer, bad, None));
        Assert.Equal((LedgerResult.Forbidden, LedgerResult.NotFound), (await credit.SetAsync(a.Id, a.Sales, shop.Customer, new CreditTermsRequest(1, null, null), None), await credit.SetAsync(a.Id, a.Finance, Guid.NewGuid(), new CreditTermsRequest(1, null, null), None)));
        Assert.Equal((LedgerResult.NotFound, LedgerResult.NotFound), ((await credit.GetAsync(shop.B.Id, shop.B.Finance, shop.Customer, None)).Result, await credit.SetAsync(shop.B.Id, shop.B.Finance, shop.Customer, new CreditTermsRequest(1, null, null), None)));
        Assert.Equal(LedgerResult.Forbidden, (await credit.GetAsync(a.Id, shop.Driver, shop.Customer, None)).Result);
    }
}
