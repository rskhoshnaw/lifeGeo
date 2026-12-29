using System.Text.Json;
using LifeDrop.Application.Accounting;
using LifeDrop.Application.Catalog;
using LifeDrop.Application.Customers;
using LifeDrop.Application.Orders;
using LifeDrop.Application.Personal;
using LifeDrop.Application.Reports;
using LifeDrop.Domain.Common;
using LifeDrop.Infrastructure.Catalog;
using LifeDrop.Infrastructure.Customers;
using LifeDrop.Infrastructure.Personal;
using LifeDrop.Infrastructure.Push;
using LifeDrop.Infrastructure.Reports;
using LifeDrop.Infrastructure.Roles;
using Npgsql;
using Xunit;

namespace LifeDrop.Database.Tests;

// Plan steps 5.172-5.176: imports, the figures beside a customer, what somebody keeps for himself, sales in detail, commissions and signatures.
public class SiteRestTests
{
    private static readonly CancellationToken None = CancellationToken.None;
    private static PostgresPermissionStore Rights(ErpShop s) => new(s.App);
    private static CustomerFigures Figures(ErpShop s) => new(new PostgresCustomerFiguresStore(s.App), Rights(s));
    private static PersonalDesk Desk(ErpShop s) => new(new PostgresPersonalStore(s.App), Rights(s), new PostgresCustomerStore(s.App));
    private static SalesDetail Sales(ErpShop s) => new(new PostgresSalesDetailStore(s.App), new PostgresReportStore(s.App), Rights(s));
    private static DateOnly Month => new(ErpShop.Today.Year, ErpShop.Today.Month, 1);

    // A user with one role, for the refusals.
    private static async Task<UserId> UserAsync(ErpShop s, string role)
    {
        var id = Guid.NewGuid();
        await s.SqlAsync($"INSERT INTO users (id, tenant_id, email) VALUES ('{id}', '{s.A.Id.Value}', '{role.ToLowerInvariant()}{id:N}@a.test'); INSERT INTO user_roles (tenant_id, user_id, role_id) SELECT '{s.A.Id.Value}', '{id}', id FROM roles WHERE tenant_id = '{s.A.Id.Value}' AND name = '{role}'");
        return new UserId(id);
    }

    [Fact]
    public async Task Figures_AreTheAccountAndOnlyForThoseWhoSeeMoney()
    {
        await using var shop = await ErpShop.OpenAsync(started: false);
        await shop.BuyAsync("IQD", (shop.Goods.B, 20, 0, 1000));
        await shop.DeliverAsync(await shop.SellAsync(shop.Goods.B, 5, 2000), 4);   // invoice 10,000, one box came back: 8,000
        var paid = await shop.PayAsync(3000);
        var ask = new CustomerFiguresRequest([shop.Customer, Guid.NewGuid()]);
        async Task<CustomerFiguresDto> SeenAsync(UserId who) => Assert.Single((await Figures(shop).FiguresAsync(shop.A.Id, who, ask, None)).Rows!);
        var row = await SeenAsync(shop.A.Finance);
        Assert.Equal((new CurrencyAmountDto("IQD", 5000), new CurrencyAmountDto("IQD", 8000)), (Assert.Single(row.Balance!), Assert.Single(row.Bought!)));
        // A payment that is taken back is not a purchase.
        Assert.Equal(Application.Payments.PaymentResult.Success, await shop.Payments.VoidAsync(shop.A.Id, shop.A.Finance, paid, "Mistake", true, None));
        row = await SeenAsync(shop.A.Finance);
        Assert.Equal((8000m, 8000m), (Assert.Single(row.Balance!).Amount, Assert.Single(row.Bought!).Amount));
        var office = await UserAsync(shop, "MarketingManager");
        if (await Rights(shop).GetAccessScopeAsync(shop.A.Id, office, Application.Roles.PermissionKeys.CustomersRead, None) is not null) Assert.Null((await SeenAsync(office)).Balance);
        Assert.Equal(LedgerResult.Forbidden, (await Figures(shop).FiguresAsync(shop.A.Id, shop.Driver, ask, None)).Result);
        Assert.Equal(LedgerResult.InvalidData, (await Figures(shop).FiguresAsync(shop.A.Id, shop.A.Finance, new CustomerFiguresRequest([]), None)).Result);
        Assert.Empty((await Figures(shop).FiguresAsync(shop.B.Id, shop.B.Finance, ask, None)).Rows!);   // another company
    }

