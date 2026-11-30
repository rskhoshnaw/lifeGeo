using LifeDrop.Application.Roles;
using LifeDrop.Domain.Common;

namespace LifeDrop.Application.Customers;

// Plan step 5.88: customers who have not ordered for a while. DaysSince counts from the last order (cancelled ones do not count), or from the day the customer was added when he never ordered.
public sealed record LapsedCustomerDto(Guid Id, string Code, string Name, string? City, string? OwnerEmail, DateTimeOffset? LastOrderAt, int DaysSince);

// Plan step 5.89: what to offer when an order is taken. LastOrder = the products of his last order (with that quantity), Frequent = products he ordered at least twice in the last 180 days
// (with the quantity of the latest time), most often first. Only products that are active and available now.
public sealed record SuggestedProductDto(Guid ProductId, string Code, string Name, string Unit, decimal Quantity, int Orders);
public sealed record SuggestedOrderDto(DateTimeOffset? LastOrderAt, IReadOnlyList<SuggestedProductDto> LastOrder, IReadOnlyList<SuggestedProductDto> Frequent);

public interface ICustomerInsightsStore
{
    Task<IReadOnlyList<LapsedCustomerDto>> ListLapsedAsync(TenantId tenantId, AccessScope scope, int days, int limit, CancellationToken cancellationToken);
    Task<SuggestedOrderDto> GetSuggestedOrderAsync(TenantId tenantId, Guid customerId, CancellationToken cancellationToken);
}

public enum InsightResult { Success, Forbidden, InvalidData, NotFound }

// Both need customers.read (the customers inside the reader's data scope) and orders.read, because they show what was ordered and when.
public sealed class CustomerInsights(ICustomerStore customers, ICustomerInsightsStore store, IPermissionStore permissions)
{
    public const int DefaultDays = 30;
    public const int MaxDays = 730;
    public const int DefaultLimit = 100;
    public const int MaxLimit = 500;

    public async Task<(InsightResult Result, IReadOnlyList<LapsedCustomerDto> Items)> ListLapsedAsync(TenantId tenantId, UserId actorId, int? days, int? limit, CancellationToken cancellationToken)
    {
        var empty = Array.Empty<LapsedCustomerDto>();
        if (tenantId.IsEmpty || actorId.IsEmpty) return (InsightResult.Forbidden, empty);
        var scope = await permissions.GetAccessScopeAsync(tenantId, actorId, PermissionKeys.CustomersRead, cancellationToken);
        if (scope is null || await permissions.GetAccessScopeAsync(tenantId, actorId, PermissionKeys.OrdersRead, cancellationToken) is null) return (InsightResult.Forbidden, empty);
        var d = days ?? DefaultDays;
        var take = limit ?? DefaultLimit;
        if (d is < 1 or > MaxDays || take is < 1 or > MaxLimit) return (InsightResult.InvalidData, empty);
        return (InsightResult.Success, await store.ListLapsedAsync(tenantId, scope, d, take, cancellationToken));
    }

    public async Task<(InsightResult Result, SuggestedOrderDto? Suggestion)> GetSuggestedOrderAsync(TenantId tenantId, UserId actorId, Guid customerId, CancellationToken cancellationToken)
    {
        if (tenantId.IsEmpty || actorId.IsEmpty) return (InsightResult.Forbidden, null);
        var scope = await permissions.GetAccessScopeAsync(tenantId, actorId, PermissionKeys.CustomersRead, cancellationToken);
        if (scope is null || await permissions.GetAccessScopeAsync(tenantId, actorId, PermissionKeys.OrdersRead, cancellationToken) is null) return (InsightResult.Forbidden, null);
        if (customerId == Guid.Empty) return (InsightResult.InvalidData, null);
        if (await customers.GetByIdAsync(tenantId, new CustomerId(customerId), scope, cancellationToken) is null) return (InsightResult.NotFound, null);
        return (InsightResult.Success, await store.GetSuggestedOrderAsync(tenantId, customerId, cancellationToken));
    }
}
