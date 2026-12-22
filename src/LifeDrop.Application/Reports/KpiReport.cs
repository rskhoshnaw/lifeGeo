using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using LifeDrop.Application.Roles;
using LifeDrop.Application.Visits;
using LifeDrop.Domain.Common;

namespace LifeDrop.Application.Reports;

// Reports and KPIs (plan step 2.12, PRD §10). Every KPI has a numerator and a denominator written in docs/KPI.md; a rate is only worked out from them, and a total is
// the sum of the numerators over the sum of the denominators of the users (never an average of rates). Days are Iraq days.
public sealed record KpiFilter(DateOnly From, DateOnly To, Guid? RegionId, Guid? TeamId, string? CustomerType);

public sealed record CurrencyTotal(string Currency, decimal Total);

// The counts of one user (or the total). Rates are in KpiRates.
public sealed record KpiCounts(int VisitsPlanned, int VisitsCompleted, int VisitsFailed, int DelayBase, int DelayedVisits, int NewCustomers, int ApprovedNewCustomers, int Orders,
    int OrdersDelivered, int OrdersDeliveryFailed, IReadOnlyList<CurrencyTotal> OrderTotals, int FollowUpBase, int FollowUpsOverdue,
    // Plan step 5.73 (the end of the list so that older saved results, which lack these, still read): samples given, money received (confirmed / still waiting for the finance manager) and
    // approved returns, per currency. Definitions in docs/KPI.md.
    int Samples = 0, IReadOnlyList<CurrencyTotal>? PaymentsConfirmed = null, IReadOnlyList<CurrencyTotal>? PaymentsWaiting = null, int ReturnsApproved = 0, IReadOnlyList<CurrencyTotal>? ReturnTotals = null,
    // Plan step 5.74: net sales = the orders of the range minus the approved returns of the range, per currency (a currency that has only returns is negative).
    IReadOnlyList<CurrencyTotal>? NetSales = null);

// Null when the denominator is 0 (nothing to measure), never 0 %. Percent with one decimal.
public sealed record KpiRates(double? VisitCompletion, double? VisitFailure, double? Delay, double? OrderDelivery, double? FollowUpOverdue);

public sealed record KpiRow(Guid UserId, string? Email, string? TeamName, KpiCounts Counts, KpiRates Rates);

public sealed record AlertKpi(string Kind, string Category, int Total, int Handled, int Valid, int Suspicious, int Fraud);

public sealed record KpiReportDto(DateOnly From, DateOnly To, KpiRow Total, IReadOnlyList<KpiRow> Users, IReadOnlyList<AlertKpi> Alerts);

public enum ReportResult { Success, Forbidden, InvalidData, NotFound }

// Plan step 5.74: sales per warehouse or per city of the customer (5.78: or per province of that city). Id and Name are null for the orders and returns that belong to none (a customer without a city; a return that put nothing back in a warehouse).
public sealed record SalesRow(Guid? Id, string? Name, int Orders, int OrdersDelivered, IReadOnlyList<CurrencyTotal> OrderTotals, int ReturnsApproved, IReadOnlyList<CurrencyTotal> ReturnTotals, IReadOnlyList<CurrencyTotal> NetSales);
public sealed record SalesReportDto(DateOnly From, DateOnly To, string By, SalesRow Total, IReadOnlyList<SalesRow> Rows);

public sealed record KpiUser(Guid UserId, string? Email, string? TeamName);

// Plan step 5.98: do visits lead to orders? Of the completed visits in the range, the ones whose window of `Days` days after the visit day is over (Matured) and, of those, the ones after which the
// customer ordered (any user, not cancelled) on the day of the visit or within the window (WithOrder). Rate = WithOrder / Matured in percent, null when nothing matured. A recent visit is left
// out until its window is over, so the rate is never pulled down by visits that have had no time yet.
public sealed record VisitImpactCounts(int Completed, int Matured, int WithOrder);
public sealed record VisitImpactRow(Guid UserId, string? Email, string? TeamName, int Completed, int Matured, int WithOrder, double? Rate);
// Plan step 5.114: how many times each customer was visited in the range (by the users the reader may see). LastVisit = date of the last completed one.
public sealed record VisitCountRow(Guid CustomerId, string Code, string Name, string Type, int Completed, int Failed, int Visitors, DateOnly? LastVisit);
public sealed record VisitCountsDto(DateOnly From, DateOnly To, int Customers, int Completed, int Failed, bool Truncated, IReadOnlyList<VisitCountRow> Rows);
// Plan step 5.119: every visit of the range with what was written about it. Outcome empty = the "visited" button or a visit without a report.
public sealed record VisitListFilter(Guid? UserId = null, Guid? CityId = null, Guid? ProvinceId = null, string? Status = null, string? Outcome = null);
public sealed record VisitListRow(Guid VisitId, DateOnly Date, DateTimeOffset? ArrivedAt, Guid UserId, string? Email, string? TeamName, Guid CustomerId, string Code, string Name,
    string Type, string? City, string Status, bool Unplanned, string? Outcome, string? Note);
