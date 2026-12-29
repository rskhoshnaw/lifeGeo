using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using LifeDrop.Mobile.Auth;
using LifeDrop.Mobile.Auth.Models;

namespace LifeDrop.Mobile.Visits;

// Kind: company (our warehouse, prepared and delivered by our people) or wholesaler (a wholesaler customer that takes the order to the pharmacy itself); step 5.59.
// IsDefault (plan step 5.67): the warehouse that serves the customer's city; the order goes there unless another is chosen.
public sealed record OrderWarehouse(Guid Id, string Code, string Name, string Kind = "company", bool IsDefault = false)
{
    public bool IsWholesaler => Kind == "wholesaler";
}

// A product with the price this customer pays today, as the server works it out (general or city price, then the customer's discounts).
// The app only shows it; the order carries no price, the server sets it again when the order is placed.
public sealed record PricedProduct(Guid ProductId, string Code, string Name, string? NameCkb, string? NameAr, string? NameEn, string Unit, string Currency,
    decimal ListPrice, decimal Price,
    // Plan step 4.43: the server hid the prices from this user (the amounts are 0 and must not be shown).
    bool PricesHidden = false)
{
    public string DisplayName(string language)
    {
        return Name;   // only the name is shown (owner decision 2026-11-18): the names in other languages are no longer used
    }
}

// Replayed: the server had this order already (a retry of a lost answer).
public sealed record PlacedOrder(Guid Id, string Number, string Currency, decimal Total, bool Replayed, bool PricesHidden = false, IReadOnlyList<string>? StockWarnings = null);

public sealed record OrderLineInput(Guid ProductId, decimal Quantity);

// What to offer when an order is taken (plan step 5.89): the products of his last order and the ones he orders often, each with the quantity of the latest time; never a price.
public sealed record SuggestedLine(Guid ProductId, string Code, string Name, string Unit, decimal Quantity, int Orders);
public sealed record SuggestedOrder(DateTimeOffset? LastOrderAt, IReadOnlyList<SuggestedLine> LastOrder, IReadOnlyList<SuggestedLine> Frequent)
{
    public bool IsEmpty => LastOrder.Count == 0 && Frequent.Count == 0;
}

// Placing an order from the phone (plan step 2.2). Online only: an order counts as placed only after the server accepts it.
public sealed record SavedOrderDraft(Guid Id, Guid? CustomerId, string? CustomerCode, string? CustomerName, Guid? WarehouseId, string? Note, IReadOnlyList<OrderLineInput> Lines, DateTimeOffset UpdatedAt);

public interface IOrdersApiClient
{
    // Drafts of orders, the same ones the web panel shows (plan step 5.144-11). Only with internet; a draft has no price.
    Task<(VisitActionResult Result, IReadOnlyList<SavedOrderDraft> Drafts)> ListDraftsAsync(CancellationToken cancellationToken = default) =>
        Task.FromResult<(VisitActionResult, IReadOnlyList<SavedOrderDraft>)>((VisitActionResult.ServerError, Array.Empty<SavedOrderDraft>()));
    Task<VisitActionResult> SaveDraftAsync(Guid draftId, Guid customerId, Guid? warehouseId, string? note, IReadOnlyList<OrderLineInput> lines, CancellationToken cancellationToken = default) =>
        Task.FromResult(VisitActionResult.ServerError);
    Task<VisitActionResult> DeleteDraftAsync(Guid draftId, CancellationToken cancellationToken = default) => Task.FromResult(VisitActionResult.ServerError);
    Task<(VisitActionResult Result, IReadOnlyList<OrderWarehouse> Warehouses)> GetWarehousesAsync(CancellationToken cancellationToken = default);
    // What the order of this customer may go to (plan step 5.67): the warehouse of the customer's city first (IsDefault), and the wholesalers of the visitor's cities.
    Task<(VisitActionResult Result, IReadOnlyList<OrderWarehouse> Warehouses)> GetWarehousesForCustomerAsync(Guid customerId, CancellationToken cancellationToken = default) => GetWarehousesAsync(cancellationToken);
    Task<(VisitActionResult Result, IReadOnlyList<PricedProduct> Products)> GetPricesAsync(Guid customerId, DateOnly day, CancellationToken cancellationToken = default);
    // "Out of stock at this customer" (plan step 5.94/5.97): a note for the stock people; the server keeps one open report per customer and product. Online only.
    Task<VisitActionResult> ReportShortageAsync(Guid customerId, Guid productId, string? note, Guid? visitId, CancellationToken cancellationToken = default) =>
        Task.FromResult(VisitActionResult.ServerError);
    // The suggestion for this customer (plan step 5.89); a failure only means no suggestion, the order can be written as before.
    Task<(VisitActionResult Result, SuggestedOrder? Suggestion)> GetSuggestedOrderAsync(Guid customerId, CancellationToken cancellationToken = default) =>
        Task.FromResult<(VisitActionResult, SuggestedOrder?)>((VisitActionResult.Success, null));
    // ClientRef stays the same for every retry of one order, so a lost answer never makes two orders.
    // offline: the order was kept on the phone without internet; the server then places it even when its visit was cancelled meanwhile (without the visit), plan step 2.13.
    Task<(VisitActionResult Result, PlacedOrder? Order)> PlaceAsync(Guid customerId, Guid? warehouseId, Guid? visitId, Guid clientRef, string? note,
        IReadOnlyList<OrderLineInput> lines, CancellationToken cancellationToken = default, bool offline = false);
}

