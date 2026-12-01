using System.Net;
using System.Text;
using LifeDrop.Mobile.Auth;
using LifeDrop.Mobile.Auth.Models;
using Xunit;

namespace LifeDrop.Mobile.Visits.Tests;

// Placing an order from the phone (plan step 2.2): the draft, and the client that sends no price.
public class OrdersTests
{
    private static readonly Guid Customer = Guid.NewGuid();
    private static PricedProduct P(string code, string currency = "IQD", decimal list = 1800m, decimal price = 1620m) =>
        new(Guid.NewGuid(), code, "Name " + code, null, "ناوی " + code, null, "box", currency, list, price);
    private static OrderWarehouse W(string code) => new(Guid.NewGuid(), code, "Warehouse " + code);

    private sealed class FakeOrders : IOrdersApiClient
    {
        public List<(Guid Customer, Guid? Warehouse, Guid? Visit, Guid Ref, string? Note, IReadOnlyList<OrderLineInput> Lines)> Sent = [];
        public VisitActionResult Result = VisitActionResult.Success;
        public Task<(VisitActionResult, IReadOnlyList<OrderWarehouse>)> GetWarehousesAsync(CancellationToken cancellationToken = default) =>
            Task.FromResult<(VisitActionResult, IReadOnlyList<OrderWarehouse>)>((VisitActionResult.Success, Array.Empty<OrderWarehouse>()));
        public Task<(VisitActionResult, IReadOnlyList<PricedProduct>)> GetPricesAsync(Guid customerId, DateOnly day, CancellationToken cancellationToken = default) =>
            Task.FromResult<(VisitActionResult, IReadOnlyList<PricedProduct>)>((VisitActionResult.Success, Array.Empty<PricedProduct>()));
        public Task<(VisitActionResult, PlacedOrder?)> PlaceAsync(Guid customerId, Guid? warehouseId, Guid? visitId, Guid clientRef, string? note,
            IReadOnlyList<OrderLineInput> lines, CancellationToken cancellationToken = default, bool offline = false)
        {
            Sent.Add((customerId, warehouseId, visitId, clientRef, note, lines));
            return Task.FromResult<(VisitActionResult, PlacedOrder?)>(Result == VisitActionResult.Success
                ? (Result, new PlacedOrder(Guid.NewGuid(), "O-000001", "IQD", lines.Count, false)) : (Result, null));
        }
    }

    // Plan step 5.67: the warehouse that serves the customer's city is chosen already; offline nothing is chosen and the server finds it.
    [Fact]
    public async Task TheWarehouseOfTheCustomersCityIsChosenAndWithoutInternetTheOrderLeavesItToTheServer()
    {
        var city = W("W1") with { IsDefault = true };
        var wholesaler = W("WW") with { Kind = "wholesaler" };
        var a = P("A");
        var online = new OrderDraft(Customer, Guid.NewGuid());
        online.Load(new[] { a }, new[] { city, wholesaler });
        Assert.Equal(city.Id, online.WarehouseId);
        online.SetQuantity(a.ProductId, "1");
        Assert.True(online.CanPlace);

        var fake = new FakeOrders();
        Assert.Equal(VisitActionResult.Success, await online.PlaceAsync(fake));
        Assert.Equal(city.Id, fake.Sent.Single().Warehouse);

        // The phone's list was made for another customer: nothing is preselected, the order may go without a warehouse
        var offline = new OrderDraft(Customer, Guid.NewGuid()) { WarehouseAutomatic = true };
        offline.Load(new[] { a }, new[] { W("W9") });
        Assert.Null(offline.WarehouseId);
        offline.SetQuantity(a.ProductId, "1");
        Assert.True(offline.CanPlace);
        Assert.Null(offline.ToPayload().WarehouseId);
        // Without that, a draft with nothing chosen cannot be placed
        var manual = new OrderDraft(Customer, Guid.NewGuid());
        manual.Load(new[] { a }, new[] { W("X1"), W("X2") });
        manual.SetQuantity(a.ProductId, "1");
        Assert.False(manual.CanPlace);
    }

    private static OrderDraft Draft(out PricedProduct a, out PricedProduct b, out OrderWarehouse w1, params OrderWarehouse[] more)
    {
        a = P("A"); b = P("B", price: 1000m, list: 1000m);
        w1 = W("W1");
        var draft = new OrderDraft(Customer, Guid.NewGuid());
        draft.Load(new[] { a, b }, more.Length == 0 ? new[] { w1 } : new[] { w1 }.Concat(more).ToArray());
        return draft;
    }