public sealed record VisitListDto(DateOnly From, DateOnly To, bool Truncated, IReadOnlyList<VisitListRow> Rows);
public sealed record VisitImpactDto(DateOnly From, DateOnly To, int Days, VisitImpactRow Total, IReadOnlyList<VisitImpactRow> Rows);

// Plan step 5.95: the customers each visitor added in a month (Iraq time): all, those already approved, how many cooperate (the customer's "cooperates" mark) and how many do not (not marked),
// how many have a position on the map, and the count per customer type. Month = the first day. UserId empty = the total of all the rows of that month.
public sealed record NewCustomerRow(Guid UserId, string? Email, string? TeamName, DateOnly Month, int Total, int Approved, int Cooperates, int NotCooperates, int WithLocation,
    IReadOnlyDictionary<string, int> ByType);
public sealed record NewCustomersReportDto(DateOnly FromMonth, DateOnly ToMonth, IReadOnlyList<NewCustomerRow> Months, IReadOnlyList<NewCustomerRow> Rows);

public sealed record NewCustomerCell(Guid UserId, DateOnly Month, string Type, int Total, int Approved, int Cooperates, int WithLocation);

public interface IReportStore
{
    // Active users inside the scope that match the region and team filters.
    Task<IReadOnlyList<KpiUser>> ListUsersAsync(TenantId tenantId, AccessScope scope, KpiFilter filter, CancellationToken cancellationToken);
    // Counts per user for the given users; users without any data are missing from the result.
    Task<IReadOnlyDictionary<Guid, KpiCounts>> CountsAsync(TenantId tenantId, IReadOnlyList<Guid> userIds, KpiFilter filter, DateOnly today, DateTimeOffset now, CancellationToken cancellationToken);
    // Orders (not cancelled) and approved returns written by these users in the range, grouped by warehouse (by = "warehouse") or by the city of the customer (by = "city").
    Task<IReadOnlyList<SalesRow>> SalesAsync(TenantId tenantId, IReadOnlyList<Guid> userIds, KpiFilter filter, string by, CancellationToken cancellationToken) => throw new NotSupportedException();
    // Customers added (created_by) by these users from the first of FromMonth to the end of ToMonth, one row per user, month and customer type.
    Task<IReadOnlyList<NewCustomerCell>> NewCustomersAsync(TenantId tenantId, IReadOnlyList<Guid> userIds, DateOnly fromMonth, DateOnly toMonth, CancellationToken cancellationToken) => throw new NotSupportedException();
    Task<IReadOnlyDictionary<Guid, VisitImpactCounts>> VisitImpactAsync(TenantId tenantId, IReadOnlyList<Guid> userIds, KpiFilter filter, int days, DateOnly today, CancellationToken cancellationToken) => throw new NotSupportedException();
    // One row per customer visited by these users in the range (Completed or Failed visits), the most visited first; at most `limit` rows.
    Task<IReadOnlyList<VisitCountRow>> VisitCountsAsync(TenantId tenantId, IReadOnlyList<Guid> userIds, KpiFilter filter, int limit, CancellationToken cancellationToken) => throw new NotSupportedException();
    // Completed and failed visits of these users in the range, newest first; at most `limit` rows.
    Task<IReadOnlyList<VisitListRow>> VisitListAsync(TenantId tenantId, IReadOnlyList<Guid> userIds, KpiFilter filter, VisitListFilter list, int limit, CancellationToken cancellationToken) => throw new NotSupportedException();
    Task<IReadOnlyList<AlertKpi>> AlertsAsync(TenantId tenantId, IReadOnlyList<Guid> userIds, IReadOnlyList<string> categories, KpiFilter filter, CancellationToken cancellationToken);
}

