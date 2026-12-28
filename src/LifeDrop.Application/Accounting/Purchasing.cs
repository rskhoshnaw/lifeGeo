using LifeDrop.Application.Roles;
using LifeDrop.Application.Visits;
using LifeDrop.Domain.Common;

namespace LifeDrop.Application.Accounting;

// Suppliers, purchase orders and goods receipts (plan steps 5.151-5.153, docs/ERP-DESIGN.md). Money is decimal here and numeric in the database.
// A price or a balance is null for whoever may not see purchase prices (costs.read); the writer of an order sees the prices of that order.

// Above zero = we owe the supplier.
public sealed record SupplierDto(Guid Id, string Name, string? Phone, string? City, string? Address, string? TaxNumber, int? PaymentDays, string Currency, string? Note, bool IsActive, decimal? BalanceIqd, decimal? BalanceUsd);
// The id of every new document is chosen by the client, so sending the same request twice makes one.
public sealed record SupplierRequest(Guid Id, string? Name, string? Phone, string? City, string? Address, string? TaxNumber, int? PaymentDays, string? Currency, string? Note, bool? IsActive);
public sealed record SupplierStatementLineDto(long Seq, DateOnly Date, string Kind, string Currency, decimal Amount, decimal Running, string? Note, Guid RefId);

public sealed record PurchaseOrderDto(Guid Id, long Seq, string Number, Guid SupplierId, string SupplierName, Guid WarehouseId, string WarehouseName, string Currency, DateOnly Date, DateOnly? ExpectedDate, string Status, decimal? Total,
    decimal Ordered, decimal Received, string? Note, int Version, string? CreatedBy, string? ApprovedBy, DateTimeOffset? ApprovedAt,
    string? FirstApprovedBy = null);   // the first of two people approved it, the second one is waited for (step 5.163)
public sealed record PurchaseOrderItemDto(Guid Id, Guid ProductId, string ProductCode, string ProductName, string Unit, bool TracksExpiry, decimal Quantity, decimal Received, decimal? UnitPrice);
public sealed record PurchaseOrderEventDto(string Action, string? Note, string? Actor, DateTimeOffset At);
public sealed record PurchaseOrderDetailDto(PurchaseOrderDto Order, IReadOnlyList<PurchaseOrderItemDto> Items, IReadOnlyList<PurchaseOrderEventDto> Events);
public sealed record PurchaseLineRequest(Guid ProductId, decimal Quantity, decimal UnitPrice);
// Version null = a new order.
public sealed record PurchaseOrderRequest(Guid Id, int? Version, Guid SupplierId, Guid WarehouseId, string? Currency, DateOnly Date, DateOnly? ExpectedDate, string? Note, IReadOnlyList<PurchaseLineRequest>? Items);
public sealed record PurchaseStatusRequest(string? Status, string? Note, int Version);
public sealed record PurchaseQuantityRequest(decimal Quantity, string? Reason);
public sealed record PurchaseFilter(string? Status, Guid? SupplierId, Guid? WarehouseId, string? Query, long? Before, int Limit);

public sealed record GoodsReceiptDto(Guid Id, long Seq, string Number, Guid OrderId, string OrderNumber, string SupplierName, Guid WarehouseId, string WarehouseName, DateOnly Date, string? DeliveryNote, string? Note, decimal Quantity, decimal Damaged,
    string? CreatedBy, Guid? ReversesId, Guid? ReversedById);
public sealed record GoodsReceiptItemDto(Guid Id, Guid ProductId, string ProductCode, string ProductName, string Unit, string? Batch, DateOnly? Expiry, decimal Quantity, decimal Damaged);
public sealed record GoodsReceiptDetailDto(GoodsReceiptDto Receipt, IReadOnlyList<GoodsReceiptItemDto> Items);
public sealed record ReceiptLineRequest(Guid OrderItemId, string? Batch, DateOnly? Expiry, decimal Quantity, decimal Damaged);
public sealed record GoodsReceiptRequest(Guid Id, Guid OrderId, DateOnly Date, string? DeliveryNote, string? Note, IReadOnlyList<ReceiptLineRequest>? Items);
public sealed record ReverseDocumentRequest(Guid Id, DateOnly Date, string? Reason);

