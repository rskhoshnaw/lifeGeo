using System;
using System.Collections.Generic;
using System.Linq;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;
using LifeDrop.Application.Customers;
using LifeDrop.Application.Roles;
using LifeDrop.Application.Visits;
using LifeDrop.Domain.Common;

namespace LifeDrop.Application.Catalog;

// Products and prices (plan step 2.1). One unit and one currency (IQD or USD, no conversion) per product. The general price applies
// everywhere; a city (a place of kind city) can have its own price between two days (both inclusive; no end = open), and a customer
// can get discounts (percentage or amount, on one product or on all). City prices of one product and city never overlap; a price or a
// discount is ended, not deleted.
public sealed record ProductDto(Guid Id, string Code, string Name, string? NameCkb, string? NameAr, string? NameEn, string Unit, string Currency,
    decimal BasePrice, string Status, DateTimeOffset UpdatedAt,
    // Plan step 4.28: specialty key, manufacturer, expiry day, quantity in stock (null = not tracked) and a note. InStock: not tracked or quantity above 0.
    string? Specialty = null, string? Manufacturer = null, DateOnly? ExpiryDate = null, decimal? StockQty = null, string? Notes = null,
    // Plan step 4.40: key of the photo (GET /product-photos/{key}); null = no photo.
    string? PhotoKey = null,
    // Plan step 4.42: the prices are hidden from this reader (the amounts are 0).
    bool PricesHidden = false,
    // Owner request 2026-11-13: the scientific (generic) name, shown under the name in the app.
    string? ScientificName = null,
    // Owner request 2026-11-13: false = temporarily unavailable (listed, not orderable); MinStock = low-stock limit of the warehouses.
    bool Available = true, decimal? MinStock = null,
    // Only for a product counted in warehouses (then StockQty is the sum of their counted stock): what the open orders (placed, preparing, ready) will take. Null otherwise.
    decimal? ReservedQty = null,
    // Owner request 2026-12-27: the bonus limit as a percentage of the ordered quantity (null = no limit).
    decimal? BonusPercent = null,
    // Plan step 5.168: the barcode on the package.
    string? Barcode = null,
    // Plan step 5.172: what is in one unit, as it stands on the package ("100 ml", "20 tablets").
    string? PackSize = null)
{
    // Free stock: not tracked, or more than the open orders will take.
    public bool InStock => StockQty is null || StockQty - (ReservedQty ?? 0) > 0;
}

// Bonus (free units) against the product's bonus percentage (plan step 5.101). Over the limit when the bonus is more than
// Percent of the ordered quantity. No percentage set = no limit = never over.
public static class BonusRules
{
    public static bool IsOverLimit(decimal bonus, decimal quantity, decimal? percent) =>
        percent is { } p && bonus > 0 && bonus * 100m > p * quantity;
}

// StockQty is accepted for old clients and ignored: stock lives in the warehouses only (plan step 5.53).
public sealed record ProductDetailsRequest(string? Specialty, string? Manufacturer, DateOnly? ExpiryDate, decimal? StockQty, string? Notes, string? ScientificName = null, bool? Available = null, decimal? MinStock = null,
    decimal? BonusPercent = null, bool? TracksExpiry = null,
    // Plan step 5.168. Null keeps what is there, because apps that do not know the barcode send the other details; an empty text takes it away.
    string? Barcode = null,
    // Plan step 5.172: as the barcode, null keeps what is there and an empty text takes it away.
    string? PackSize = null);

// Plan step 5.140c: a product that tracks expiry must come in with its batch and expiry day in a require_batch warehouse.
public sealed record ExpiryFlagDto(Guid Id, string Code, string Name, bool TracksExpiry);
public sealed record TracksExpiryRequest(bool? TracksExpiry);

// Code is needed to create and ignored when editing (it never changes). Status: active (default) | inactive.
public sealed record SaveProductRequest(string? Code, string? Name, string? NameCkb, string? NameAr, string? NameEn, string? Unit, string? Currency,
    decimal? BasePrice, string? Status = null);