    [Theory]
    [InlineData("3", 3)]
    [InlineData(" 2.5 ", 2.5)]
    [InlineData("2,5", 2.5)]
    [InlineData("٣", 3)]                 // Arabic-Indic digit
    [InlineData("۱۲", 12)]               // Persian digits
    [InlineData("٢٫٥", 2.5)]             // Arabic decimal mark
    [InlineData("", 0)]
    [InlineData(null, 0)]
    public void QuantitiesAreReadInAnyDigitsAndOnlyWhenTheyAreQuantities(string? text, double expected) =>
        Assert.Equal((decimal)expected, OrderDraft.ParseQuantity(text));

    [Theory]
    [InlineData("-1")]
    [InlineData("abc")]
    [InlineData("1.2345")]
    [InlineData("100001")]
    [InlineData("1e3")]
    public void BadQuantitiesAreRefused(string text) => Assert.Null(OrderDraft.ParseQuantity(text));

    [Fact]
    public void TheTotalFollowsTheLinesAndZeroRemovesALine()
    {
        var draft = Draft(out var a, out var b, out _);
        Assert.False(draft.CanPlace);
        Assert.True(draft.SetQuantity(a.ProductId, "3"));
        Assert.True(draft.SetQuantity(b.ProductId, "2"));
        Assert.Equal(1620m * 3 + 1000m * 2, draft.Total);
        Assert.Equal("IQD", draft.Currency);
        Assert.True(draft.CanPlace);   // the only warehouse is chosen already
        Assert.True(draft.SetQuantity(a.ProductId, "0"));
        Assert.Equal(new[] { b.ProductId }, draft.Lines.Select(l => l.Product.ProductId).ToArray());
        Assert.False(draft.SetQuantity(b.ProductId, "abc"));
        Assert.Equal(2m, draft.QuantityOf(b.ProductId));                 // the old value stays
        Assert.False(draft.SetQuantity(Guid.NewGuid(), "1"));            // not a product of this customer's list
    }

    [Fact]
    public void WithSeveralWarehousesOneMustBeChosenAndTwoCurrenciesBlockTheOrder()
    {
        var draft = Draft(out var a, out _, out var w1, W("W2"));
        draft.SetQuantity(a.ProductId, "1");
        Assert.False(draft.CanPlace);          // the visitor has not chosen
        draft.WarehouseId = w1.Id;
        Assert.True(draft.CanPlace);
        draft.WarehouseId = Guid.NewGuid();    // not one of the warehouses
        Assert.False(draft.CanPlace);

        var usd = P("U", "USD", 10m, 10m);
        var mixed = new OrderDraft(Customer);
        mixed.Load(new[] { a, usd }, new[] { w1 });
        mixed.SetQuantity(a.ProductId, "1");
        mixed.SetQuantity(usd.ProductId, "1");
        Assert.True(mixed.MixedCurrency);
        Assert.False(mixed.CanPlace);
    }

    [Fact]
    public async Task OnlyProductsAndQuantitiesAreSentAndTheSameReferenceIsUsedUntilTheOrderIsPlaced()
    {
        var draft = Draft(out var a, out _, out var w1);
        draft.Note = "  at noon ";
        draft.SetQuantity(a.ProductId, "3");
        var api = new FakeOrders { Result = VisitActionResult.NetworkError };
        var reference = draft.ClientRef;

        Assert.Equal(VisitActionResult.NetworkError, await draft.PlaceAsync(api));   // the answer was lost
        Assert.Null(draft.Placed);
        Assert.Equal(VisitActionResult.NetworkError, await draft.PlaceAsync(api));
        api.Result = VisitActionResult.Success;
        Assert.Equal(VisitActionResult.Success, await draft.PlaceAsync(api));

        Assert.All(api.Sent, s => Assert.Equal(reference, s.Ref));                   // every retry carries the same reference
        var last = api.Sent[^1];
        Assert.Equal((Customer, w1.Id, "at noon"), (last.Customer, last.Warehouse, last.Note));
        Assert.Equal(new[] { new OrderLineInput(a.ProductId, 3m) }, last.Lines.ToArray());
        Assert.NotNull(draft.Placed);
        Assert.False(draft.CanPlace);                                                // placed: not a second time

        draft.StartNext();
        Assert.NotEqual(reference, draft.ClientRef);
        Assert.Empty(draft.Lines);
        Assert.Equal(VisitActionResult.InvalidState, await draft.PlaceAsync(api));   // nothing to place
    }