public sealed record PurchasingWarehouseDto(Guid Id, string Name, bool MayReceive);
public sealed record PurchasingProductDto(Guid Id, string Code, string Name, string Unit, bool TracksExpiry);
public sealed record PurchasingOptionsDto(IReadOnlyList<PurchasingWarehouseDto> Warehouses, IReadOnlyList<PurchasingProductDto> Products);
public sealed record PurchasingSummaryDto(int ActiveSuppliers, int OpenOrders, int AwaitingApproval, int AwaitingGoods);

// What one person may see: Staff = only the warehouses this user works in (null: every warehouse).
public sealed record PurchaseReach(Guid Actor, Guid? Staff, bool Prices);

public interface IPurchasingStore
{
    Task<PurchasingSummaryDto> SummaryAsync(TenantId tenantId, PurchaseReach reach, CancellationToken cancellationToken);
    Task<PurchasingOptionsDto> OptionsAsync(TenantId tenantId, PurchaseReach reach, Guid? receiver, bool mayReceive, CancellationToken cancellationToken);
    Task<IReadOnlyList<SupplierDto>> ListSuppliersAsync(TenantId tenantId, PurchaseReach reach, CancellationToken cancellationToken);
    Task<LedgerResult> SaveSupplierAsync(TenantId tenantId, UserId actorId, SupplierRequest supplier, bool isNew, CancellationToken cancellationToken);
    Task<IReadOnlyList<SupplierStatementLineDto>?> StatementAsync(TenantId tenantId, Guid supplierId, CancellationToken cancellationToken);
    Task<IReadOnlyList<PurchaseOrderDto>> ListOrdersAsync(TenantId tenantId, PurchaseReach reach, PurchaseFilter filter, CancellationToken cancellationToken);
    Task<PurchaseOrderDetailDto?> GetOrderAsync(TenantId tenantId, PurchaseReach reach, Guid orderId, CancellationToken cancellationToken);
    Task<LedgerResult> SaveOrderAsync(TenantId tenantId, UserId actorId, PurchaseOrderRequest order, CancellationToken cancellationToken);
    Task<LedgerResult> SetOrderStatusAsync(TenantId tenantId, UserId actorId, Guid orderId, string status, string? note, int version, CancellationToken cancellationToken);
    Task<LedgerResult> ChangeQuantityAsync(TenantId tenantId, UserId actorId, Guid orderId, Guid itemId, decimal quantity, string reason, CancellationToken cancellationToken);
    Task<IReadOnlyList<GoodsReceiptDto>> ListReceiptsAsync(TenantId tenantId, PurchaseReach reach, Guid? orderId, Guid? supplierId, Guid? warehouseId, long? before, int limit, CancellationToken cancellationToken);
    Task<GoodsReceiptDetailDto?> GetReceiptAsync(TenantId tenantId, PurchaseReach reach, Guid receiptId, CancellationToken cancellationToken);
    // receiver: the user has to work in the warehouse of the order (null: whoever reaches the whole company).
    Task<LedgerResult> ReceiveAsync(TenantId tenantId, UserId actorId, Guid? receiver, GoodsReceiptRequest receipt, CancellationToken cancellationToken);
    Task<LedgerResult> ReverseReceiptAsync(TenantId tenantId, UserId actorId, Guid? receiver, Guid receiptId, ReverseDocumentRequest request, CancellationToken cancellationToken);
}

public sealed class Purchasing(IPurchasingStore store, IPermissionStore permissions, TimeProvider clock)
{
    public static readonly string[] Statuses = ["draft", "submitted", "approved", "rejected", "closed", "cancelled"];
    private static readonly string[] MayRead = [PermissionKeys.PurchasingRead, PermissionKeys.PurchasingManage, PermissionKeys.PurchasingReceive, PermissionKeys.PurchasingBills, PermissionKeys.FinanceApprove];
    private static readonly string[] SeesPrices = [PermissionKeys.CostsRead, PermissionKeys.PurchasingBills, PermissionKeys.FinanceApprove];
    private const int MaxLines = 300;