// A price of one product in one city (a place of kind city) between two days (both inclusive; no end = open).
public sealed record CityPriceDto(Guid Id, Guid ProductId, Guid CityId, string CityName, decimal Price, DateOnly ValidFrom, DateOnly? ValidTo);

// ValidFrom defaults to today (Iraq); ValidTo empty = open.
public sealed record CreateCityPriceRequest(Guid? CityId, decimal? Price, DateOnly? ValidFrom, DateOnly? ValidTo);

// The last valid day of a city price or a discount (not before its start, and not after an end it already has).
public sealed record EndRuleRequest(DateOnly? ValidTo);

// A discount of one customer: ProductId empty = all products (percent only); Kind: percent (0-100) | amount (per unit, in the product's currency).
public sealed record CustomerDiscountDto(Guid Id, Guid CustomerId, Guid? ProductId, string? ProductCode, string Kind, decimal Value, DateOnly ValidFrom, DateOnly? ValidTo);

public sealed record CreateDiscountRequest(Guid? ProductId, string? Kind, decimal? Value, DateOnly? ValidFrom, DateOnly? ValidTo);

// One discount that was applied, in the order it was applied.
public sealed record AppliedDiscountDto(Guid Id, string Kind, decimal Value, Guid? ProductId);

// What a customer pays for a product on a day. ListSource: base | city (the general price or the city's price); Price: after the discounts.
public sealed record EffectivePriceDto(Guid ProductId, string Code, string Name, string? NameCkb, string? NameAr, string? NameEn, string Unit,
    string Currency, decimal ListPrice, string ListSource, Guid? CityPriceId, IReadOnlyList<AppliedDiscountDto> Discounts, decimal Price,
    string? PhotoKey = null,
    bool PricesHidden = false,
    bool Available = true);

public sealed record ProductPhoto(string ContentType, byte[] Data);

public enum CatalogResult { Success, Forbidden, NotFound, InvalidData, Conflict, InvalidPrice, DuplicateCode, DuplicateCodeInactive, DuplicateBarcode }

// What an amount of money may look like (owner request 2026-11-27): Iraqi dinars have no fraction, dollars have two decimals.
public static class MoneyRules
{
    public static bool IsValidAmount(decimal amount, string? currency) => decimal.Round(amount, currency == "USD" ? 2 : 0) == amount;
}

// What the store reads for one customer and day: every active product with the general price and the city price that applies,
// and the discounts that are valid. The price itself is worked out by PriceCalculator.
public sealed record ProductPriceRow(ProductDto Product, decimal? CityPrice, Guid? CityPriceId);
public sealed record DiscountRow(Guid Id, Guid? ProductId, string Kind, decimal Value, DateTimeOffset CreatedAt);
public sealed record PricingData(IReadOnlyList<ProductPriceRow> Products, IReadOnlyList<DiscountRow> Discounts);

public enum ProductWriteResult { Success, NotFound, DuplicateCode, DuplicateBarcode }

public interface IProductStore
{
    Task<IReadOnlyList<ProductDto>> ListAsync(TenantId tenantId, bool includeInactive, string? query, CancellationToken cancellationToken);
    Task<IReadOnlyList<ExpiryFlagDto>> ListExpiryFlagsAsync(TenantId tenantId, CancellationToken cancellationToken);
    Task<bool> SetTracksExpiryAsync(TenantId tenantId, UserId actorId, Guid productId, bool tracksExpiry, CancellationToken cancellationToken);
    // The status ("active" / "inactive") of the product that has this code, or null when none has. Products are never deleted, only switched off, and the code stays taken.
    Task<string?> StatusOfCodeAsync(TenantId tenantId, string code, CancellationToken cancellationToken) => Task.FromResult<string?>(null);
    // The currency of a product (null when there is no such product): a city price and an amount discount are in it, so it decides how many decimals they may have.
    Task<string?> CurrencyOfAsync(TenantId tenantId, Guid productId, CancellationToken cancellationToken) => Task.FromResult<string?>(null);
    // Null when the code exists already.
    Task<Guid?> CreateAsync(TenantId tenantId, UserId actorId, SaveProductRequest product, CancellationToken cancellationToken);
    // NotFound when the product does not exist. A Code in the request (plan step 5.100) renames the product's code (DuplicateCode when another product has it); no Code leaves it as it is.
    Task<ProductWriteResult> UpdateAsync(TenantId tenantId, UserId actorId, Guid productId, SaveProductRequest product, CancellationToken cancellationToken);