    [Fact]
    public async Task PhoneOwners_FindTheSamePhoneHoweverItIsWritten()
    {
        await using var shop = await ErpShop.OpenAsync(started: false);
        await shop.SqlAsync($"UPDATE customers SET phone = '0750 123 4567' WHERE id = '{shop.Customer}'");
        async Task<PhoneOwnersDto> FindAsync(string phone, Guid? except = null) => (await Figures(shop).PhoneOwnersAsync(shop.A.Id, shop.A.Sales, phone, except, None)).Owners!;
        foreach (var phone in new[] { "07501234567", "+964 750 123 4567", "00964-7501234567" }) Assert.Equal("C1", Assert.Single((await FindAsync(phone)).Customers).Code);
        Assert.Empty((await FindAsync("07501234568")).Customers);
        Assert.Empty((await FindAsync("4567")).Customers);                             // too short to say anything
        Assert.Empty((await FindAsync("07501234567", shop.Customer)).Customers);       // his own phone
        // A rep who may not see that customer learns that there is one, not who.
        var hidden = (await Figures(shop).PhoneOwnersAsync(shop.A.Id, await UserAsync(shop, "SalesRep"), "07501234567", null, None)).Owners!;
        Assert.Equal((0, 1), (hidden.Customers.Count, hidden.Others));
        var other = (await Figures(shop).PhoneOwnersAsync(shop.B.Id, shop.B.Sales, "07501234567", null, None)).Owners!;
        Assert.Equal((0, 0), (other.Customers.Count, other.Others));
        Assert.Equal(LedgerResult.Forbidden, (await Figures(shop).PhoneOwnersAsync(shop.A.Id, shop.Driver, "07501234567", null, None)).Result);
    }

    [Fact]
    public async Task CustomerImport_TakesEveryTypeAndTheSameFileTwiceChangesNothing()
    {
        await using var shop = await ErpShop.OpenAsync(started: false);
        var import = new DoctorImport(new PostgresDoctorImportStore(shop.App), Rights(shop));
        DoctorImportRow[] rows = [new("Azadi", Phone: "07501112233", Type: "pharmacy"), new("Dr. Hana", Phone: "07502223344", Type: "Doctor"), new("Store", Type: "Wholesaler", Code: "W-9"), new("Pharmacy again", Code: "c1")];
        async Task<ImportDoctorsResult> SendAsync(bool dry, params DoctorImportRow[] data) => (await import.ImportAsync(shop.A.Id, shop.A.Sales, new ImportDoctorsRequest(data, dry), None, anyType: true)).Result!;
        var tried = await SendAsync(true, rows);
        Assert.Equal((3, 1, 0), (tried.Created, tried.Duplicates, tried.Errors.Count));   // the code C1 is there already
        Assert.Equal(1L, await shop.SqlAsync("SELECT count(*) FROM customers"));
        Assert.Equal(3, (await SendAsync(false, rows)).Created);
        Assert.Equal((0, 4), ((await SendAsync(false, rows)) is var again ? again.Created : -1, again.Duplicates));
        Assert.Equal("Azadi Pharmacy C-0001,Dr. Hana Doctor D-0001,Store Wholesaler W-9", await shop.SqlAsync("SELECT string_agg(concat_ws(' ', name, type, code), ',' ORDER BY name) FROM customers WHERE code <> 'C1'"));
        var wrong = await SendAsync(false, new("One", Type: "Shop"), new("Two", Code: "X"), new("Three", Code: "x"));
        Assert.Equal("1 type invalid,3 code twice", string.Join(',', wrong.Errors.Select(e => $"{e.Row} {e.Field} {e.Code}")));
        // The doctor list stays a list of doctors, whatever type a row asks for.
        Assert.Equal(1, (await import.ImportAsync(shop.A.Id, shop.A.Sales, new ImportDoctorsRequest([new("Dr. Omar", Type: "Pharmacy", Code: "Z")]), None)).Result!.Created);
        Assert.Equal("Doctor D-0002", await shop.SqlAsync("SELECT type || ' ' || code FROM customers WHERE name = 'Dr. Omar'"));
        Assert.Equal(DoctorImportOutcome.Forbidden, (await import.ImportAsync(shop.A.Id, shop.A.Finance, new ImportDoctorsRequest(rows), None, anyType: true)).Outcome);
    }

