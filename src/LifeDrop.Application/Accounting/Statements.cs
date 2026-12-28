using LifeDrop.Application.Roles;
using LifeDrop.Domain.Common;

namespace LifeDrop.Application.Accounting;

// The financial statements (plan step 5.165): profit and loss, balance sheet, cash flow, and what closing a month will write. All in the base currency, all summed by the database.

// Section: income, cost, expense, other (exchange difference). Income is above zero, costs are below; so every total is a plain sum.
public sealed record ProfitRowDto(Guid AccountId, string Code, string? Name, string? SystemKey, string Section, decimal Amount, decimal Before);
public sealed record ProfitTotalsDto(decimal NetSales, decimal CostOfSales, decimal GrossProfit, decimal Expenses, decimal Other, decimal NetProfit);
// Before: the time before, of the same length. ProductsWithoutCost: goods that were sold without a known purchase price, so the profit is shown too high.
public sealed record ProfitLossDto(DateOnly From, DateOnly To, DateOnly BeforeFrom, DateOnly BeforeTo, IReadOnlyList<ProfitRowDto> Rows, ProfitTotalsDto Totals, ProfitTotalsDto BeforeTotals, long ProductsWithoutCost);

// Assets are above zero on the debit side, liabilities and equity on the credit side.
public sealed record BalanceRowDto(Guid AccountId, string Code, string? Name, string? SystemKey, string Type, decimal Balance);
// Profit: income minus expenses that are not in the retained earnings yet. Assets = Liabilities + Equity + Profit.
public sealed record BalanceSheetDto(DateOnly Day, IReadOnlyList<BalanceRowDto> Rows, decimal Assets, decimal Liabilities, decimal Equity, decimal Profit);

// Part: customers, suppliers, expenses, other, investing, financing, opening, exchange. Opening + the parts = Closing.
public sealed record CashFlowRowDto(string Part, decimal Amount, decimal Before);
public sealed record CashFlowDto(DateOnly From, DateOnly To, DateOnly BeforeFrom, DateOnly BeforeTo, decimal Opening, decimal Closing, decimal BeforeOpening, decimal BeforeClosing, IReadOnlyList<CashFlowRowDto> Rows);

public sealed record RevaluationRowDto(Guid AccountId, string Code, string? Name, string? SystemKey, string Currency, decimal Balance, decimal Base, decimal? NewBase, decimal? Difference);
// Writes: closing this month writes entries (the accounting is started). YearProfit: what goes to the retained earnings, only for December.
public sealed record ClosingPreviewDto(bool Writes, DateOnly Day, decimal? Rate, IReadOnlyList<RevaluationRowDto> Rows, decimal? YearProfit);

public interface IStatementStore
{
    Task<(IReadOnlyList<ProfitRowDto> Rows, long WithoutCost)> ProfitAsync(TenantId tenantId, DateOnly from, DateOnly to, DateOnly beforeFrom, DateOnly beforeTo, CancellationToken cancellationToken);
    Task<IReadOnlyList<BalanceRowDto>> BalancesAsync(TenantId tenantId, DateOnly day, CancellationToken cancellationToken);
    Task<CashFlowDto> CashFlowAsync(TenantId tenantId, DateOnly from, DateOnly to, DateOnly beforeFrom, DateOnly beforeTo, CancellationToken cancellationToken);
    Task<ClosingPreviewDto?> ClosingAsync(TenantId tenantId, Guid periodId, CancellationToken cancellationToken);
}

public sealed class Statements(IStatementStore store, IPermissionStore permissions)
{
    // From the first of a month: the same days that many months earlier (December against November, a year against the year before). Else the same number of days just before.
    public static (DateOnly From, DateOnly To) Before(DateOnly from, DateOnly to)
    {
        if (from.Day != 1) return (from.AddDays(from.DayNumber - to.DayNumber - 1), from.AddDays(-1));
        var months = (to.Year - from.Year) * 12 + to.Month - from.Month + 1;
        var end = to.AddMonths(-months);
        return (from.AddMonths(-months), to.Day == DateTime.DaysInMonth(to.Year, to.Month) ? new DateOnly(end.Year, end.Month, DateTime.DaysInMonth(end.Year, end.Month)) : end);
    }