    private static string? Clean(string? text) => string.IsNullOrWhiteSpace(text) ? null : text.Trim();
    private static bool IsQuantity(decimal value) => value is > 0 and < 1_000_000_000m && decimal.Round(value, 3) == value;
    private static bool IsPrice(decimal value) => value is >= 0 and < 1_000_000_000_000m && decimal.Round(value, 8) == value;
    private Task<AccessScope?> ScopeAsync(TenantId tenantId, UserId actorId, string key, CancellationToken cancellationToken) => permissions.GetAccessScopeAsync(tenantId, actorId, key, cancellationToken);

    // Whoever orders, approves or books bills sees every warehouse; the others the ones they work in, unless their role reaches the whole company. Null: nothing.
    private async Task<PurchaseReach?> ReachAsync(TenantId tenantId, UserId actorId, CancellationToken cancellationToken)
    {
        if (tenantId.IsEmpty || actorId.IsEmpty) return null;
        var (reads, everywhere) = (false, false);
        foreach (var key in MayRead)
        {
            if (await ScopeAsync(tenantId, actorId, key, cancellationToken) is not { } scope) continue;
            reads = true;
            everywhere |= scope.Scope == DataScope.Tenant || key == PermissionKeys.PurchasingManage;
        }
        return reads ? new PurchaseReach(actorId.Value, everywhere ? null : actorId.Value, await permissions.MayAsync(tenantId, actorId, SeesPrices, cancellationToken)) : null;
    }

    private async Task<(LedgerResult, T?)> ReadAsync<T>(TenantId tenantId, UserId actorId, Func<PurchaseReach, Task<T?>> read, CancellationToken cancellationToken) where T : class
    {
        if (await ReachAsync(tenantId, actorId, cancellationToken) is not { } reach) return (LedgerResult.Forbidden, null);
        return await read(reach) is { } value ? (LedgerResult.Success, value) : (LedgerResult.NotFound, null);
    }

    private async Task<bool> ManagesAsync(TenantId tenantId, UserId actorId, CancellationToken cancellationToken) => !tenantId.IsEmpty && !actorId.IsEmpty && await ScopeAsync(tenantId, actorId, PermissionKeys.PurchasingManage, cancellationToken) is not null;

    public Task<(LedgerResult Result, PurchasingSummaryDto? Summary)> SummaryAsync(TenantId tenantId, UserId actorId, CancellationToken cancellationToken) =>
        ReadAsync<PurchasingSummaryDto>(tenantId, actorId, async reach => await store.SummaryAsync(tenantId, reach, cancellationToken), cancellationToken);

    public Task<(LedgerResult Result, PurchasingOptionsDto? Options)> OptionsAsync(TenantId tenantId, UserId actorId, CancellationToken cancellationToken) =>
        ReadAsync<PurchasingOptionsDto>(tenantId, actorId, async reach =>
        {
            var receive = await ScopeAsync(tenantId, actorId, PermissionKeys.PurchasingReceive, cancellationToken);
            return await store.OptionsAsync(tenantId, reach, receive?.Scope == DataScope.Tenant ? null : actorId.Value, receive is not null, cancellationToken);
        }, cancellationToken);

    public Task<(LedgerResult Result, IReadOnlyList<SupplierDto>? Rows)> ListSuppliersAsync(TenantId tenantId, UserId actorId, CancellationToken cancellationToken) =>
        ReadAsync<IReadOnlyList<SupplierDto>>(tenantId, actorId, async reach => await store.ListSuppliersAsync(tenantId, reach, cancellationToken), cancellationToken);