    // Specialty, manufacturer, expiry day, stock and note (plan step 4.28); null clears. False when the product does not exist. Audit product.details_changed.
    Task<ProductWriteResult> SetDetailsAsync(TenantId tenantId, UserId actorId, Guid productId, ProductDetailsRequest details, CancellationToken cancellationToken) =>
        throw new NotSupportedException();

    // Plan step 4.40. Set: replaces the photo with a new random key (false = no such product); audit product.photo_changed. Remove: false = no photo. Get: by key, any company.
    Task<bool> SetPhotoAsync(TenantId tenantId, UserId actorId, Guid productId, ProductPhoto photo, CancellationToken cancellationToken) => throw new NotSupportedException();
    Task<bool> RemovePhotoAsync(TenantId tenantId, UserId actorId, Guid productId, CancellationToken cancellationToken) => throw new NotSupportedException();
    Task<ProductPhoto?> GetPhotoAsync(string key, CancellationToken cancellationToken) => throw new NotSupportedException();

    Task<IReadOnlyList<CityPriceDto>?> ListCityPricesAsync(TenantId tenantId, Guid productId, CancellationToken cancellationToken);
    // NotFound: product or city missing. InvalidData: the place is not a city. Conflict: the days overlap another price of the same product and city.
    Task<(CatalogResult Result, Guid? Id)> CreateCityPriceAsync(TenantId tenantId, UserId actorId, Guid productId, CreateCityPriceRequest request, DateOnly validFrom,
        CancellationToken cancellationToken);
    // NotFound: no such price. InvalidData: the end is before the start or after an end it has.
    Task<CatalogResult> EndCityPriceAsync(TenantId tenantId, UserId actorId, Guid cityPriceId, DateOnly validTo, CancellationToken cancellationToken);

    Task<IReadOnlyList<CustomerDiscountDto>> ListDiscountsAsync(TenantId tenantId, Guid customerId, CancellationToken cancellationToken);
    // NotFound: customer or product missing.
    Task<(CatalogResult Result, Guid? Id)> CreateDiscountAsync(TenantId tenantId, UserId actorId, Guid customerId, CreateDiscountRequest request, DateOnly validFrom,
        CancellationToken cancellationToken);
    Task<CatalogResult> EndDiscountAsync(TenantId tenantId, UserId actorId, Guid discountId, DateOnly validTo, CancellationToken cancellationToken);

    Task<PricingData> GetPricingAsync(TenantId tenantId, Guid customerId, DateOnly day, CancellationToken cancellationToken);
}

// Worked out here, not in SQL: list price (the city price when there is one, else the general price), then every valid discount oldest
// first, each on the price left: a percentage takes that share, an amount takes that much per unit; never below 0; three decimals.
public static class PriceCalculator
{
    public static (decimal Price, IReadOnlyList<AppliedDiscountDto> Applied) Apply(decimal listPrice, Guid productId, IEnumerable<DiscountRow> discounts)
    {
        var price = listPrice;
        var applied = new List<AppliedDiscountDto>();
        foreach (var d in discounts.Where(d => d.ProductId is null || d.ProductId == productId).OrderBy(d => d.CreatedAt).ThenBy(d => d.Id))
        {
            if (d.Kind == "percent") price -= price * d.Value / 100m;
            else if (d.ProductId is not null) price -= d.Value;   // an amount belongs to one product
            else continue;
            price = Math.Max(0m, decimal.Round(price, 3, MidpointRounding.AwayFromZero));
            applied.Add(new AppliedDiscountDto(d.Id, d.Kind, d.Value, d.ProductId));
        }
        return (price, applied);
    }
}