    [Fact]
    public void FindSearchesCodeAndEveryName()
    {
        var draft = Draft(out var a, out var b, out _);
        Assert.Equal(2, draft.Find("", "en").Count);
        Assert.Equal(new[] { a.ProductId }, draft.Find("a", "en").Where(p => p.Code == "A").Select(p => p.ProductId).ToArray());
        Assert.Equal(new[] { a.ProductId }, draft.Find("ناوی A", "ckb").Select(p => p.ProductId).ToArray());   // the Arabic-script name
        Assert.Empty(draft.Find("zzz", "en"));
        Assert.Equal("Name A", a.DisplayName("ar"));      // only the main name is shown (owner decision 2026-11-18), whatever the language
        Assert.Equal("Name A", a.DisplayName("en"));
        Assert.Single(draft.Find("", "en", max: 1));
    }

    // Plan step 5.89: the suggestion adds quantities for products that are on the list now, never over what was typed, never more than once.
    [Fact]
    public void ASuggestionAddsOnlyWhatCanBeOrderedAndKeepsWhatWasTyped()
    {
        var draft = Draft(out var a, out var b, out _);
        draft.SetQuantity(b.ProductId, "7");                                        // typed by hand already
        var gone = Guid.NewGuid();                                                  // no longer on the list (no price, or unavailable)
        var lines = new[] { new SuggestedLine(a.ProductId, "A", "Name A", "box", 2.5m, 1), new SuggestedLine(b.ProductId, "B", "Name B", "box", 9m, 1), new SuggestedLine(gone, "X", "Gone", "box", 1m, 1) };
        Assert.Equal(1, draft.AddSuggested(lines));
        Assert.Equal(2.5m, draft.QuantityOf(a.ProductId));
        Assert.Equal(7m, draft.QuantityOf(b.ProductId));
        Assert.Equal(0m, draft.QuantityOf(gone));
        Assert.Equal(0, draft.AddSuggested(lines));                                 // again: nothing new
        Assert.Equal(2, draft.Lines.Count);
    }

    [Fact]
    public async Task TheSuggestedOrderIsReadWithoutPricesAndBadLinesAreDropped()
    {
        var good = Guid.NewGuid();
        var body = "{\"lastOrderAt\":\"2026-11-01T08:00:00Z\",\"lastOrder\":[{\"productId\":\"" + good + "\",\"code\":\"A\",\"name\":\"Name A\",\"unit\":\"box\",\"quantity\":5,\"orders\":1},"
            + "{\"productId\":\"00000000-0000-0000-0000-000000000000\",\"code\":\"B\",\"name\":\"x\",\"unit\":\"box\",\"quantity\":1,\"orders\":1}],\"frequent\":[]}";
        var handler = new Handler(_ => Json(HttpStatusCode.OK, body));
        var customer = Guid.NewGuid();
        var (result, suggestion) = await Client(handler).GetSuggestedOrderAsync(customer);
        Assert.Equal(VisitActionResult.Success, result);
        Assert.Equal($"/customers/{customer}/suggested-order", handler.Last!.RequestUri!.AbsolutePath);
        Assert.Equal(new[] { (good, 5m) }, suggestion!.LastOrder.Select(l => (l.ProductId, l.Quantity)).ToArray());
        Assert.False(suggestion.IsEmpty);
        var (denied, none) = await Client(new Handler(_ => Json(HttpStatusCode.Forbidden, "{\"code\":\"FORBIDDEN\"}"))).GetSuggestedOrderAsync(customer);
        Assert.Equal(VisitActionResult.Forbidden, denied);
        Assert.Null(none);
        Assert.True(new SuggestedOrder(null, [], []).IsEmpty);
    }

    // Plan step 5.97: "out of stock here" from the order page: a note to the stock people, sent online only.
    [Fact]
    public async Task AShortageIsReportedForTheCustomerAndTheProductAndTheAnswersAreMapped()
    {
        var (customer, product, visit) = (Guid.NewGuid(), Guid.NewGuid(), Guid.NewGuid());
        var handler = new Handler(_ => new HttpResponseMessage(HttpStatusCode.NoContent));
        Assert.Equal(VisitActionResult.Success, await Client(handler).ReportShortageAsync(customer, product, "  shelf empty ", visit));
        Assert.Equal(($"/customers/{customer}/shortages", HttpMethod.Post), (handler.Last!.RequestUri!.AbsolutePath, handler.Last.Method));
        Assert.Contains($"\"productId\":\"{product}\"", handler.Body);
        Assert.Contains("\"note\":\"shelf empty\"", handler.Body);                       // trimmed
        Assert.Contains($"\"visitId\":\"{visit}\"", handler.Body);
        Assert.Equal(VisitActionResult.Success, await Client(handler).ReportShortageAsync(customer, product, "   ", null));
        Assert.Contains("\"note\":null", handler.Body);                                  // an empty note is no note
        Assert.Equal(VisitActionResult.Forbidden, await Client(new Handler(_ => Json(HttpStatusCode.Forbidden, "{\"code\":\"FORBIDDEN\"}"))).ReportShortageAsync(customer, product, null, null));
        Assert.Equal(VisitActionResult.NotFound, await Client(new Handler(_ => Json(HttpStatusCode.NotFound, "{\"code\":\"NOT_FOUND\"}"))).ReportShortageAsync(customer, product, null, null));
        Assert.Equal(VisitActionResult.SessionExpired, await Client(new Handler(_ => Json(HttpStatusCode.Unauthorized, "{}"))).ReportShortageAsync(customer, product, null, null));
    }