    [Fact]
    public async Task ProductImport_MakesAllOrNothingAndNeverChangesWhatIsThere()
    {
        await using var shop = await ErpShop.OpenAsync(started: false);
        var import = new ProductImport(new PostgresProductImportStore(shop.App), Rights(shop));
        async Task<ImportProductsResult> SendAsync(bool dry, params ProductImportRow[] rows) => (await import.ImportAsync(shop.A.Id, shop.A.Sales, new ImportProductsRequest(rows, dry), None)).Done!;
        ProductImportRow Row(string code, string? barcode = null, decimal? price = 1500) => new(code, "Name " + code, Unit: "box", Currency: "iqd", Price: price, Barcode: barcode, PackSize: "30 tablets", MinStock: 5, TracksExpiry: true);
        var before = await shop.SqlAsync("SELECT count(*) FROM products");
        Assert.Equal((2, true), (await SendAsync(true, Row("N1", "11112222"), Row("N2")) is var tried ? (tried.Created, tried.DryRun) : default));
        Assert.Equal(before, await shop.SqlAsync("SELECT count(*) FROM products"));
        Assert.Equal(2, (await SendAsync(false, Row("N1", "11112222"), Row("N2"))).Created);
        Assert.Equal("30 tablets 5.000 true 1500.000", await shop.SqlAsync("SELECT concat_ws(' ', pack_size, min_stock, tracks_expiry::text, base_price) FROM products WHERE code = 'N1'"));
        var again = await SendAsync(false, Row("N1", price: 9000), Row("N3"));
        Assert.Equal((1, 1), (again.Created, again.Existing));
        Assert.Equal(1500.000m, await shop.SqlAsync("SELECT base_price FROM products WHERE code = 'N1'"));                  // not changed
        var taken = await SendAsync(false, Row("N4"), Row("N5", "11112222"));                                                 // the barcode of N1
        Assert.Equal((0, "2 barcode taken"), (taken.Created, string.Join(',', taken.Errors.Select(e => $"{e.Row} {e.Field} {e.Code}"))));
        Assert.Equal(0L, await shop.SqlAsync("SELECT count(*) FROM products WHERE code IN ('N4', 'N5')"));
        var wrong = await SendAsync(false, new("N 6", null, Unit: "box", Currency: "EUR", Price: -1), Row("N7"), Row("N7"));
        Assert.Equal("1 code invalid,1 currency invalid,1 name required,1 price invalid,3 code twice", string.Join(',', wrong.Errors.Select(e => $"{e.Row} {e.Field} {e.Code}").Order()));
        Assert.Equal(LedgerResult.Forbidden, (await import.ImportAsync(shop.A.Id, shop.Driver, new ImportProductsRequest([Row("N8")]), None)).Result);
        Assert.Equal(1, (await import.ImportAsync(shop.B.Id, shop.B.Sales, new ImportProductsRequest([Row("N1", "11112222")]), None)).Done!.Created);   // another company has its own codes
    }