public sealed partial class CatalogService(IProductStore store, IPermissionStore permissions, ICustomerStore customers, TimeProvider clock, PriceVisibility visibility)
{
    public const int MaxCodeLength = 40;
    public const int MaxNameLength = 160;
    public const int MaxUnitLength = 40;
    public const decimal MaxPrice = 999_999_999_999m;
    public static readonly string[] Currencies = ["IQD", "USD"];

    [GeneratedRegex("^[A-Za-z0-9][A-Za-z0-9._-]*$")]
    private static partial Regex CodePattern();
    internal static bool IsCode(string code) => CodePattern().IsMatch(code);
    internal static bool IsBarcode(string barcode) => barcode.Length is >= 4 and <= 40 && barcode.All(c => char.IsAsciiLetterOrDigit(c) || c is '.' or '-');

    public async Task<(CatalogResult Result, IReadOnlyList<ProductDto> Items)> ListAsync(TenantId tenantId, UserId actorId, bool includeInactive, string? query,
        CancellationToken cancellationToken)
    {
        if (!await CanAsync(tenantId, actorId, PermissionKeys.CatalogRead, cancellationToken)) return (CatalogResult.Forbidden, Array.Empty<ProductDto>());
        // Only managers see inactive products.
        var inactive = includeInactive && await CanAsync(tenantId, actorId, PermissionKeys.CatalogManage, cancellationToken);
        var text = string.IsNullOrWhiteSpace(query) ? null : query.Trim();
        if (text is { Length: > MaxNameLength }) return (CatalogResult.InvalidData, Array.Empty<ProductDto>());
        var items = await store.ListAsync(tenantId, inactive, text, cancellationToken);
        return (CatalogResult.Success, await visibility.HiddenWithoutCustomerAsync(tenantId, actorId, cancellationToken) ? items.Select(PriceVisibility.Mask).ToList() : items);
    }

    public async Task<(CatalogResult Result, Guid? Id)> CreateAsync(TenantId tenantId, UserId actorId, SaveProductRequest request, CancellationToken cancellationToken)
    {
        if (!await CanAsync(tenantId, actorId, PermissionKeys.CatalogManage, cancellationToken)) return (CatalogResult.Forbidden, null);
        var code = request.Code?.Trim();
        if (code is null || code.Length is 0 or > MaxCodeLength || !CodePattern().IsMatch(code)) return (CatalogResult.InvalidData, null);
        if (Clean(request, out var clean) is { } error && error != CatalogResult.Success) return (error, null);
        var id = await store.CreateAsync(tenantId, actorId, clean! with { Code = code }, cancellationToken);
        if (id is not null) return (CatalogResult.Success, id);
        // The code is taken: say whether by a product that was only switched off (the owner thinks of those as deleted).
        return await store.StatusOfCodeAsync(tenantId, code, cancellationToken) == "inactive" ? (CatalogResult.DuplicateCodeInactive, null) : (CatalogResult.DuplicateCode, null);
    }