public sealed class OrdersApiClient : IOrdersApiClient
{
    private readonly OrdersHttp _http;

    public OrdersApiClient(HttpClient httpClient, IAuthSession session)
    {
        _http = new OrdersHttp(httpClient ?? throw new ArgumentNullException(nameof(httpClient)), session ?? throw new ArgumentNullException(nameof(session)));
    }

    public async Task<(VisitActionResult Result, IReadOnlyList<SavedOrderDraft> Drafts)> ListDraftsAsync(CancellationToken cancellationToken = default)
    {
        var (result, items) = await CallAsync<List<DraftDto>>(HttpMethod.Get, "/order-drafts", null, cancellationToken);
        if (result != VisitActionResult.Success) return (result, Array.Empty<SavedOrderDraft>());
        if (items is null || items.Any(d => d is null || d.Id == Guid.Empty || d.Body?.Lines is null)) return (VisitActionResult.ServerError, Array.Empty<SavedOrderDraft>());
        return (result, items.Select(d => new SavedOrderDraft(d.Id, d.CustomerId, d.CustomerCode, d.CustomerName, d.Body!.WarehouseId, d.Body.Note, d.Body.Lines!, d.UpdatedAt)).ToList());
    }

    public async Task<VisitActionResult> SaveDraftAsync(Guid draftId, Guid customerId, Guid? warehouseId, string? note, IReadOnlyList<OrderLineInput> lines, CancellationToken cancellationToken = default) =>
        (await CallAsync<object>(HttpMethod.Put, $"/order-drafts/{draftId}",
            new { customerId, body = new { warehouseId, note, lines = lines.Select(l => new { productId = l.ProductId, quantity = l.Quantity }).ToList() } }, cancellationToken)).Result;

    public async Task<VisitActionResult> DeleteDraftAsync(Guid draftId, CancellationToken cancellationToken = default) =>
        (await CallAsync<object>(HttpMethod.Delete, $"/order-drafts/{draftId}", null, cancellationToken)).Result;

    private sealed record DraftDto(Guid Id, Guid? CustomerId, string? CustomerCode, string? CustomerName, DraftBodyDto? Body, DateTimeOffset UpdatedAt);
    private sealed record DraftBodyDto(Guid? WarehouseId, string? Note, List<OrderLineInput>? Lines);

    public Task<(VisitActionResult Result, IReadOnlyList<OrderWarehouse> Warehouses)> GetWarehousesAsync(CancellationToken cancellationToken = default) => GetWarehousesAsync(null, cancellationToken);

    public Task<(VisitActionResult Result, IReadOnlyList<OrderWarehouse> Warehouses)> GetWarehousesForCustomerAsync(Guid customerId, CancellationToken cancellationToken = default) => GetWarehousesAsync(customerId, cancellationToken);

    private async Task<(VisitActionResult Result, IReadOnlyList<OrderWarehouse> Warehouses)> GetWarehousesAsync(Guid? customerId, CancellationToken cancellationToken)
    {
        var (result, items) = await CallAsync<List<WarehouseDto>>(HttpMethod.Get, customerId is { } c ? $"/warehouses/for-order?customerId={c}" : "/warehouses/for-order", null, cancellationToken);   // only the warehouses and wholesalers of the user's cities (step 5.59)
        if (result != VisitActionResult.Success) return (result, Array.Empty<OrderWarehouse>());
        if (items is null || items.Any(w => w is null || w.Id == Guid.Empty || string.IsNullOrWhiteSpace(w.Name))) return (VisitActionResult.ServerError, Array.Empty<OrderWarehouse>());
        return (result, items.Select(w => new OrderWarehouse(w.Id, w.Code ?? "", w.Name!, w.Kind ?? "company", w.IsDefault)).ToList());
    }

