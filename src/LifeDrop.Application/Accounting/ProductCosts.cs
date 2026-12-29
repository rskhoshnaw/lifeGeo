using LifeDrop.Application.Roles;
using LifeDrop.Application.Visits;
using LifeDrop.Domain.Common;

namespace LifeDrop.Application.Accounting;

// What the goods cost (plan step 5.154, docs/ERP-DESIGN.md): the weighted average of every product, costs from a list, and the value of the stock. All in the currency of the books.

// Average null: the cost is not known. LastPurchase: what one piece cost at the newest receipt.
public sealed record ProductCostDto(Guid ProductId, string Code, string Name, string Unit, decimal Quantity, decimal? Average, decimal? Value, decimal? LastPurchase, DateOnly? LastPurchaseDate);
public sealed record ProductCostEventDto(long Seq, string Kind, decimal Quantity, decimal? OldAverage, decimal? NewAverage, decimal ValueChange, decimal ExpenseChange, string? Note, string? Actor, DateTimeOffset At);
public sealed record CostRowRequest(string? Code, decimal Cost);
// DryRun: tells what would happen and changes nothing.
public sealed record SetCostsRequest(bool DryRun, string? Currency, string? Note, IReadOnlyList<CostRowRequest>? Rows);
// State: new, changed, same, unknown (no such product), repeated (twice in the list).
public sealed record CostRowDto(int Line, string Code, Guid? ProductId, string? Name, string State, decimal? Quantity, decimal? OldAverage, decimal? NewAverage, decimal ValueChange);
public sealed record WarehouseValueDto(Guid WarehouseId, string WarehouseName, int Products, decimal Quantity, decimal Value, int WithoutCost);
public sealed record ProductValueDto(Guid WarehouseId, Guid ProductId, string Code, string Name, string Unit, decimal Quantity, decimal? Average, decimal? Value);
public sealed record StockValueDto(decimal Value, int WithoutCost, IReadOnlyList<WarehouseValueDto> Warehouses, IReadOnlyList<ProductValueDto> Products);

public interface IProductCostStore
{
    Task<IReadOnlyList<ProductCostDto>> ListAsync(TenantId tenantId, bool onlyMissing, CancellationToken cancellationToken);
    Task<IReadOnlyList<ProductCostEventDto>> ListEventsAsync(TenantId tenantId, Guid productId, CancellationToken cancellationToken);
    Task<(LedgerResult Result, IReadOnlyList<CostRowDto>? Rows)> SetAsync(TenantId tenantId, UserId actorId, SetCostsRequest request, DateOnly today, CancellationToken cancellationToken);
    Task<StockValueDto> StockValueAsync(TenantId tenantId, CancellationToken cancellationToken);
}

public sealed class ProductCosts(IProductCostStore store, IPermissionStore permissions, TimeProvider clock)
{
    private static readonly string[] Read = [PermissionKeys.CostsRead];
    private Task<bool> MayReadAsync(TenantId tenantId, UserId actorId, CancellationToken cancellationToken) => permissions.MayAsync(tenantId, actorId, Read, cancellationToken);

    public async Task<(LedgerResult Result, IReadOnlyList<ProductCostDto>? Rows)> ListAsync(TenantId tenantId, UserId actorId, bool? missing, CancellationToken cancellationToken) =>
        await MayReadAsync(tenantId, actorId, cancellationToken) ? (LedgerResult.Success, await store.ListAsync(tenantId, missing == true, cancellationToken)) : (LedgerResult.Forbidden, null);

    public async Task<(LedgerResult Result, IReadOnlyList<ProductCostEventDto>? Rows)> ListEventsAsync(TenantId tenantId, UserId actorId, Guid productId, CancellationToken cancellationToken) =>
        await MayReadAsync(tenantId, actorId, cancellationToken) ? (LedgerResult.Success, await store.ListEventsAsync(tenantId, productId, cancellationToken)) : (LedgerResult.Forbidden, null);

    public async Task<(LedgerResult Result, StockValueDto? Value)> StockValueAsync(TenantId tenantId, UserId actorId, CancellationToken cancellationToken) =>
        await MayReadAsync(tenantId, actorId, cancellationToken) ? (LedgerResult.Success, await store.StockValueAsync(tenantId, cancellationToken)) : (LedgerResult.Forbidden, null);

    // Whoever manages the books types costs and also sees them.
    public async Task<(LedgerResult Result, IReadOnlyList<CostRowDto>? Rows)> SetAsync(TenantId tenantId, UserId actorId, SetCostsRequest? request, CancellationToken cancellationToken)
    {
        if (!await permissions.MayAsync(tenantId, actorId, FinanceAccess.Manage, cancellationToken) || !await MayReadAsync(tenantId, actorId, cancellationToken)) return (LedgerResult.Forbidden, null);
        var note = string.IsNullOrWhiteSpace(request?.Note) ? null : request.Note.Trim();
        if (request?.Rows is not { Count: > 0 and <= 5000 } rows || !Treasury.Currencies.Contains(request.Currency) || note?.Length > 500 || rows.Any(r => string.IsNullOrWhiteSpace(r.Code) || r.Code.Length > 60 || r.Cost < 0 || r.Cost >= 1_000_000_000m || decimal.Round(r.Cost, 8) != r.Cost))
            return (LedgerResult.InvalidData, null);
        return await store.SetAsync(tenantId, actorId, request with { Note = note }, IraqCalendar.Today(clock), cancellationToken);
    }
}