    public async Task<CatalogResult> UpdateAsync(TenantId tenantId, UserId actorId, Guid productId, SaveProductRequest request, CancellationToken cancellationToken)
    {
        if (!await CanAsync(tenantId, actorId, PermissionKeys.CatalogManage, cancellationToken)) return CatalogResult.Forbidden;
        if (productId == Guid.Empty) return CatalogResult.InvalidData;
        if (Clean(request, out var clean) is { } error && error != CatalogResult.Success) return error;
        // Plan step 5.100: the code can be changed (a wrong or old code). Old orders keep the code they were made with; the product keeps its id, prices and stock.
        var code = request.Code?.Trim();
        if (code is not null && (code.Length is 0 or > MaxCodeLength || !CodePattern().IsMatch(code))) return CatalogResult.InvalidData;
        var result = await store.UpdateAsync(tenantId, actorId, productId, clean! with { Code = code }, cancellationToken);
        if (result == ProductWriteResult.DuplicateCode) return await store.StatusOfCodeAsync(tenantId, code!, cancellationToken) == "inactive" ? CatalogResult.DuplicateCodeInactive : CatalogResult.DuplicateCode;
        return result == ProductWriteResult.Success ? CatalogResult.Success : CatalogResult.NotFound;
    }

    public const int MaxManufacturerLength = 100;
    public const int MaxScientificNameLength = 150;
    public const int MaxNotesLength = 500;
    public const int MaxPackSizeLength = 60;
    public const int MaxPhotoBytes = 1_048_576;

    // JPEG, PNG or WEBP by the first bytes (the header the phone sent is not trusted); up to 1 MB. InvalidData otherwise.
    public static string? PhotoTypeOf(ReadOnlySpan<byte> data)
    {
        if (data.Length is 0 or > MaxPhotoBytes) return null;
        if (data.Length >= 3 && data[0] == 0xFF && data[1] == 0xD8 && data[2] == 0xFF) return "image/jpeg";
        if (data.Length >= 8 && data[..8].SequenceEqual(new byte[] { 0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A })) return "image/png";
        if (data.Length >= 12 && data[..4].SequenceEqual("RIFF"u8) && data[8..12].SequenceEqual("WEBP"u8)) return "image/webp";
        return null;
    }

    public async Task<CatalogResult> SetPhotoAsync(TenantId tenantId, UserId actorId, Guid productId, byte[] data, CancellationToken cancellationToken)
    {
        if (!await CanAsync(tenantId, actorId, PermissionKeys.CatalogManage, cancellationToken)) return CatalogResult.Forbidden;
        var type = PhotoTypeOf(data);
        if (productId == Guid.Empty || type is null) return CatalogResult.InvalidData;
        return await store.SetPhotoAsync(tenantId, actorId, productId, new ProductPhoto(type, data), cancellationToken) ? CatalogResult.Success : CatalogResult.NotFound;
    }

    public async Task<CatalogResult> RemovePhotoAsync(TenantId tenantId, UserId actorId, Guid productId, CancellationToken cancellationToken)
    {
        if (!await CanAsync(tenantId, actorId, PermissionKeys.CatalogManage, cancellationToken)) return CatalogResult.Forbidden;
        if (productId == Guid.Empty) return CatalogResult.InvalidData;
        return await store.RemovePhotoAsync(tenantId, actorId, productId, cancellationToken) ? CatalogResult.Success : CatalogResult.NotFound;
    }

    // Public: the key is 32 random hex characters.
    public Task<ProductPhoto?> GetPhotoAsync(string key, CancellationToken cancellationToken) =>
        key.Length == 32 && key.All(Uri.IsHexDigit) ? store.GetPhotoAsync(key.ToLowerInvariant(), cancellationToken) : Task.FromResult<ProductPhoto?>(null);