    public async Task<(VisitActionResult Result, IReadOnlyList<PricedProduct> Products)> GetPricesAsync(Guid customerId, DateOnly day, CancellationToken cancellationToken = default)
    {
        var (result, items) = await CallAsync<List<PriceDto>>(HttpMethod.Get, $"/customers/{customerId}/prices?date={day:yyyy-MM-dd}", null, cancellationToken);
        if (result != VisitActionResult.Success) return (result, Array.Empty<PricedProduct>());
        if (items is null || items.Any(p => p is null || p.ProductId == Guid.Empty || string.IsNullOrWhiteSpace(p.Code) || string.IsNullOrWhiteSpace(p.Currency)))
            return (VisitActionResult.ServerError, Array.Empty<PricedProduct>());
        // A product that is temporarily unavailable cannot be ordered, so the order page does not list it.
        return (result, items.Where(p => p.Available).Select(p => new PricedProduct(p.ProductId, p.Code!, p.Name ?? "", p.NameCkb, p.NameAr, p.NameEn, p.Unit ?? "", p.Currency!, p.ListPrice, p.Price, p.PricesHidden)).ToList());
    }

    public async Task<VisitActionResult> ReportShortageAsync(Guid customerId, Guid productId, string? note, Guid? visitId, CancellationToken cancellationToken = default)
    {
        var text = string.IsNullOrWhiteSpace(note) ? null : note.Trim();
        return (await CallAsync<object>(HttpMethod.Post, $"/customers/{customerId}/shortages", new { productId, note = text, visitId }, cancellationToken)).Result;
    }

    public async Task<(VisitActionResult Result, SuggestedOrder? Suggestion)> GetSuggestedOrderAsync(Guid customerId, CancellationToken cancellationToken = default)
    {
        var (result, dto) = await CallAsync<SuggestedDto>(HttpMethod.Get, $"/customers/{customerId}/suggested-order", null, cancellationToken);
        if (result != VisitActionResult.Success) return (result, null);
        if (dto is null) return (VisitActionResult.ServerError, null);
        static IReadOnlyList<SuggestedLine> Clean(List<SuggestedLine>? lines) => (lines ?? []).Where(l => l is not null && l.ProductId != Guid.Empty && !string.IsNullOrWhiteSpace(l.Code) && l.Quantity > 0).ToList();
        return (result, new SuggestedOrder(dto.LastOrderAt, Clean(dto.LastOrder), Clean(dto.Frequent)));
    }

    public async Task<(VisitActionResult Result, PlacedOrder? Order)> PlaceAsync(Guid customerId, Guid? warehouseId, Guid? visitId, Guid clientRef, string? note,
        IReadOnlyList<OrderLineInput> lines, CancellationToken cancellationToken = default, bool offline = false)
    {
        // Only products and quantities go to the server: it knows the prices.
        var body = new { customerId, warehouseId, visitId, clientRef, note, items = lines.Select(l => new { productId = l.ProductId, quantity = l.Quantity }).ToList(), detachVisitIfInvalid = offline ? true : (bool?)null };
        var (result, dto) = await CallAsync<PlacedDto>(HttpMethod.Post, "/orders", body, cancellationToken);
        if (result != VisitActionResult.Success) return (result, null);
        return dto is null || dto.Id == Guid.Empty || string.IsNullOrWhiteSpace(dto.Number)
            ? (VisitActionResult.ServerError, null)
            : (result, new PlacedOrder(dto.Id, dto.Number, dto.Currency ?? "", dto.Total, dto.Replayed, dto.PricesHidden, dto.StockWarnings));
    }

    private Task<(VisitActionResult Result, T? Data)> CallAsync<T>(HttpMethod method, string path, object? body, CancellationToken cancellationToken) =>
        _http.CallAsync<T>(method, path, body, cancellationToken);

    private sealed record SuggestedDto(DateTimeOffset? LastOrderAt, List<SuggestedLine>? LastOrder, List<SuggestedLine>? Frequent);
    private sealed record WarehouseDto(Guid Id, string? Code, string? Name, string? Kind = null, bool IsDefault = false);
    private sealed record PriceDto(Guid ProductId, string? Code, string? Name, string? NameCkb, string? NameAr, string? NameEn, string? Unit, string? Currency, decimal ListPrice, decimal Price, bool PricesHidden, bool Available = true);
    private sealed record PlacedDto(Guid Id, string? Number, string? Currency, decimal Total, bool Replayed, bool PricesHidden, List<string>? StockWarnings = null);
}