public sealed class KpiReport(IReportStore store, IPermissionStore permissions, TimeProvider clock)
{
    public const int MaxDays = 366;

    public async Task<(ReportResult Result, KpiReportDto? Report)> GetAsync(TenantId tenantId, UserId actorId, KpiFilter filter, CancellationToken cancellationToken)
    {
        var scope = tenantId.IsEmpty || actorId.IsEmpty ? null : await permissions.GetAccessScopeAsync(tenantId, actorId, PermissionKeys.ReportsRead, cancellationToken);
        if (scope is null) return (ReportResult.Forbidden, null);
        var customerType = string.IsNullOrWhiteSpace(filter.CustomerType) ? null : filter.CustomerType.Trim();
        if (filter.To < filter.From || filter.To.DayNumber - filter.From.DayNumber >= MaxDays || filter.RegionId == Guid.Empty || filter.TeamId == Guid.Empty || customerType?.Length > 50)
            return (ReportResult.InvalidData, null);
        filter = filter with { CustomerType = customerType };

        var users = await store.ListUsersAsync(tenantId, scope, filter, cancellationToken);
        var ids = users.Select(u => u.UserId).ToList();
        var counts = ids.Count == 0 ? new Dictionary<Guid, KpiCounts>() : (Dictionary<Guid, KpiCounts>)await ToDictionary(store.CountsAsync(tenantId, ids, filter, IraqCalendar.Today(clock), clock.GetUtcNow(), cancellationToken));
        var rows = users.Where(u => counts.ContainsKey(u.UserId)).Select(u => new KpiRow(u.UserId, u.Email, u.TeamName, counts[u.UserId], Rates(counts[u.UserId])))
            .OrderBy(r => r.Email, StringComparer.Ordinal).ThenBy(r => r.UserId).ToList();
        var total = Sum(rows.Select(r => r.Counts).ToList());

        // Alerts: only the categories the reader may read (security alerts need alerts.security.read).
        var categories = new List<string>();
        if (await permissions.GetAccessScopeAsync(tenantId, actorId, PermissionKeys.AlertsRead, cancellationToken) is not null) categories.Add("operational");
        if (await permissions.GetAccessScopeAsync(tenantId, actorId, PermissionKeys.AlertsSecurityRead, cancellationToken) is not null) categories.Add("security");
        var alerts = ids.Count == 0 || categories.Count == 0 ? Array.Empty<AlertKpi>() : await store.AlertsAsync(tenantId, ids, categories, filter, cancellationToken);
        return (ReportResult.Success, new KpiReportDto(filter.From, filter.To, new KpiRow(Guid.Empty, null, null, total, Rates(total)), rows, alerts));
    }

    // Plan step 5.74: the same readers, users and filters as the KPI report; the rows are the warehouses (or cities) the orders and returns of those users belong to, and a total.
    public async Task<(ReportResult Result, SalesReportDto? Report)> SalesAsync(TenantId tenantId, UserId actorId, KpiFilter filter, string? by, CancellationToken cancellationToken)
    {
        var scope = tenantId.IsEmpty || actorId.IsEmpty ? null : await permissions.GetAccessScopeAsync(tenantId, actorId, PermissionKeys.ReportsRead, cancellationToken);
        if (scope is null) return (ReportResult.Forbidden, null);
        var customerType = string.IsNullOrWhiteSpace(filter.CustomerType) ? null : filter.CustomerType.Trim();
        if (by is not ("warehouse" or "city" or "province") || filter.To < filter.From || filter.To.DayNumber - filter.From.DayNumber >= MaxDays || filter.RegionId == Guid.Empty || filter.TeamId == Guid.Empty || customerType?.Length > 50)
            return (ReportResult.InvalidData, null);
        filter = filter with { CustomerType = customerType };
        var users = await store.ListUsersAsync(tenantId, scope, filter, cancellationToken);
        var rows = users.Count == 0 ? new List<SalesRow>() : (await store.SalesAsync(tenantId, users.Select(u => u.UserId).ToList(), filter, by, cancellationToken)).ToList();
        rows = rows.OrderBy(r => r.Name is null).ThenBy(r => r.Name, StringComparer.Ordinal).ThenBy(r => r.Id).ToList();
        var total = new SalesRow(null, null, rows.Sum(r => r.Orders), rows.Sum(r => r.OrdersDelivered), SumMoney(rows.Select(r => (IReadOnlyList<CurrencyTotal>?)r.OrderTotals)), rows.Sum(r => r.ReturnsApproved),
            SumMoney(rows.Select(r => (IReadOnlyList<CurrencyTotal>?)r.ReturnTotals)), SumMoney(rows.Select(r => (IReadOnlyList<CurrencyTotal>?)r.NetSales)));
        return (ReportResult.Success, new SalesReportDto(filter.From, filter.To, by, total, rows));
    }