    // catalog.manage; an empty text or null clears a field. The quantity has up to three decimals.
    public async Task<CatalogResult> SetDetailsAsync(TenantId tenantId, UserId actorId, Guid productId, ProductDetailsRequest request, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(request);
        if (!await CanAsync(tenantId, actorId, PermissionKeys.CatalogManage, cancellationToken)) return CatalogResult.Forbidden;
        string? Opt(string? value) => string.IsNullOrWhiteSpace(value) ? null : value.Trim();
        var specialty = Opt(request.Specialty);
        var manufacturer = Opt(request.Manufacturer);
        var notes = Opt(request.Notes);
        var scientific = Opt(request.ScientificName);
        var barcode = request.Barcode?.Trim();   // letters and digits of the package, as a scanner reads them
        if (barcode is { Length: > 0 } && !IsBarcode(barcode)) return CatalogResult.InvalidData;
        var pack = request.PackSize?.Trim();
        if (pack?.Length > MaxPackSizeLength) return CatalogResult.InvalidData;
        if (productId == Guid.Empty || scientific?.Length > MaxScientificNameLength || (specialty is not null && !DoctorSpecialties.Keys.Contains(specialty)) || manufacturer?.Length > MaxManufacturerLength ||
            notes?.Length > MaxNotesLength || request.StockQty is { } qty && !(qty >= 0 && qty <= MaxPrice && decimal.Round(qty, 3) == qty) ||
            request.MinStock is { } min && !(min >= 0 && min <= MaxPrice && decimal.Round(min, 3) == min) ||
            request.BonusPercent is { } bonusPercent && !(bonusPercent >= 0 && bonusPercent <= 100 && decimal.Round(bonusPercent, 2) == bonusPercent))
            return CatalogResult.InvalidData;
        var written = await store.SetDetailsAsync(tenantId, actorId, productId, new ProductDetailsRequest(specialty, manufacturer, request.ExpiryDate, request.StockQty, notes, scientific, request.Available, request.MinStock, request.BonusPercent, request.TracksExpiry, barcode, pack), cancellationToken);
        return written switch { ProductWriteResult.Success => CatalogResult.Success, ProductWriteResult.DuplicateBarcode => CatalogResult.DuplicateBarcode, _ => CatalogResult.NotFound };
    }

    // The warehouse managers decide these two settings (warehouses.manage).
    public async Task<(CatalogResult Result, IReadOnlyList<ExpiryFlagDto>? Items)> ListExpiryFlagsAsync(TenantId tenantId, UserId actorId, CancellationToken cancellationToken)
    {
        if (!await CanAsync(tenantId, actorId, PermissionKeys.WarehousesManage, cancellationToken)) return (CatalogResult.Forbidden, null);
        return (CatalogResult.Success, await store.ListExpiryFlagsAsync(tenantId, cancellationToken));
    }

    public async Task<CatalogResult> SetTracksExpiryAsync(TenantId tenantId, UserId actorId, Guid productId, bool tracksExpiry, CancellationToken cancellationToken)
    {
        if (!await CanAsync(tenantId, actorId, PermissionKeys.WarehousesManage, cancellationToken)) return CatalogResult.Forbidden;
        if (productId == Guid.Empty) return CatalogResult.InvalidData;
        return await store.SetTracksExpiryAsync(tenantId, actorId, productId, tracksExpiry, cancellationToken) ? CatalogResult.Success : CatalogResult.NotFound;
    }

    public async Task<(CatalogResult Result, IReadOnlyList<CityPriceDto>? Items)> ListCityPricesAsync(TenantId tenantId, UserId actorId, Guid productId, CancellationToken cancellationToken)
    {
        if (!await CanAsync(tenantId, actorId, PermissionKeys.CatalogRead, cancellationToken)) return (CatalogResult.Forbidden, null);
        var items = productId == Guid.Empty ? null : await store.ListCityPricesAsync(tenantId, productId, cancellationToken);
        return items is null ? (CatalogResult.NotFound, null) : (CatalogResult.Success, items);
    }

