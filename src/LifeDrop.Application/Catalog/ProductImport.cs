using LifeDrop.Application.Accounting;
using LifeDrop.Application.Roles;
using LifeDrop.Domain.Common;

namespace LifeDrop.Application.Catalog;

// Many products from one file (plan step 5.172). Every row is checked first and nothing is made when one is wrong. A code that exists already is skipped and never changed, so the same file can be sent again.
public sealed record ProductImportRow(string? Code, string? Name, string? NameCkb = null, string? NameAr = null, string? NameEn = null, string? Unit = null, string? Currency = null, decimal? Price = null, string? Manufacturer = null,
    string? ScientificName = null, string? Specialty = null, string? Barcode = null, string? PackSize = null, decimal? MinStock = null, bool? TracksExpiry = null);
public sealed record ImportProductsRequest(IReadOnlyList<ProductImportRow>? Rows, bool? DryRun = null);
// Row: the number of the row in the file (1 = the first after the header). Code: required | too_long | invalid | twice | taken.
public sealed record ProductImportError(int Row, string Field, string Code);
public sealed record ImportProductsResult(int Created, int Existing, IReadOnlyList<ProductImportError> Errors, bool DryRun);
public sealed record ProductToImport(int Row, SaveProductRequest Product, ProductDetailsRequest Details);

public interface IProductImportStore
{
    // All in one transaction (rolled back for a dry run). TakenBarcodes: the rows whose barcode belongs to another product; then nothing is made.
    Task<(int Created, int Existing, IReadOnlyList<int> TakenBarcodes)> ImportAsync(TenantId tenantId, UserId actorId, IReadOnlyList<ProductToImport> rows, bool dryRun, CancellationToken cancellationToken);
}

public sealed class ProductImport(IProductImportStore store, IPermissionStore permissions)
{
    public const int MaxRows = 1000;

    public async Task<(LedgerResult Result, ImportProductsResult? Done)> ImportAsync(TenantId tenantId, UserId actorId, ImportProductsRequest? request, CancellationToken cancellationToken)
    {
        if (tenantId.IsEmpty || actorId.IsEmpty || !await permissions.HasPermissionAsync(tenantId, actorId, PermissionKeys.CatalogManage, cancellationToken)) return (LedgerResult.Forbidden, null);
        if (request?.Rows is not { Count: > 0 and <= MaxRows } given || given.Any(r => r is null)) return (LedgerResult.InvalidData, null);
        var errors = new List<ProductImportError>();
        var rows = given.Select((row, i) => Check(row, i + 1, errors)).ToList();
        void Twice(string field, Func<ProductToImport, string?> value)
        {
            foreach (var same in rows.Where(r => !string.IsNullOrEmpty(value(r))).GroupBy(value).Where(g => g.Count() > 1)) errors.AddRange(same.Skip(1).Select(r => new ProductImportError(r.Row, field, "twice")));
        }
        Twice("code", r => r.Product.Code);
        Twice("barcode", r => r.Details.Barcode);
        var dryRun = request.DryRun == true;
        if (errors.Count > 0) return (LedgerResult.Success, new ImportProductsResult(0, 0, errors.OrderBy(e => e.Row).ToList(), dryRun));
        var (created, existing, taken) = await store.ImportAsync(tenantId, actorId, rows, dryRun, cancellationToken);
        return (LedgerResult.Success, new ImportProductsResult(created, existing, taken.Select(r => new ProductImportError(r, "barcode", "taken")).ToList(), dryRun));
    }

    private static ProductToImport Check(ProductImportRow row, int number, List<ProductImportError> errors)
    {
        string? Text(string? value, string field, int most, bool needed = false)
        {
            var text = string.IsNullOrWhiteSpace(value) ? null : value.Trim();
            if (text is null && needed) errors.Add(new(number, field, "required"));
            else if (text?.Length > most) errors.Add(new(number, field, "too_long"));
            return text;
        }
        void Is(bool good, string field) { if (!good) errors.Add(new(number, field, "invalid")); }

        var code = Text(row.Code, "code", CatalogService.MaxCodeLength, true);
        Is(code is null || code.Length > CatalogService.MaxCodeLength || CatalogService.IsCode(code), "code");
        var currency = Text(row.Currency, "currency", 3, true)?.ToUpperInvariant();
        Is(currency is null || currency.Length > 3 || CatalogService.Currencies.Contains(currency), "currency");
        if (row.Price is null) errors.Add(new(number, "price", "required"));
        else Is(row.Price is >= 0 and <= CatalogService.MaxPrice && MoneyRules.IsValidAmount(row.Price.Value, currency), "price");
        var specialty = Text(row.Specialty, "specialty", 40)?.ToLowerInvariant();
        Is(specialty is null || specialty.Length > 40 || LifeDrop.Application.Customers.DoctorSpecialties.Keys.Contains(specialty), "specialty");
        var barcode = Text(row.Barcode, "barcode", 40);
        Is(barcode is null || barcode.Length > 40 || CatalogService.IsBarcode(barcode), "barcode");
        Is(row.MinStock is null || (row.MinStock is >= 0 and <= CatalogService.MaxPrice && decimal.Round(row.MinStock.Value, 3) == row.MinStock), "min_stock");
        return new ProductToImport(number,
            new SaveProductRequest(code, Text(row.Name, "name", CatalogService.MaxNameLength, true), Text(row.NameCkb, "name_ckb", CatalogService.MaxNameLength), Text(row.NameAr, "name_ar", CatalogService.MaxNameLength), Text(row.NameEn, "name_en", CatalogService.MaxNameLength),
                Text(row.Unit, "unit", CatalogService.MaxUnitLength, true), currency, row.Price, "active"),
            new ProductDetailsRequest(specialty, Text(row.Manufacturer, "manufacturer", CatalogService.MaxManufacturerLength), null, null, null, Text(row.ScientificName, "scientific_name", CatalogService.MaxScientificNameLength), null, row.MinStock, null, row.TracksExpiry,
                barcode, Text(row.PackSize, "pack_size", CatalogService.MaxPackSizeLength)));
    }
}
