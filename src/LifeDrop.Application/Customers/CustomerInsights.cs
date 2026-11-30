using LifeDrop.Application.Roles;
using LifeDrop.Domain.Common;

namespace LifeDrop.Application.Customers;

// Plan step 5.88: customers who have not ordered for a while. DaysSince counts from the last order (cancelled ones do not count), or from the day the customer was added when he never ordered.
public sealed record LapsedCustomerDto(Guid Id, string Code, string Name, string? City, string? OwnerEmail, DateTimeOffset? LastOrderAt, int DaysSince);

// Plan step 5.89: what to offer when an order is taken. LastOrder = the products of his last order (with that quantity), Frequent = products he ordered at least twice in the last 180 days
// (with the quantity of the latest time), most often first. Only products that are active and available now.
public sealed record SuggestedProductDto(Guid ProductId, string Code, string Name, string Unit, decimal Quantity, int Orders);
public sealed record SuggestedOrderDto(DateTimeOffset? LastOrderAt, IReadOnlyList<SuggestedProductDto> LastOrder, IReadOnlyList<SuggestedProductDto> Frequent);

// Plan step 5.91: A / B / C by how often a customer ordered in the last 180 days (the top fifth of those who ordered is A, the next three tenths B, the rest C; "none" = did not order),
// with the manual priority he has now and the one that would fit: A high, B and C normal, none low (only when he was added more than 90 days ago, otherwise normal).
public sealed record CustomerSegmentRow(Guid Id, string Code, string Name, string? City, int Orders, DateTimeOffset? LastOrderAt, string Priority, bool Old);
public sealed record CustomerSegmentDto(Guid Id, string Code, string Name, string? City, string Segment, int Orders, DateTimeOffset? LastOrderAt, string Priority, string SuggestedPriority);

public static class CustomerSegments
{
    public static IReadOnlyList<CustomerSegmentDto> Assign(IReadOnlyList<CustomerSegmentRow> rows)
    {
        var ordered = rows.Where(r => r.Orders > 0).OrderByDescending(r => r.Orders).ThenByDescending(r => r.LastOrderAt).ThenBy(r => r.Code, StringComparer.Ordinal).ToList();
        var a = (int)Math.Ceiling(ordered.Count * 0.2);
        var b = (int)Math.Ceiling(ordered.Count * 0.5);
        var result = new List<CustomerSegmentDto>(rows.Count);
        for (var i = 0; i < ordered.Count; i++)
        {
            var (segment, suggested) = i < a ? ("A", "high") : i < b ? ("B", "normal") : ("C", "normal");
            var r = ordered[i];
            result.Add(new CustomerSegmentDto(r.Id, r.Code, r.Name, r.City, segment, r.Orders, r.LastOrderAt, r.Priority, suggested));
        }
        result.AddRange(rows.Where(r => r.Orders == 0).OrderBy(r => r.Code, StringComparer.Ordinal)
            .Select(r => new CustomerSegmentDto(r.Id, r.Code, r.Name, r.City, "none", 0, r.LastOrderAt, r.Priority, r.Old ? "low" : "normal")));
        return result;
    }
}

public interface ICustomerInsightsStore
{
    Task<IReadOnlyList<CustomerSegmentRow>> ListSegmentRowsAsync(TenantId tenantId, AccessScope scope, CancellationToken cancellationToken);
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

    public async Task<(InsightResult Result, IReadOnlyList<CustomerSegmentDto> Items)> ListSegmentsAsync(TenantId tenantId, UserId actorId, CancellationToken cancellationToken)
    {
        var empty = Array.Empty<CustomerSegmentDto>();
        if (tenantId.IsEmpty || actorId.IsEmpty) return (InsightResult.Forbidden, empty);
        var scope = await permissions.GetAccessScopeAsync(tenantId, actorId, PermissionKeys.CustomersRead, cancellationToken);
        if (scope is null || await permissions.GetAccessScopeAsync(tenantId, actorId, PermissionKeys.OrdersRead, cancellationToken) is null) return (InsightResult.Forbidden, empty);
        return (InsightResult.Success, CustomerSegments.Assign(await store.ListSegmentRowsAsync(tenantId, scope, cancellationToken)));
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