    public async Task<(CatalogResult Result, Guid? Id)> CreateCityPriceAsync(TenantId tenantId, UserId actorId, Guid productId, CreateCityPriceRequest request,
        CancellationToken cancellationToken)
    {
        if (!await CanAsync(tenantId, actorId, PermissionKeys.CatalogManage, cancellationToken)) return (CatalogResult.Forbidden, null);
        var from = request.ValidFrom ?? IraqCalendar.Today(clock);
        if (productId == Guid.Empty || request.CityId is null || request.CityId == Guid.Empty || !ValidPrice(request.Price) || request.ValidTo is { } to && to < from)
            return (CatalogResult.InvalidData, null);
        // Dinars have no fraction, dollars have two decimals (5.66); a product that does not exist is answered by the store (NotFound).
        if (await store.CurrencyOfAsync(tenantId, productId, cancellationToken) is { } currency && !MoneyRules.IsValidAmount(request.Price!.Value, currency)) return (CatalogResult.InvalidPrice, null);
        return await store.CreateCityPriceAsync(tenantId, actorId, productId, request, from, cancellationToken);
    }

    public async Task<CatalogResult> EndCityPriceAsync(TenantId tenantId, UserId actorId, Guid cityPriceId, EndRuleRequest request, CancellationToken cancellationToken)
    {
        if (!await CanAsync(tenantId, actorId, PermissionKeys.CatalogManage, cancellationToken)) return CatalogResult.Forbidden;
        if (cityPriceId == Guid.Empty || request.ValidTo is null) return CatalogResult.InvalidData;
        return await store.EndCityPriceAsync(tenantId, actorId, cityPriceId, request.ValidTo.Value, cancellationToken);
    }

    // Discounts of a customer: catalog.read and a customer inside the caller's customers.read scope (else NotFound).
    public async Task<(CatalogResult Result, IReadOnlyList<CustomerDiscountDto>? Items)> ListDiscountsAsync(TenantId tenantId, UserId actorId, Guid customerId,
        CancellationToken cancellationToken)
    {
        var (result, _) = await FindCustomerAsync(tenantId, actorId, customerId, cancellationToken);
        return result == CatalogResult.Success ? (result, await store.ListDiscountsAsync(tenantId, customerId, cancellationToken)) : (result, null);
    }

    public async Task<(CatalogResult Result, Guid? Id)> CreateDiscountAsync(TenantId tenantId, UserId actorId, Guid customerId, CreateDiscountRequest request,
        CancellationToken cancellationToken)
    {
        if (!await CanAsync(tenantId, actorId, PermissionKeys.CatalogManage, cancellationToken)) return (CatalogResult.Forbidden, null);
        var from = request.ValidFrom ?? IraqCalendar.Today(clock);
        var percent = request.Kind == "percent";
        if (customerId == Guid.Empty || request.ProductId == Guid.Empty || request.Kind is not ("percent" or "amount") ||
            request.Value is not > 0 || decimal.Round(request.Value.Value, 3) != request.Value || request.Value > (percent ? 100m : MaxPrice) ||
            (!percent && request.ProductId is null) || request.ValidTo is { } to && to < from)
            return (CatalogResult.InvalidData, null);
        // An amount is in the currency of its product, so it follows the same decimals rule as a price (a percentage keeps its three decimals).
        if (!percent && await store.CurrencyOfAsync(tenantId, request.ProductId!.Value, cancellationToken) is { } currency && !MoneyRules.IsValidAmount(request.Value!.Value, currency)) return (CatalogResult.InvalidPrice, null);
        return await store.CreateDiscountAsync(tenantId, actorId, customerId, request, from, cancellationToken);
    }

    public async Task<CatalogResult> EndDiscountAsync(TenantId tenantId, UserId actorId, Guid discountId, EndRuleRequest request, CancellationToken cancellationToken)
    {
        if (!await CanAsync(tenantId, actorId, PermissionKeys.CatalogManage, cancellationToken)) return CatalogResult.Forbidden;
        if (discountId == Guid.Empty || request.ValidTo is null) return CatalogResult.InvalidData;
        return await store.EndDiscountAsync(tenantId, actorId, discountId, request.ValidTo.Value, cancellationToken);
    }

