using LifeDrop.Application.Roles;
using LifeDrop.Domain.Common;

namespace LifeDrop.Application.Accounting;

// How old the debts of the customers are, and what was earned on the goods (plan step 5.166).

// What a customer owes in one currency, by the age of the invoices. Overdue: later than the days agreed with the customer.
public sealed record AgeingRowDto(Guid CustomerId, string Code, string Name, string? City, string Currency, decimal UpTo30, decimal UpTo60, decimal Over60, decimal Total, decimal Overdue, DateOnly Oldest);
// Of all customers, also when Rows holds only the biggest debts. The counts are open invoices.
public sealed record AgeingTotalDto(string Currency, long Customers, decimal UpTo30, decimal UpTo60, decimal Over60, decimal Total, decimal Overdue, long Count30, long Count60, long CountOver);
public sealed record AgeingDto(DateOnly Day, IReadOnlyList<AgeingRowDto> Rows, IReadOnlyList<AgeingTotalDto> Totals);

// Missing: products (or days) without a known purchase price or rate; their profit is shown too high. Key null: nothing is written there (a product without a maker, a customer without a city).
public sealed record ProfitabilityRowDto(string? Key, string? Code, string? Name, long Orders, decimal Quantity, decimal Sales, decimal Cost, decimal Profit, bool Missing);
public sealed record ProfitabilityDto(DateOnly From, DateOnly To, string By, IReadOnlyList<ProfitabilityRowDto> Rows, ProfitabilityRowDto Total);

public interface IBusinessReportStore
{
    Task<AgeingDto> AgeingAsync(TenantId tenantId, AccessScope scope, DateOnly day, int limit, CancellationToken cancellationToken);
    Task<ProfitabilityDto> ProfitabilityAsync(TenantId tenantId, DateOnly from, DateOnly to, string by, int limit, CancellationToken cancellationToken);
}

public sealed class BusinessReports(IBusinessReportStore store, IPermissionStore permissions, TimeProvider clock)
{
    public const int MaxRows = 500;
    public static readonly string[] Groups = ["product", "customer", "seller", "city", "province", "warehouse", "manufacturer", "specialty", "month"];

    // The customers one may see the payments of, like the balance of one customer.
    public async Task<(LedgerResult Result, AgeingDto? Report)> AgeingAsync(TenantId tenantId, UserId actorId, CancellationToken cancellationToken)
    {
        if (tenantId.IsEmpty || actorId.IsEmpty || await permissions.GetAccessScopeAsync(tenantId, actorId, PermissionKeys.PaymentsRead, cancellationToken) is not { } scope) return (LedgerResult.Forbidden, null);
        return (LedgerResult.Success, await store.AgeingAsync(tenantId, scope, Visits.IraqCalendar.Today(clock), MaxRows, cancellationToken));
    }

    // Purchase prices and profit: only the finance manager and the company manager (decision 15).
    public async Task<(LedgerResult Result, ProfitabilityDto? Report)> ProfitabilityAsync(TenantId tenantId, UserId actorId, DateOnly from, DateOnly to, string? by, CancellationToken cancellationToken)
    {
        if (!await permissions.MayAsync(tenantId, actorId, [PermissionKeys.CostsRead], cancellationToken)) return (LedgerResult.Forbidden, null);
        by ??= "product";
        if (from > to || to.DayNumber - from.DayNumber > 1100 || !Groups.Contains(by)) return (LedgerResult.InvalidData, null);
        return (LedgerResult.Success, await store.ProfitabilityAsync(tenantId, from, to, by, MaxRows, cancellationToken));
    }
}