    public const int MaxCountRows = 500;

    // Plan step 5.114: the same readers, users and filters as the KPI report.
    public async Task<(ReportResult Result, VisitCountsDto? Report)> VisitCountsAsync(TenantId tenantId, UserId actorId, KpiFilter filter, CancellationToken cancellationToken)
    {
        var scope = tenantId.IsEmpty || actorId.IsEmpty ? null : await permissions.GetAccessScopeAsync(tenantId, actorId, PermissionKeys.ReportsRead, cancellationToken);
        if (scope is null) return (ReportResult.Forbidden, null);
        var customerType = string.IsNullOrWhiteSpace(filter.CustomerType) ? null : filter.CustomerType.Trim();
        if (filter.To < filter.From || filter.To.DayNumber - filter.From.DayNumber >= MaxDays || filter.RegionId == Guid.Empty || filter.TeamId == Guid.Empty || customerType?.Length > 50)
            return (ReportResult.InvalidData, null);
        filter = filter with { CustomerType = customerType };
        var users = await store.ListUsersAsync(tenantId, scope, filter, cancellationToken);
        var all = users.Count == 0 ? new List<VisitCountRow>() : (await store.VisitCountsAsync(tenantId, users.Select(u => u.UserId).ToList(), filter, MaxCountRows + 1, cancellationToken)).ToList();
        var truncated = all.Count > MaxCountRows;
        var rows = all.Take(MaxCountRows).ToList();
        return (ReportResult.Success, new VisitCountsDto(filter.From, filter.To, rows.Count, rows.Sum(r => r.Completed), rows.Sum(r => r.Failed), truncated, rows));
    }

    public const int MaxListRows = 2000;
    private static readonly string[] ListStatuses = ["Completed", "Failed"];

    // Plan step 5.119: the same readers, users and filters as the KPI report; "none" asks for visits without a written report.
    public async Task<(ReportResult Result, VisitListDto? Report)> VisitListAsync(TenantId tenantId, UserId actorId, KpiFilter filter, VisitListFilter list, CancellationToken cancellationToken)
    {
        var scope = tenantId.IsEmpty || actorId.IsEmpty ? null : await permissions.GetAccessScopeAsync(tenantId, actorId, PermissionKeys.ReportsRead, cancellationToken);
        if (scope is null) return (ReportResult.Forbidden, null);
        var customerType = string.IsNullOrWhiteSpace(filter.CustomerType) ? null : filter.CustomerType.Trim();
        if (filter.To < filter.From || filter.To.DayNumber - filter.From.DayNumber >= MaxDays || filter.RegionId == Guid.Empty || filter.TeamId == Guid.Empty || customerType?.Length > 50 ||
            (list.Status is not null && !ListStatuses.Contains(list.Status)) ||
            (list.Outcome is not null && list.Outcome != "none" && !LifeDrop.Domain.Visits.VisitReport.TryParseOutcome(list.Outcome, out _)))
            return (ReportResult.InvalidData, null);
        filter = filter with { CustomerType = customerType };
        // A user outside the reader's scope is simply not in this list, so asking for one gives no rows.
        var users = (await store.ListUsersAsync(tenantId, scope, filter, cancellationToken)).Select(u => u.UserId).Where(id => list.UserId is null || id == list.UserId).Distinct().ToList();
        var all = users.Count == 0 ? new List<VisitListRow>() : (await store.VisitListAsync(tenantId, users, filter, list, MaxListRows + 1, cancellationToken)).ToList();
        return (ReportResult.Success, new VisitListDto(filter.From, filter.To, all.Count > MaxListRows, all.Take(MaxListRows).ToList()));
    }