    [Fact]
    public async Task DraftsViewsAndMutes_BelongToOnePerson()
    {
        await using var shop = await ErpShop.OpenAsync(started: false);
        var (desk, tenant, me, other) = (Desk(shop), shop.A.Id, shop.A.Sales, await UserAsync(shop, "SalesManager"));
        var id = Guid.NewGuid();
        SaveOrderDraftRequest Draft(decimal quantity, Guid? customer = null) => new(customer ?? shop.Customer, new OrderDraftBody(shop.Goods.Main, "Call first", [new DraftLineDto(shop.Goods.B, quantity)]));
        Assert.Equal(LedgerResult.Success, await desk.SaveDraftAsync(tenant, me, id, Draft(3), None));
        Assert.Equal(LedgerResult.Success, await desk.SaveDraftAsync(tenant, me, id, Draft(4), None));
        var draft = Assert.Single((await desk.DraftsAsync(tenant, me, None)).Rows!);
        Assert.Equal((id, "Pharmacy", 4m), (draft.Id, draft.CustomerName, draft.Body.Lines[0].Quantity));
        Assert.Equal(LedgerResult.InvalidData, await desk.SaveDraftAsync(tenant, me, id, Draft(0), None));
        Assert.Equal(LedgerResult.NotFound, await desk.SaveDraftAsync(tenant, me, id, Draft(1, Guid.NewGuid()), None));
        Assert.Empty((await desk.DraftsAsync(tenant, other, None)).Rows!);
        Assert.Equal(LedgerResult.NotFound, await desk.SaveDraftAsync(tenant, other, id, Draft(9), None));   // not his
        Assert.Equal(LedgerResult.NotFound, await desk.DeleteDraftAsync(tenant, other, id, None));
        Assert.Equal(LedgerResult.Forbidden, await desk.SaveDraftAsync(tenant, shop.Driver, Guid.NewGuid(), Draft(1), None));
        Assert.Equal(LedgerResult.Success, await desk.DeleteDraftAsync(tenant, me, id, None));
        Assert.Empty((await desk.DraftsAsync(tenant, me, None)).Rows!);

        SaveViewRequest View(string text, string name = "Mine") => new("customers", name, JsonDocument.Parse(text).RootElement);
        Assert.Equal(LedgerResult.Success, await desk.SaveViewAsync(tenant, me, Guid.NewGuid(), View("""{"q":"a"}"""), None));
        Assert.Equal(LedgerResult.Success, await desk.SaveViewAsync(tenant, me, Guid.NewGuid(), View("""{"q":"b"}"""), None));   // the same name takes its place
        var view = Assert.Single((await desk.ViewsAsync(tenant, me, "customers", None)).Rows!);
        Assert.Equal("b", view.Filters.GetProperty("q").GetString());
        Assert.Equal(LedgerResult.InvalidData, await desk.SaveViewAsync(tenant, me, Guid.NewGuid(), View("[1]"), None));
        Assert.Empty((await desk.ViewsAsync(tenant, other, null, None)).Rows!);
        Assert.Equal(LedgerResult.NotFound, await desk.DeleteViewAsync(tenant, other, view.Id, None));
        Assert.Equal(LedgerResult.Success, await desk.DeleteViewAsync(tenant, me, view.Id, None));

        await shop.SqlAsync($"INSERT INTO notifications (tenant_id, user_id, kind, entity_id, actor_id) SELECT '{tenant.Value}', u, k, '{shop.Customer}', '{shop.Driver.Value}' FROM unnest(ARRAY['{me.Value}', '{other.Value}']::uuid[]) u, unnest(ARRAY['return.new', 'approval.new']) k");
        Assert.Equal(LedgerResult.InvalidData, await desk.SetChoicesAsync(tenant, me, new NotificationChoicesRequest(["tracking.stopped"]), None));   // never off
        Assert.Equal(LedgerResult.Success, await desk.SetChoicesAsync(tenant, me, new NotificationChoicesRequest(["return.new", "transfer.sent"]), None));
        Assert.Equal(LedgerResult.Success, await desk.SetChoicesAsync(tenant, me, new NotificationChoicesRequest(["return.new"]), None));
        Assert.Equal(["return.new"], (await desk.ChoicesAsync(tenant, me, None)).Choices!.Muted);
        var waiting = await new PostgresPushStore(shop.App).ListPendingAsync(tenant, TimeSpan.FromHours(1), 50, None);
        Assert.Equal(["approval.new"], waiting.Where(p => p.UserId == me).Select(p => p.Kind));
        Assert.Equal(2, waiting.Count(p => p.UserId == other));
        Assert.Equal(2L, await shop.SqlAsync($"SELECT count(*) FROM notifications WHERE user_id = '{me.Value}'"));   // still in his list
    }