    public async Task<LedgerResult> SaveSupplierAsync(TenantId tenantId, UserId actorId, SupplierRequest? request, bool isNew, CancellationToken cancellationToken)
    {
        if (!await ManagesAsync(tenantId, actorId, cancellationToken)) return LedgerResult.Forbidden;
        if (request is null) return LedgerResult.InvalidData;
        var supplier = request with { Name = Clean(request.Name), Phone = Clean(request.Phone), City = Clean(request.City), Address = Clean(request.Address), TaxNumber = Clean(request.TaxNumber), Note = Clean(request.Note), IsActive = request.IsActive ?? true };
        if (supplier.Id == Guid.Empty || supplier.Name is null || supplier.Name.Length > 160 || supplier.Phone?.Length > 40 || supplier.City?.Length > 100 || supplier.Address?.Length > 300 || supplier.TaxNumber?.Length > 60 || supplier.Note?.Length > 500
            || supplier.PaymentDays is < 0 or > 365 || !Treasury.Currencies.Contains(supplier.Currency)) return LedgerResult.InvalidData;
        return await store.SaveSupplierAsync(tenantId, actorId, supplier, isNew, cancellationToken);
    }

    public async Task<(LedgerResult Result, IReadOnlyList<SupplierStatementLineDto>? Rows)> StatementAsync(TenantId tenantId, UserId actorId, Guid supplierId, CancellationToken cancellationToken)
    {
        if (!await permissions.MayAsync(tenantId, actorId, SeesPrices, cancellationToken)) return (LedgerResult.Forbidden, null);
        var rows = await store.StatementAsync(tenantId, supplierId, cancellationToken);
        return rows is null ? (LedgerResult.NotFound, null) : (LedgerResult.Success, rows);
    }

    public async Task<(LedgerResult Result, IReadOnlyList<PurchaseOrderDto>? Rows)> ListOrdersAsync(TenantId tenantId, UserId actorId, string? status, Guid? supplierId, Guid? warehouseId, string? query, long? before, int? limit, CancellationToken cancellationToken)
    {
        if (limit is < 1 or > 200 || query?.Length > 100 || (status is not (null or "receivable") && !Statuses.Contains(status))) return (LedgerResult.InvalidData, null);
        return await ReadAsync<IReadOnlyList<PurchaseOrderDto>>(tenantId, actorId, async reach => await store.ListOrdersAsync(tenantId, reach, new PurchaseFilter(status, supplierId, warehouseId, Clean(query), before, limit ?? 50), cancellationToken), cancellationToken);
    }

    public Task<(LedgerResult Result, PurchaseOrderDetailDto? Order)> GetOrderAsync(TenantId tenantId, UserId actorId, Guid orderId, CancellationToken cancellationToken) =>
        ReadAsync(tenantId, actorId, reach => store.GetOrderAsync(tenantId, reach, orderId, cancellationToken), cancellationToken);

    public async Task<LedgerResult> SaveOrderAsync(TenantId tenantId, UserId actorId, PurchaseOrderRequest? request, CancellationToken cancellationToken)
    {
        if (!await ManagesAsync(tenantId, actorId, cancellationToken)) return LedgerResult.Forbidden;
        if (request?.Items is not { Count: > 0 and <= MaxLines } items || request.Id == Guid.Empty || !Treasury.Currencies.Contains(request.Currency) || request.Date > IraqCalendar.Today(clock) || request.ExpectedDate < request.Date || Clean(request.Note)?.Length > 500
            || items.Any(i => !IsQuantity(i.Quantity) || !IsPrice(i.UnitPrice)) || items.Select(i => i.ProductId).Distinct().Count() != items.Count) return LedgerResult.InvalidData;
        return await store.SaveOrderAsync(tenantId, actorId, request with { Note = Clean(request.Note) }, cancellationToken);
    }

    public async Task<LedgerResult> SetOrderStatusAsync(TenantId tenantId, UserId actorId, Guid orderId, PurchaseStatusRequest? request, CancellationToken cancellationToken)
    {
        // The permission first: nobody learns from the answer what else would be wrong. Approving, refusing and taking up a closed order again is the approver's.
        var allowed = request?.Status is "approved" or "rejected" ? await permissions.MayAsync(tenantId, actorId, [PermissionKeys.FinanceApprove], cancellationToken) : await ManagesAsync(tenantId, actorId, cancellationToken);
        if (!allowed) return LedgerResult.Forbidden;
        var note = Clean(request?.Note);
        if (request?.Status is not ("submitted" or "approved" or "rejected" or "closed" or "cancelled") || note?.Length > 500 || (note is null && request.Status is ("rejected" or "closed" or "cancelled"))) return LedgerResult.InvalidData;
        return await store.SetOrderStatusAsync(tenantId, actorId, orderId, request.Status, note, request.Version, cancellationToken);
    }