    // Plan step 5.101: where the order goes: the warehouse of the city or a wholesaler, then which one.
    [Fact]
    public void TheVisitorChoosesTheKindFirstAndThenTheWarehouseOrTheWholesaler()
    {
        var city = W("W1") with { IsDefault = true };
        var w1 = W("WW1") with { Kind = "wholesaler" };
        var w2 = W("WW2") with { Kind = "wholesaler" };
        var draft = new OrderDraft(Customer);
        draft.Load(new[] { P("A") }, new[] { city, w1, w2 });
        Assert.True(draft.OffersBothKinds);
        Assert.Equal(city.Id, draft.WarehouseId);                                           // the city's warehouse is chosen from the start
        Assert.Equal(new[] { "WW1", "WW2" }, draft.ChooseKind(true).Select(w => w.Code).ToArray());
        Assert.Null(draft.WarehouseId);                                                     // several wholesalers: the visitor chooses
        draft.WarehouseId = w2.Id;
        Assert.Equal(new[] { "WW1", "WW2" }, draft.ChooseKind(true).Select(w => w.Code).ToArray());
        Assert.Equal(w2.Id, draft.WarehouseId);                                             // the choice of the same kind stays
        Assert.Equal(new[] { "W1" }, draft.ChooseKind(false).Select(w => w.Code).ToArray());
        Assert.Equal(city.Id, draft.WarehouseId);                                           // back to the warehouse: the city's one again

        var onlyWholesalers = new OrderDraft(Customer);
        onlyWholesalers.Load(new[] { P("A") }, new[] { w1, w2 });
        Assert.False(onlyWholesalers.OffersBothKinds);
        Assert.True(onlyWholesalers.OffersKindChoice);                                      // the choice is still shown, and starts on "wholesaler"
        Assert.True(onlyWholesalers.StartsAsWholesaler);
        Assert.False(draft.StartsAsWholesaler);
        Assert.Empty(onlyWholesalers.ChooseKind(false));                                    // nothing of the other kind: an empty list, not an error
        var none = new OrderDraft(Customer);
        none.Load(new[] { P("A") }, Array.Empty<OrderWarehouse>());
        Assert.False(none.OffersKindChoice);
        var offline = new OrderDraft(Customer) { WarehouseAutomatic = true };
        offline.Load(new[] { P("A") }, new[] { city, w1 });
        offline.ChooseKind(false);
        Assert.Null(offline.WarehouseId);                                                   // without internet the server finds the warehouse
    }

    private sealed class Handler(Func<HttpRequestMessage, HttpResponseMessage> respond) : HttpMessageHandler
    {
        public string Body = "";
        public HttpRequestMessage? Last;
        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
        {
            Last = request;
            Body = request.Content?.ReadAsStringAsync(cancellationToken).Result ?? "";
            return Task.FromResult(respond(request));
        }
    }

    private sealed class Session : IAuthSession
    {
        public Task<AuthResult<string>> GetAccessTokenAsync(CancellationToken cancellationToken = default) => Task.FromResult(AuthResult<string>.Ok("t"));
    }

    private static HttpResponseMessage Json(HttpStatusCode status, string body) => new(status) { Content = new StringContent(body, Encoding.UTF8, "application/json") };
    private static OrdersApiClient Client(Handler handler) => new(new HttpClient(handler) { BaseAddress = new Uri("https://api.test") }, new Session());