    [Fact]
    public async Task SalesDetail_AddsUpToTheOrdersAndKeepsCurrenciesApart()
    {
        await using var shop = await ErpShop.OpenAsync(started: false);
        await shop.BuyAsync("IQD", (shop.Goods.B, 20, 0, 1000), (shop.Goods.A, 20, 0, 1000));
        var first = await shop.SellAsync(shop.Goods.B, 2, 5000, onTheWay: false);
        await shop.SqlAsync($"UPDATE orders SET discount_percent = 10, total = 9000 WHERE id = '{first}'");
        await shop.SellAsync(shop.Goods.A, 1, 4000, onTheWay: false);
        await shop.SellAsync(shop.Goods.B, 1, 7, currency: "USD", onTheWay: false);
        async Task<SalesDetailDto> AskAsync(string currency, Guid? product = null) => (await Sales(shop).DetailAsync(shop.A.Id, shop.A.Sales, new SalesDetailFilter(ErpShop.Today.AddDays(-1), ErpShop.Today, currency, product, null), null, null, None)).Report!;
        var all = await AskAsync("IQD");
        Assert.Equal((2, 13000m), (Assert.Single(all.Days).Orders, all.Days[0].Amount));
        Assert.Equal((13000m, 13000m), (all.Products.Sum(p => p.Amount), Assert.Single(all.Customers).Amount));
        Assert.Equal((2, 13000m), (all.Invoices.Count, all.Invoices.Sum(i => i.Total)));
        var one = await AskAsync("IQD", shop.Goods.B);
        Assert.Equal((9000m, 1, 1), (Assert.Single(one.Products).Amount, Assert.Single(one.Days).Orders, one.Invoices.Count));   // after the discount of the order
        Assert.Equal(7m, Assert.Single((await AskAsync("USD")).Days).Amount);
        Assert.Equal(LedgerResult.Forbidden, (await Sales(shop).DetailAsync(shop.A.Id, shop.Driver, new SalesDetailFilter(ErpShop.Today, ErpShop.Today, "IQD", null, null), null, null, None)).Result);
        Assert.Equal(LedgerResult.InvalidData, (await Sales(shop).DetailAsync(shop.A.Id, shop.A.Sales, new SalesDetailFilter(ErpShop.Today, ErpShop.Today.AddDays(-1), "IQD", null, null), null, null, None)).Result);
        Assert.Empty((await Sales(shop).DetailAsync(shop.B.Id, shop.B.Sales, new SalesDetailFilter(ErpShop.Today, ErpShop.Today, "IQD", null, null), null, null, None)).Report!.Days);
    }

    [Fact]
    public async Task Commissions_FollowTheAccountAndTheRateOfTheMonth()
    {
        await using var shop = await ErpShop.OpenAsync(started: false);
        await shop.BuyAsync("IQD", (shop.Goods.B, 20, 0, 1000));
        var order = await shop.SellAsync(shop.Goods.B, 5, 2000);
        await shop.DeliverAsync(order, 4);                                              // 8,000
        await shop.GiveBackAsync(order, shop.Goods.B, 1, 2000, "warehouse");            // 6,000
        await shop.PayAsync(3000, "confirmed");
        await shop.PayAsync(1000);                                                       // not confirmed yet
        async Task<LedgerResult> SetAsync(UserId who, Guid? user, string basis, decimal percent, DateOnly from) => await Sales(shop).SetRateAsync(shop.A.Id, who, new CommissionRateRequest(user, basis, percent, from), None);
        async Task<IReadOnlyList<CommissionRowDto>> PaidAsync(UserId who, DateOnly? month = null) => (await Sales(shop).CommissionsAsync(shop.A.Id, who, month ?? Month, None)).Report!.Rows;
        Assert.Empty(await PaidAsync(shop.A.Finance));                                  // no rate, no commission
        Assert.Equal(LedgerResult.Success, await SetAsync(shop.A.Finance, null, "sales", 2.5m, Month.AddMonths(-1)));
        var row = Assert.Single(await PaidAsync(shop.A.Finance));
        Assert.Equal((shop.A.Sales.Value, 6000m, 150m), (row.UserId, row.Base, row.Commission));
        Assert.Equal(LedgerResult.Success, await SetAsync(shop.A.Finance, null, "sales", 9, Month.AddMonths(1)));                      // a later month changes nothing here
        Assert.Equal(150m, Assert.Single(await PaidAsync(shop.A.Finance)).Commission);
        Assert.Equal(LedgerResult.Success, await SetAsync(shop.A.Finance, shop.A.Sales.Value, "collected", 10, Month));                // his own rate goes first
        Assert.Equal(("collected", 3000m, 300m), Assert.Single(await PaidAsync(shop.A.Finance)) is var own ? (own.Basis, own.Base, own.Commission) : default);
        Assert.Single(await PaidAsync(shop.A.Sales));                                   // himself
        Assert.Empty(await PaidAsync(await UserAsync(shop, "SalesRep")));               // not of others
        Assert.Equal(LedgerResult.Forbidden, (await Sales(shop).CommissionsAsync(shop.A.Id, shop.Driver, Month, None)).Result);
        Assert.Equal(LedgerResult.Forbidden, await SetAsync(shop.A.Sales, null, "sales", 5, Month));
        Assert.Equal(LedgerResult.InvalidData, await SetAsync(shop.A.Finance, null, "sales", 5, Month.AddDays(1)));
        Assert.Equal(LedgerResult.InvalidData, await SetAsync(shop.A.Finance, null, "sales", 101, Month));
        Assert.Equal(LedgerResult.NotFound, await SetAsync(shop.A.Finance, shop.B.Sales.Value, "sales", 5, Month));                    // a user of another company
        Assert.Equal(3, (await Sales(shop).RatesAsync(shop.A.Id, shop.A.Finance, None)).Rates!.Count);
        Assert.Empty((await Sales(shop).RatesAsync(shop.B.Id, shop.B.Finance, None)).Rates!);
        Assert.Equal(0L, await shop.EntriesAsync());                                    // nothing is posted
    }

