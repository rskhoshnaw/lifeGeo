using LifeDrop.Application.Accounting;
using LifeDrop.Application.Roles;
using LifeDrop.Domain.Common;

namespace LifeDrop.Application.Customers;

// What stands beside a customer in the list (plan step 5.172). Balance and Bought only for a reader who sees payments, null for the others. Bought: the invoices of the last 90 days less what was not delivered and what came back.
public sealed record CurrencyAmountDto(string Currency, decimal Amount);
public sealed record CustomerFiguresDto(Guid CustomerId, DateTimeOffset? LastVisitAt, IReadOnlyList<CurrencyAmountDto>? Balance, IReadOnlyList<CurrencyAmountDto>? Bought);
public sealed record CustomerFiguresRequest(IReadOnlyList<Guid>? CustomerIds);

// Who has this phone already. Others: how many of them are customers the reader may not see, so he only learns that there are some.
public sealed record PhoneOwnerDto(Guid Id, string Code, string Name);
public sealed record PhoneOwnersDto(IReadOnlyList<PhoneOwnerDto> Customers, int Others);

public interface ICustomerFiguresStore
{
    Task<IReadOnlyList<CustomerFiguresDto>> FiguresAsync(TenantId tenantId, IReadOnlyCollection<Guid> customerIds, AccessScope scope, AccessScope? money, CancellationToken cancellationToken);
    Task<PhoneOwnersDto> PhoneOwnersAsync(TenantId tenantId, string phone, Guid? except, AccessScope scope, CancellationToken cancellationToken);
}

public sealed class CustomerFigures(ICustomerFiguresStore store, IPermissionStore permissions)
{
    public const int MaxCustomers = 200;

    public static async Task<AccessScope?> MoneyScopeAsync(IPermissionStore permissions, TenantId tenantId, UserId actorId, CancellationToken cancellationToken) =>
        await permissions.GetAccessScopeAsync(tenantId, actorId, PermissionKeys.PaymentsRead, cancellationToken) ?? await permissions.GetAccessScopeAsync(tenantId, actorId, PermissionKeys.PaymentsRecord, cancellationToken);

    public async Task<(LedgerResult Result, IReadOnlyList<CustomerFiguresDto>? Rows)> FiguresAsync(TenantId tenantId, UserId actorId, CustomerFiguresRequest? request, CancellationToken cancellationToken)
    {
        if (await ScopeAsync(tenantId, actorId, cancellationToken) is not { } scope) return (LedgerResult.Forbidden, null);
        if (request?.CustomerIds is not { Count: > 0 and <= MaxCustomers } ids) return (LedgerResult.InvalidData, null);
        return (LedgerResult.Success, await store.FiguresAsync(tenantId, ids.Distinct().ToList(), scope, await MoneyScopeAsync(permissions, tenantId, actorId, cancellationToken), cancellationToken));
    }

    public async Task<(LedgerResult Result, PhoneOwnersDto? Owners)> PhoneOwnersAsync(TenantId tenantId, UserId actorId, string? phone, Guid? except, CancellationToken cancellationToken)
    {
        if (await ScopeAsync(tenantId, actorId, cancellationToken) is not { } scope) return (LedgerResult.Forbidden, null);
        if (phone is not { Length: <= 40 }) return (LedgerResult.InvalidData, null);
        return (LedgerResult.Success, phone.Count(char.IsAsciiDigit) < 7 ? new PhoneOwnersDto([], 0) : await store.PhoneOwnersAsync(tenantId, phone, except, scope, cancellationToken));
    }

    private async Task<AccessScope?> ScopeAsync(TenantId tenantId, UserId actorId, CancellationToken cancellationToken) =>
        tenantId.IsEmpty || actorId.IsEmpty ? null : await permissions.GetAccessScopeAsync(tenantId, actorId, PermissionKeys.CustomersRead, cancellationToken);
}
