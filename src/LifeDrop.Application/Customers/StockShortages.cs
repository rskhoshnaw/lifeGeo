using LifeDrop.Application.Roles;
using LifeDrop.Domain.Common;

namespace LifeDrop.Application.Customers;

// Plan step 5.94: a visitor notes that a product is out of stock at a customer; the people who handle the warehouses see which products are missing most often.
public sealed record ReportShortageRequest(Guid ProductId, string? Note = null, Guid? VisitId = null);
public sealed record ShortageProductDto(Guid ProductId, string Code, string Name, int Reports, int Customers, DateTimeOffset LastReportedAt);
public sealed record ShortageDto(Guid Id, Guid CustomerId, string CustomerCode, string CustomerName, Guid ProductId, string ProductCode, string ProductName, string? Note,
    string? ReportedByEmail, DateTimeOffset CreatedAt);
// Products: the open reports of the last days, per product, most reports first. Open: the same reports one by one, newest first (at most MaxOpen).
public sealed record ShortageSummaryDto(int Days, IReadOnlyList<ShortageProductDto> Products, IReadOnlyList<ShortageDto> Open);

public enum ShortageResult { Success, Forbidden, InvalidData, NotFound }

public interface IStockShortageStore
{
    // True: new report (or the open one of this customer and product was repeated). False: the product does not exist or is not active.
    Task<bool> ReportAsync(TenantId tenantId, UserId actorId, Guid customerId, ReportShortageRequest request, string? note, CancellationToken cancellationToken);
    Task<ShortageSummaryDto> SummaryAsync(TenantId tenantId, int days, int maxOpen, CancellationToken cancellationToken);
    Task<bool> ResolveAsync(TenantId tenantId, UserId actorId, Guid shortageId, CancellationToken cancellationToken);
}

// Reporting: orders.create (the field people who take orders) and the customer inside the reporter's data scope. Reading and marking as solved: warehouses.manage.
public sealed class StockShortages(ICustomerStore customers, IStockShortageStore store, IPermissionStore permissions)
{
    public const int DefaultDays = 30;
    public const int MaxDays = 365;
    public const int MaxOpen = 200;
    public const int MaxNoteLength = 300;

    public async Task<ShortageResult> ReportAsync(TenantId tenantId, UserId actorId, Guid customerId, ReportShortageRequest? request, CancellationToken cancellationToken)
    {
        if (tenantId.IsEmpty || actorId.IsEmpty) return ShortageResult.Forbidden;
        if (await permissions.GetAccessScopeAsync(tenantId, actorId, PermissionKeys.OrdersCreate, cancellationToken) is null) return ShortageResult.Forbidden;
        var scope = await permissions.GetAccessScopeAsync(tenantId, actorId, PermissionKeys.CustomersRead, cancellationToken);
        if (scope is null) return ShortageResult.Forbidden;
        var note = string.IsNullOrWhiteSpace(request?.Note) ? null : request.Note.Trim();
        if (customerId == Guid.Empty || request is null || request.ProductId == Guid.Empty || request.VisitId == Guid.Empty || note?.Length > MaxNoteLength) return ShortageResult.InvalidData;
        if (await customers.GetByIdAsync(tenantId, new CustomerId(customerId), scope, cancellationToken) is null) return ShortageResult.NotFound;
        return await store.ReportAsync(tenantId, actorId, customerId, request, note, cancellationToken) ? ShortageResult.Success : ShortageResult.NotFound;
    }

    public async Task<(ShortageResult Result, ShortageSummaryDto? Summary)> SummaryAsync(TenantId tenantId, UserId actorId, int? days, CancellationToken cancellationToken)
    {
        if (tenantId.IsEmpty || actorId.IsEmpty || await permissions.GetAccessScopeAsync(tenantId, actorId, PermissionKeys.WarehousesManage, cancellationToken) is null) return (ShortageResult.Forbidden, null);
        var d = days ?? DefaultDays;
        if (d is < 1 or > MaxDays) return (ShortageResult.InvalidData, null);
        return (ShortageResult.Success, await store.SummaryAsync(tenantId, d, MaxOpen, cancellationToken));
    }

    public async Task<ShortageResult> ResolveAsync(TenantId tenantId, UserId actorId, Guid shortageId, CancellationToken cancellationToken)
    {
        if (tenantId.IsEmpty || actorId.IsEmpty || await permissions.GetAccessScopeAsync(tenantId, actorId, PermissionKeys.WarehousesManage, cancellationToken) is null) return ShortageResult.Forbidden;
        if (shortageId == Guid.Empty) return ShortageResult.InvalidData;
        return await store.ResolveAsync(tenantId, actorId, shortageId, cancellationToken) ? ShortageResult.Success : ShortageResult.NotFound;
    }
}