    [Fact]
    public async Task TheClientSendsNoPriceAndReadsTheOrder()
    {
        var handler = new Handler(_ => Json(HttpStatusCode.Created, """{"id":"11111111-1111-1111-1111-111111111111","number":"O-000007","currency":"IQD","total":4860,"replayed":false}"""));
        var (customer, warehouse, visit, reference, product) = (Guid.NewGuid(), Guid.NewGuid(), Guid.NewGuid(), Guid.NewGuid(), Guid.NewGuid());

        var (result, order) = await Client(handler).PlaceAsync(customer, warehouse, visit, reference, "note", new[] { new OrderLineInput(product, 3m) });

        Assert.Equal(VisitActionResult.Success, result);
        Assert.Equal(("O-000007", "IQD", 4860m, false), (order!.Number, order.Currency, order.Total, order.Replayed));
        Assert.Equal(("/orders", HttpMethod.Post), (handler.Last!.RequestUri!.AbsolutePath, handler.Last.Method));
        Assert.Contains($"\"clientRef\":\"{reference}\"", handler.Body);
        Assert.Contains($"\"items\":[{{\"productId\":\"{product}\",\"quantity\":3}}]", handler.Body);
        Assert.DoesNotContain("price", handler.Body, StringComparison.OrdinalIgnoreCase);
    }

    [Theory]
    [InlineData(HttpStatusCode.BadRequest, "CURRENCY_MISMATCH", VisitActionResult.CurrencyMismatch)]
    [InlineData(HttpStatusCode.BadRequest, "INVALID_DATA", VisitActionResult.InvalidData)]
    [InlineData(HttpStatusCode.Conflict, "CUSTOMER_NOT_APPROVED", VisitActionResult.CustomerNotApproved)]
    [InlineData(HttpStatusCode.Conflict, "CONFLICT", VisitActionResult.Conflict)]
    [InlineData(HttpStatusCode.NotFound, "NOT_FOUND", VisitActionResult.NotFound)]
    [InlineData(HttpStatusCode.Forbidden, "FORBIDDEN", VisitActionResult.Forbidden)]
    [InlineData(HttpStatusCode.Unauthorized, "UNAUTHENTICATED", VisitActionResult.SessionExpired)]
    public async Task TheClientMapsTheServersAnswers(HttpStatusCode status, string code, VisitActionResult expected)
    {
        var client = Client(new Handler(_ => Json(status, $"{{\"code\":\"{code}\"}}")));
        Assert.Equal(expected, (await client.PlaceAsync(Guid.NewGuid(), Guid.NewGuid(), null, Guid.NewGuid(), null, new[] { new OrderLineInput(Guid.NewGuid(), 1m) })).Result);
    }

    [Fact]
    public async Task PricesAndWarehousesAreReadAndBrokenAnswersAreServerErrors()
    {
        var product = Guid.NewGuid();
        var prices = Client(new Handler(_ => Json(HttpStatusCode.OK, $$"""[{"productId":"{{product}}","code":"P1","name":"Paracetamol","nameCkb":"پاراسیتامۆل","unit":"box","currency":"IQD","listPrice":1800,"price":1620,"discounts":[]}]""")));
        var (result, products) = await prices.GetPricesAsync(Guid.NewGuid(), new DateOnly(2026, 10, 6));
        Assert.Equal(VisitActionResult.Success, result);
        Assert.Equal(("P1", 1620m, "Paracetamol"), (products[0].Code, products[0].Price, products[0].DisplayName("ckb")));

        var warehouses = Client(new Handler(_ => Json(HttpStatusCode.OK, """[{"id":"22222222-2222-2222-2222-222222222222","code":"W1","name":"Erbil"}]""")));
        Assert.Equal("Erbil", (await warehouses.GetWarehousesAsync()).Warehouses.Single().Name);

        // Step 5.59: the list comes from /warehouses/for-order (the user's cities) and tells a wholesaler from a company warehouse
        var seen = new Handler(_ => Json(HttpStatusCode.OK, """[{"id":"22222222-2222-2222-2222-222222222222","code":"W1","name":"Erbil"},{"id":"33333333-3333-3333-3333-333333333333","code":"WS","name":"Karwan","kind":"wholesaler"}]"""));
        var list = (await Client(seen).GetWarehousesAsync()).Warehouses;
        Assert.Equal("/warehouses/for-order", seen.Last!.RequestUri!.AbsolutePath);
        Assert.Equal(new[] { false, true }, list.Select(w => w.IsWholesaler).ToArray());

        var broken = Client(new Handler(_ => Json(HttpStatusCode.OK, """[{"productId":"00000000-0000-0000-0000-000000000000","code":"","currency":""}]""")));
        Assert.Equal(VisitActionResult.ServerError, (await broken.GetPricesAsync(Guid.NewGuid(), new DateOnly(2026, 10, 6))).Result);
    }
}