    private static ProfitTotalsDto Totals(IReadOnlyList<ProfitRowDto> rows, Func<ProfitRowDto, decimal> value)
    {
        decimal Of(string section) => rows.Where(r => r.Section == section).Sum(value);
        var (sales, cost, expenses, other) = (Of("income"), Of("cost"), Of("expense"), Of("other"));
        return new ProfitTotalsDto(sales, cost, sales + cost, expenses, other, sales + cost + expenses + other);
    }

    private static bool IsTime(DateOnly from, DateOnly to) => from <= to && from.Year >= AccountingFoundation.FirstYear && to.Year <= 2200;

    public async Task<(LedgerResult Result, ProfitLossDto? Statement)> ProfitAsync(TenantId tenantId, UserId actorId, DateOnly from, DateOnly to, CancellationToken cancellationToken)
    {
        if (!await permissions.MayAsync(tenantId, actorId, FinanceAccess.Read, cancellationToken)) return (LedgerResult.Forbidden, null);
        if (!IsTime(from, to)) return (LedgerResult.InvalidData, null);
        var (beforeFrom, beforeTo) = Before(from, to);
        var (rows, withoutCost) = await store.ProfitAsync(tenantId, from, to, beforeFrom, beforeTo, cancellationToken);
        return (LedgerResult.Success, new ProfitLossDto(from, to, beforeFrom, beforeTo, rows, Totals(rows, r => r.Amount), Totals(rows, r => r.Before), withoutCost));
    }

    public async Task<(LedgerResult Result, BalanceSheetDto? Statement)> BalanceSheetAsync(TenantId tenantId, UserId actorId, DateOnly day, CancellationToken cancellationToken)
    {
        if (!await permissions.MayAsync(tenantId, actorId, FinanceAccess.Read, cancellationToken)) return (LedgerResult.Forbidden, null);
        if (!IsTime(day, day)) return (LedgerResult.InvalidData, null);
        var all = await store.BalancesAsync(tenantId, day, cancellationToken);
        decimal Of(string type) => all.Where(r => r.Type == type).Sum(r => r.Balance);
        return (LedgerResult.Success, new BalanceSheetDto(day, [.. all.Where(r => r.Type is "asset" or "liability" or "equity")], Of("asset"), Of("liability"), Of("equity"), Of("income") + Of("expense")));
    }

    public async Task<(LedgerResult Result, CashFlowDto? Statement)> CashFlowAsync(TenantId tenantId, UserId actorId, DateOnly from, DateOnly to, CancellationToken cancellationToken)
    {
        if (!await permissions.MayAsync(tenantId, actorId, FinanceAccess.Read, cancellationToken)) return (LedgerResult.Forbidden, null);
        if (!IsTime(from, to)) return (LedgerResult.InvalidData, null);
        var (beforeFrom, beforeTo) = Before(from, to);
        return (LedgerResult.Success, await store.CashFlowAsync(tenantId, from, to, beforeFrom, beforeTo, cancellationToken));
    }

    public async Task<(LedgerResult Result, ClosingPreviewDto? Preview)> ClosingAsync(TenantId tenantId, UserId actorId, Guid periodId, CancellationToken cancellationToken)
    {
        if (!await permissions.MayAsync(tenantId, actorId, FinanceAccess.Read, cancellationToken)) return (LedgerResult.Forbidden, null);
        return await store.ClosingAsync(tenantId, periodId, cancellationToken) is { } preview ? (LedgerResult.Success, preview) : (LedgerResult.NotFound, null);
    }
}