    public const int MaxImpactDays = 30;

    // Plan step 5.98: the same readers, users and filters as the KPI report.
    public async Task<(ReportResult Result, VisitImpactDto? Report)> VisitImpactAsync(TenantId tenantId, UserId actorId, KpiFilter filter, int? days, CancellationToken cancellationToken)
    {
        var scope = tenantId.IsEmpty || actorId.IsEmpty ? null : await permissions.GetAccessScopeAsync(tenantId, actorId, PermissionKeys.ReportsRead, cancellationToken);
        if (scope is null) return (ReportResult.Forbidden, null);
        var window = days ?? 7;
        var customerType = string.IsNullOrWhiteSpace(filter.CustomerType) ? null : filter.CustomerType.Trim();
        if (window is < 1 or > MaxImpactDays || filter.To < filter.From || filter.To.DayNumber - filter.From.DayNumber >= MaxDays || filter.RegionId == Guid.Empty || filter.TeamId == Guid.Empty || customerType?.Length > 50)
            return (ReportResult.InvalidData, null);
        filter = filter with { CustomerType = customerType };
        var users = await store.ListUsersAsync(tenantId, scope, filter, cancellationToken);
        var counts = users.Count == 0 ? new Dictionary<Guid, VisitImpactCounts>() : (await store.VisitImpactAsync(tenantId, users.Select(u => u.UserId).ToList(), filter, window, IraqCalendar.Today(clock), cancellationToken)).ToDictionary(p => p.Key, p => p.Value);
        static VisitImpactRow Row(Guid id, string? email, string? team, VisitImpactCounts c) => new(id, email, team, c.Completed, c.Matured, c.WithOrder, Percent(c.WithOrder, c.Matured));
        var rows = users.Where(u => counts.ContainsKey(u.UserId)).Select(u => Row(u.UserId, u.Email, u.TeamName, counts[u.UserId])).OrderBy(r => r.Email, StringComparer.Ordinal).ThenBy(r => r.UserId).ToList();
        var total = Row(Guid.Empty, null, null, new VisitImpactCounts(rows.Sum(r => r.Completed), rows.Sum(r => r.Matured), rows.Sum(r => r.WithOrder)));
        return (ReportResult.Success, new VisitImpactDto(filter.From, filter.To, window, total, rows));
    }

    public const int MaxMonths = 24;

    // Plan step 5.95: the same readers and region/team filters as the KPI report; UserId = only that user (he must be one the reader may see, otherwise there are no rows).
    public async Task<(ReportResult Result, NewCustomersReportDto? Report)> NewCustomersAsync(TenantId tenantId, UserId actorId, DateOnly from, DateOnly to, Guid? userId, Guid? regionId, Guid? teamId,
        CancellationToken cancellationToken)
    {
        var scope = tenantId.IsEmpty || actorId.IsEmpty ? null : await permissions.GetAccessScopeAsync(tenantId, actorId, PermissionKeys.ReportsRead, cancellationToken);
        if (scope is null) return (ReportResult.Forbidden, null);
        var first = new DateOnly(from.Year, from.Month, 1);
        var last = new DateOnly(to.Year, to.Month, 1);
        if (last < first || (last.Year - first.Year) * 12 + last.Month - first.Month >= MaxMonths || userId == Guid.Empty || regionId == Guid.Empty || teamId == Guid.Empty) return (ReportResult.InvalidData, null);

        var users = (await store.ListUsersAsync(tenantId, scope, new KpiFilter(first, last, regionId, teamId, null), cancellationToken)).Where(u => userId is null || u.UserId == userId).ToList();
        var cells = users.Count == 0 ? Array.Empty<NewCustomerCell>() : await store.NewCustomersAsync(tenantId, users.Select(u => u.UserId).ToList(), first, last, cancellationToken);
        var byUser = users.GroupBy(u => u.UserId).ToDictionary(g => g.Key, g => g.First());
        NewCustomerRow Build(Guid user, DateOnly month, IEnumerable<NewCustomerCell> group)
        {
            var list = group.ToList();
            var info = byUser.GetValueOrDefault(user);
            var total = list.Sum(c => c.Total);
            var cooperates = list.Sum(c => c.Cooperates);
            return new NewCustomerRow(user, info?.Email, info?.TeamName, month, total, list.Sum(c => c.Approved), cooperates, total - cooperates, list.Sum(c => c.WithLocation),
                list.GroupBy(c => c.Type).OrderBy(g => g.Key, StringComparer.Ordinal).ToDictionary(g => g.Key, g => g.Sum(c => c.Total)));
        }
        var rows = cells.Where(c => byUser.ContainsKey(c.UserId)).GroupBy(c => (c.UserId, c.Month)).Select(g => Build(g.Key.UserId, g.Key.Month, g))
            .OrderBy(r => r.Month).ThenBy(r => r.Email, StringComparer.Ordinal).ThenBy(r => r.UserId).ToList();
        var months = rows.GroupBy(r => r.Month).OrderBy(g => g.Key).Select(g => Build(Guid.Empty, g.Key, cells.Where(c => c.Month == g.Key && byUser.ContainsKey(c.UserId)))).ToList();
        return (ReportResult.Success, new NewCustomersReportDto(first, last, months, rows));
    }