    // The prices a customer gets on a day (default today in Iraq): the general or city price, then the discounts. Needs catalog.read and
    // a customer inside the caller's customers.read scope. Orders take prices from here, never from the phone.
    public async Task<(CatalogResult Result, IReadOnlyList<EffectivePriceDto>? Items)> PricesForCustomerAsync(TenantId tenantId, UserId actorId, Guid customerId, DateOnly? day,
        CancellationToken cancellationToken)
    {
        var (result, _) = await FindCustomerAsync(tenantId, actorId, customerId, cancellationToken);
        if (result != CatalogResult.Success) return (result, null);
        var data = await store.GetPricingAsync(tenantId, customerId, day ?? IraqCalendar.Today(clock), cancellationToken);
        var items = data.Products.Select(row =>
        {
            var list = row.CityPrice ?? row.Product.BasePrice;
            var (price, applied) = PriceCalculator.Apply(list, row.Product.Id, data.Discounts);
            var p = row.Product;
            return new EffectivePriceDto(p.Id, p.Code, p.Name, p.NameCkb, p.NameAr, p.NameEn, p.Unit, p.Currency, list, row.CityPrice is null ? "base" : "city", row.CityPriceId, applied, price, p.PhotoKey, false, p.Available);
        }).ToList();
        if ((await visibility.HiddenForAsync(tenantId, actorId, [customerId], cancellationToken)).Contains(customerId)) items = items.Select(PriceVisibility.Mask).ToList();
        return (CatalogResult.Success, items);
    }

    private async Task<(CatalogResult Result, CustomerDto? Customer)> FindCustomerAsync(TenantId tenantId, UserId actorId, Guid customerId, CancellationToken cancellationToken)
    {
        if (!await CanAsync(tenantId, actorId, PermissionKeys.CatalogRead, cancellationToken)) return (CatalogResult.Forbidden, null);
        var scope = await permissions.GetAccessScopeAsync(tenantId, actorId, PermissionKeys.CustomersRead, cancellationToken);
        if (scope is null) return (CatalogResult.Forbidden, null);
        if (customerId == Guid.Empty) return (CatalogResult.InvalidData, null);
        var customer = await customers.GetByIdAsync(tenantId, new CustomerId(customerId), scope, cancellationToken);
        return customer is null ? (CatalogResult.NotFound, null) : (CatalogResult.Success, customer);
    }

    private async Task<bool> CanAsync(TenantId tenantId, UserId actorId, string permission, CancellationToken cancellationToken) =>
        !tenantId.IsEmpty && !actorId.IsEmpty && await permissions.GetAccessScopeAsync(tenantId, actorId, permission, cancellationToken) is not null;

    private static bool ValidPrice(decimal? price) => price is >= 0 and <= MaxPrice && decimal.Round(price.Value, 3) == price.Value;

    // The fields every save needs, trimmed. Success with the cleaned request, or InvalidData.
    private static CatalogResult? Clean(SaveProductRequest request, out SaveProductRequest? clean)
    {
        clean = null;
        string? Opt(string? value) => string.IsNullOrWhiteSpace(value) ? null : value.Trim();
        var name = request.Name?.Trim();
        var unit = request.Unit?.Trim();
        var status = request.Status ?? "active";
        if (string.IsNullOrEmpty(name) || name.Length > MaxNameLength || string.IsNullOrEmpty(unit) || unit.Length > MaxUnitLength ||
            request.Currency is null || !Currencies.Contains(request.Currency) || !ValidPrice(request.BasePrice) || status is not ("active" or "inactive") ||
            Opt(request.NameCkb)?.Length > MaxNameLength || Opt(request.NameAr)?.Length > MaxNameLength || Opt(request.NameEn)?.Length > MaxNameLength)
            return CatalogResult.InvalidData;
        if (!MoneyRules.IsValidAmount(request.BasePrice!.Value, request.Currency)) return CatalogResult.InvalidPrice;
        clean = request with { Name = name, Unit = unit, NameCkb = Opt(request.NameCkb), NameAr = Opt(request.NameAr), NameEn = Opt(request.NameEn), Status = status };
        return CatalogResult.Success;
    }
}
