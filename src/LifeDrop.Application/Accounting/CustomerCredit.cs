using LifeDrop.Application.Customers;
using LifeDrop.Application.Roles;
using LifeDrop.Domain.Common;

namespace LifeDrop.Application.Accounting;

// How much a customer may owe and in how many days he pays (plan step 5.164). It only warns; an order is never refused because of it.

// Balance: what he owes now. OpenOrders: orders without an invoice yet. Overdue: open invoices older than the agreed days (only when days were agreed). Limit null = no limit.
public sealed record CreditStateDto(string Currency, decimal Balance, decimal OpenOrders, decimal Overdue, DateOnly? OldestDue, decimal? Limit)
{
    public bool OverLimit => Limit is { } limit && Balance + OpenOrders > limit;
}
public sealed record CustomerCreditDto(decimal? LimitIqd, decimal? LimitUsd, int? PaymentDays, string? UpdatedBy, DateTimeOffset? UpdatedAt, IReadOnlyList<CreditStateDto> Currencies);
public sealed record CreditTermsRequest(decimal? LimitIqd, decimal? LimitUsd, int? PaymentDays);

public interface ICustomerCreditStore
{
    Task<CustomerCreditDto> GetAsync(TenantId tenantId, Guid customerId, CancellationToken cancellationToken);
    Task<LedgerResult> SetAsync(TenantId tenantId, UserId actorId, Guid customerId, CreditTermsRequest terms, CancellationToken cancellationToken);
}

public sealed class CustomerCredit(ICustomerCreditStore store, IPermissionStore permissions, ICustomerStore customers)
{
    // Read like the balance: the customers of one's own area.
    public async Task<(LedgerResult Result, CustomerCreditDto? Credit)> GetAsync(TenantId tenantId, UserId actorId, Guid customerId, CancellationToken cancellationToken)
    {
        if (tenantId.IsEmpty || actorId.IsEmpty) return (LedgerResult.Forbidden, null);
        var scope = await permissions.GetAccessScopeAsync(tenantId, actorId, PermissionKeys.PaymentsRead, cancellationToken) ?? await permissions.GetAccessScopeAsync(tenantId, actorId, PermissionKeys.PaymentsRecord, cancellationToken);
        if (scope is null) return (LedgerResult.Forbidden, null);
        if (customerId == Guid.Empty || await customers.GetByIdAsync(tenantId, new CustomerId(customerId), scope, cancellationToken) is null) return (LedgerResult.NotFound, null);
        return (LedgerResult.Success, await store.GetAsync(tenantId, customerId, cancellationToken));
    }

    public async Task<LedgerResult> SetAsync(TenantId tenantId, UserId actorId, Guid customerId, CreditTermsRequest? terms, CancellationToken cancellationToken)
    {
        if (!await permissions.MayAsync(tenantId, actorId, [PermissionKeys.FinanceManage], cancellationToken)) return LedgerResult.Forbidden;
        static bool IsLimit(decimal? limit) => limit is null or 0 || Treasury.IsAmount(limit.Value);
        return terms is not null && IsLimit(terms.LimitIqd) && IsLimit(terms.LimitUsd) && (terms.PaymentDays is null or (>= 0 and <= 365))
            ? await store.SetAsync(tenantId, actorId, customerId, terms, cancellationToken) : LedgerResult.InvalidData;
    }
}