    private static async Task<Dictionary<Guid, KpiCounts>> ToDictionary(Task<IReadOnlyDictionary<Guid, KpiCounts>> task) => (await task).ToDictionary(p => p.Key, p => p.Value);

    public static double? Percent(int numerator, int denominator) => denominator <= 0 ? null : Math.Round(100.0 * numerator / denominator, 1);

    public static KpiRates Rates(KpiCounts c) => new(
        Percent(c.VisitsCompleted, c.VisitsPlanned), Percent(c.VisitsFailed, c.VisitsPlanned), Percent(c.DelayedVisits, c.DelayBase),
        Percent(c.OrdersDelivered, c.OrdersDelivered + c.OrdersDeliveryFailed), Percent(c.FollowUpsOverdue, c.FollowUpBase));

    // Sum of the numerators and of the denominators; money is summed per currency, never across currencies.
    public static KpiCounts Sum(IReadOnlyList<KpiCounts> all) => new(
        all.Sum(c => c.VisitsPlanned), all.Sum(c => c.VisitsCompleted), all.Sum(c => c.VisitsFailed), all.Sum(c => c.DelayBase), all.Sum(c => c.DelayedVisits),
        all.Sum(c => c.NewCustomers), all.Sum(c => c.ApprovedNewCustomers), all.Sum(c => c.Orders), all.Sum(c => c.OrdersDelivered), all.Sum(c => c.OrdersDeliveryFailed),
        all.SelectMany(c => c.OrderTotals).GroupBy(t => t.Currency).OrderBy(g => g.Key, StringComparer.Ordinal).Select(g => new CurrencyTotal(g.Key, g.Sum(t => t.Total))).ToList(),
        all.Sum(c => c.FollowUpBase), all.Sum(c => c.FollowUpsOverdue),
        all.Sum(c => c.Samples), SumMoney(all.Select(c => c.PaymentsConfirmed)), SumMoney(all.Select(c => c.PaymentsWaiting)), all.Sum(c => c.ReturnsApproved), SumMoney(all.Select(c => c.ReturnTotals)),
        SumMoney(all.Select(c => c.NetSales)));

    // Orders minus approved returns, per currency, in currency order; a currency in either list is in the result.
    public static List<CurrencyTotal> Net(IReadOnlyList<CurrencyTotal> orders, IReadOnlyList<CurrencyTotal>? returns) =>
        orders.Select(t => (t.Currency, t.Total)).Concat((returns ?? Array.Empty<CurrencyTotal>()).Select(t => (t.Currency, -t.Total))).GroupBy(t => t.Currency).OrderBy(g => g.Key, StringComparer.Ordinal)
            .Select(g => new CurrencyTotal(g.Key, g.Sum(t => t.Item2))).ToList();

    private static List<CurrencyTotal> SumMoney(IEnumerable<IReadOnlyList<CurrencyTotal>?> lists) =>
        lists.SelectMany(l => l ?? Array.Empty<CurrencyTotal>()).GroupBy(t => t.Currency).OrderBy(g => g.Key, StringComparer.Ordinal).Select(g => new CurrencyTotal(g.Key, g.Sum(t => t.Total))).ToList();
}