    [Fact]
    public async Task Signature_IsKeptWithTheDeliveryAndNeverChanged()
    {
        await using var shop = await ErpShop.OpenAsync(started: false);
        await shop.BuyAsync("IQD", (shop.Goods.B, 20, 0, 1000));
        var (signed, plain) = (await shop.SellAsync(shop.Goods.B, 1, 1000), await shop.SellAsync(shop.Goods.B, 1, 1000));
        var service = new OrderService(shop.Orders, new PostgresProductStore(shop.App), Rights(shop), new PostgresCustomerStore(shop.App), new Infrastructure.Visits.PostgresVisitStore(shop.App), TimeProvider.System, new PriceVisibility(new PostgresPriceVisibilityStore(shop.App), Rights(shop)));
        byte[] image = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, .. new byte[100]];
        DeliverRequest With(string? signature) => new("Ali", null, [new DeliveredLineRequest(1, 1, null)], null, signature);
        Assert.Equal(OrderResult.InvalidData, await service.DeliverAsync(shop.A.Id, shop.Driver, signed, With(Convert.ToBase64String(new byte[200])), None));   // not a picture
        Assert.Equal(OrderResult.InvalidData, await service.DeliverAsync(shop.A.Id, shop.Driver, signed, With("???"), None));
        Assert.Equal(OrderResult.Success, await service.DeliverAsync(shop.A.Id, shop.Driver, signed, With(Convert.ToBase64String(image)), None));
        Assert.Equal(OrderResult.Success, await service.DeliverAsync(shop.A.Id, shop.Driver, plain, With(null), None));
        Assert.Equal(image, (await service.SignatureAsync(shop.A.Id, shop.A.Sales, signed, None)).Image);
        Assert.Equal(image, (await service.SignatureAsync(shop.A.Id, shop.Driver, signed, None)).Image);
        Assert.Equal(OrderResult.NotFound, (await service.SignatureAsync(shop.A.Id, shop.A.Sales, plain, None)).Result);
        Assert.NotEqual(OrderResult.Success, (await service.SignatureAsync(shop.A.Id, await UserAsync(shop, "SalesRep"), signed, None)).Result);
        Assert.NotEqual(OrderResult.Success, (await service.SignatureAsync(shop.B.Id, shop.B.Sales, signed, None)).Result);
        await Assert.ThrowsAsync<PostgresException>(() => shop.SqlAsync("DELETE FROM delivery_signatures"));
        await Assert.ThrowsAsync<PostgresException>(() => shop.SqlAsync("UPDATE delivery_signatures SET created_at = now()"));
    }

    [Theory]
    [InlineData("order_drafts")]
    [InlineData("saved_views")]
    [InlineData("notification_mutes")]
    [InlineData("commission_rates")]
    [InlineData("delivery_signatures")]
    public async Task Tables_AreClosedToOtherCompanies(string table)
    {
        await using var db = await MigratedSchema.CreateAsync();
        Assert.Equal("true true 1", await db.SqlAsync(Guid.NewGuid(), $"SELECT concat_ws(' ', relrowsecurity::text, relforcerowsecurity::text, (SELECT count(*) FROM pg_policy WHERE polrelid = c.oid)) FROM pg_class c WHERE oid = '{table}'::regclass"));
    }
}
