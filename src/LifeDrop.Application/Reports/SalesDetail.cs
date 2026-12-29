using LifeDrop.Application.Accounting;
using LifeDrop.Application.Customers;
using LifeDrop.Application.Roles;
using LifeDrop.Domain.Common;

namespace LifeDrop.Application.Reports;

// Sales day by day, by product and by customer, and the invoices (plan step 5.174). Everything is one currency, because two are never added up. The same readers and people as the sales report: orders that are not
// cancelled, on the day they were placed. With a product, only its lines count; then the discount of the whole order is taken off its lines in proportion.
public sealed record SalesDayDto(DateOnly Day, int Orders, decimal Amount);
public sealed record SalesPartDto(Guid Id, string Code, string Name, decimal Quantity, int Orders, decimal Amount);
public sealed record SalesInvoiceDto(Guid OrderId, string Invoice, string OrderNumber, DateOnly Day, string CustomerName, string? Seller, decimal Total);
public sealed record SalesDetailDto(DateOnly From, DateOnly To, string Currency, IReadOnlyList<SalesDayDto> Days, IReadOnlyList<SalesPartDto> Products, IReadOnlyList<SalesPartDto> Customers, IReadOnlyList<SalesInvoiceDto> Invoices);
public sealed record SalesDetailFilter(DateOnly From, DateOnly To, string Currency, Guid? ProductId, string? CustomerType);

// The commission of the sellers of one month (step 5.174). Basis: sales = invoices less what was not delivered and what came back, of the orders he placed; collected = confirmed money he received.
// UserId null = everybody without a rate of his own. Only reported: no entry is made in the books.
public sealed record CommissionRateDto(Guid Id, Guid? UserId, string? Email, string Basis, decimal Percent, DateOnly ValidFrom, string? SetBy, DateTimeOffset SetAt);
public sealed record CommissionRateRequest(Guid? UserId, string? Basis, decimal? Percent, DateOnly? ValidFrom);
public sealed record CommissionRowDto(Guid UserId, string? Email, string Basis, decimal Percent, string Currency, decimal Base, decimal Commission);
public sealed record CommissionReportDto(DateOnly Month, IReadOnlyList<CommissionRowDto> Rows);

public interface ISalesDetailStore
{
    Task<SalesDetailDto> DetailAsync(TenantId tenantId, IReadOnlyCollection<Guid> userIds, SalesDetailFilter filter, CancellationToken cancellationToken);
    Task<IReadOnlyList<CommissionRateDto>> RatesAsync(TenantId tenantId, CancellationToken cancellationToken);
    Task<LedgerResult> SetRateAsync(TenantId tenantId, UserId actorId, Guid? userId, string basis, decimal percent, DateOnly validFrom, CancellationToken cancellationToken);
    Task<IReadOnlyList<CommissionRowDto>> CommissionsAsync(TenantId tenantId, DateOnly month, Guid? onlyUser, CancellationToken cancellationToken);
}

public sealed class SalesDetail(ISalesDetailStore store, IReportStore reports, IPermissionStore permissions)
{
    public async Task<(LedgerResult Result, SalesDetailDto? Report)> DetailAsync(TenantId tenantId, UserId actorId, SalesDetailFilter filter, Guid? regionId, Guid? teamId, CancellationToken cancellationToken)
    {
        var scope = tenantId.IsEmpty || actorId.IsEmpty ? null : await permissions.GetAccessScopeAsync(tenantId, actorId, PermissionKeys.ReportsRead, cancellationToken);
        if (scope is null) return (LedgerResult.Forbidden, null);
        var type = string.IsNullOrWhiteSpace(filter.CustomerType) ? null : filter.CustomerType.Trim();
        if (filter.Currency is not ("IQD" or "USD") || filter.To < filter.From || filter.To.DayNumber - filter.From.DayNumber >= KpiReport.MaxDays || type?.Length > 50) return (LedgerResult.InvalidData, null);
        var users = await reports.ListUsersAsync(tenantId, scope, new KpiFilter(filter.From, filter.To, regionId, teamId, type), cancellationToken);
        return (LedgerResult.Success, await store.DetailAsync(tenantId, users.Select(u => u.UserId).ToList(), filter with { CustomerType = type }, cancellationToken));
    }

    private static readonly string[] Reads = [PermissionKeys.FinanceManage, PermissionKeys.FinanceRead, PermissionKeys.TargetsManage];

    public async Task<(LedgerResult Result, IReadOnlyList<CommissionRateDto>? Rates)> RatesAsync(TenantId tenantId, UserId actorId, CancellationToken cancellationToken) =>
        await permissions.MayAsync(tenantId, actorId, Reads, cancellationToken) ? (LedgerResult.Success, await store.RatesAsync(tenantId, cancellationToken)) : (LedgerResult.Forbidden, null);

    // From the first day of a month on; an older month keeps the rate it had.
    public async Task<LedgerResult> SetRateAsync(TenantId tenantId, UserId actorId, CommissionRateRequest? request, CancellationToken cancellationToken)
    {
        if (!await permissions.MayAsync(tenantId, actorId, [PermissionKeys.FinanceManage], cancellationToken)) return LedgerResult.Forbidden;
        return request is { Basis: "sales" or "collected", Percent: >= 0 and <= 100, ValidFrom: { Day: 1, Year: >= 2020 and <= 2100 } from } && request.UserId != Guid.Empty && decimal.Round(request.Percent.Value, 2) == request.Percent
            ? await store.SetRateAsync(tenantId, actorId, request.UserId, request.Basis, request.Percent.Value, from, cancellationToken) : LedgerResult.InvalidData;
    }

    // Who may not see everybody sees himself.
    public async Task<(LedgerResult Result, CommissionReportDto? Report)> CommissionsAsync(TenantId tenantId, UserId actorId, DateOnly month, CancellationToken cancellationToken)
    {
        if (tenantId.IsEmpty || actorId.IsEmpty) return (LedgerResult.Forbidden, null);
        var all = await permissions.MayAsync(tenantId, actorId, Reads, cancellationToken);
        if (!all && await permissions.GetAccessScopeAsync(tenantId, actorId, PermissionKeys.OrdersCreate, cancellationToken) is null) return (LedgerResult.Forbidden, null);
        if (month.Day != 1 || month.Year is < 2020 or > 2100) return (LedgerResult.InvalidData, null);
        return (LedgerResult.Success, new CommissionReportDto(month, await store.CommissionsAsync(tenantId, month, all ? null : actorId.Value, cancellationToken)));
    }
}