    public async Task<LedgerResult> ChangeQuantityAsync(TenantId tenantId, UserId actorId, Guid orderId, Guid itemId, PurchaseQuantityRequest? request, CancellationToken cancellationToken)
    {
        if (!await permissions.MayAsync(tenantId, actorId, [PermissionKeys.FinanceApprove], cancellationToken)) return LedgerResult.Forbidden;
        return request is not null && IsQuantity(request.Quantity) && Clean(request.Reason) is { Length: <= 300 } reason ? await store.ChangeQuantityAsync(tenantId, actorId, orderId, itemId, request.Quantity, reason, cancellationToken) : LedgerResult.InvalidData;
    }

    public async Task<(LedgerResult Result, IReadOnlyList<GoodsReceiptDto>? Rows)> ListReceiptsAsync(TenantId tenantId, UserId actorId, Guid? orderId, Guid? supplierId, Guid? warehouseId, long? before, int? limit, CancellationToken cancellationToken)
    {
        if (limit is < 1 or > 200) return (LedgerResult.InvalidData, null);
        return await ReadAsync<IReadOnlyList<GoodsReceiptDto>>(tenantId, actorId, async reach => await store.ListReceiptsAsync(tenantId, reach, orderId, supplierId, warehouseId, before, limit ?? 50, cancellationToken), cancellationToken);
    }

    public Task<(LedgerResult Result, GoodsReceiptDetailDto? Receipt)> GetReceiptAsync(TenantId tenantId, UserId actorId, Guid receiptId, CancellationToken cancellationToken) =>
        ReadAsync(tenantId, actorId, reach => store.GetReceiptAsync(tenantId, reach, receiptId, cancellationToken), cancellationToken);

    public async Task<LedgerResult> ReceiveAsync(TenantId tenantId, UserId actorId, GoodsReceiptRequest? request, CancellationToken cancellationToken)
    {
        if (tenantId.IsEmpty || actorId.IsEmpty || await ScopeAsync(tenantId, actorId, PermissionKeys.PurchasingReceive, cancellationToken) is not { } scope) return LedgerResult.Forbidden;
        if (request?.Items is not { Count: > 0 and <= MaxLines } items || request.Id == Guid.Empty || request.Date > IraqCalendar.Today(clock) || Clean(request.DeliveryNote)?.Length > 80 || Clean(request.Note)?.Length > 500
            || items.Any(i => (i.Quantity != 0 && !IsQuantity(i.Quantity)) || (i.Damaged != 0 && !IsQuantity(i.Damaged)) || i.Quantity + i.Damaged <= 0 || Clean(i.Batch)?.Length > 40)) return LedgerResult.InvalidData;
        return await store.ReceiveAsync(tenantId, actorId, scope.Scope == DataScope.Tenant ? null : actorId.Value,
            request with { DeliveryNote = Clean(request.DeliveryNote), Note = Clean(request.Note), Items = items.Select(i => i with { Batch = Clean(i.Batch) }).ToList() }, cancellationToken);
    }

    public async Task<LedgerResult> ReverseReceiptAsync(TenantId tenantId, UserId actorId, Guid receiptId, ReverseDocumentRequest? request, CancellationToken cancellationToken)
    {
        if (tenantId.IsEmpty || actorId.IsEmpty || await ScopeAsync(tenantId, actorId, PermissionKeys.PurchasingReceive, cancellationToken) is not { } scope) return LedgerResult.Forbidden;
        if (request is null || request.Id == Guid.Empty || request.Date > IraqCalendar.Today(clock) || Clean(request.Reason) is not { Length: <= 300 } reason) return LedgerResult.InvalidData;
        return await store.ReverseReceiptAsync(tenantId, actorId, scope.Scope == DataScope.Tenant ? null : actorId.Value, receiptId, request with { Reason = reason }, cancellationToken);
    }
}
