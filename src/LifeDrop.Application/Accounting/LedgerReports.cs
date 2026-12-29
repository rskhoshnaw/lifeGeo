using LifeDrop.Application.Roles;
using LifeDrop.Application.Visits;
using LifeDrop.Domain.Common;

namespace LifeDrop.Application.Accounting;

// Reading the general ledger (plan step 5.149): the ledger of one account and the trial balance; and closing or reopening a month with a reason. All amounts are in the base currency.
// A balance is debit minus credit: above zero it stands on the debit side.

public sealed record LedgerRowDto(long LineId, Guid EntryId, string Number, string Kind, DateOnly Date, string? Description, string? Note, string AccountCode, string? AccountName, string? AccountSystemKey,
    decimal Debit, decimal Credit, string Currency, decimal Amount, decimal Balance);
// Opening, Debit, Credit and Closing are of the whole time asked for, also when Rows is one page of it.
public sealed record AccountLedgerDto(GlAccountDto Account, decimal Opening, decimal Debit, decimal Credit, decimal Closing, IReadOnlyList<LedgerRowDto> Rows);
public sealed record LedgerFilter(Guid AccountId, DateOnly From, DateOnly To, long? After, int Limit);

public sealed record TrialBalanceRowDto(Guid AccountId, string Code, string? Name, string? SystemKey, string Type, decimal Opening, decimal Debit, decimal Credit, decimal Closing);
public sealed record TrialBalanceTotalsDto(decimal OpeningDebit, decimal OpeningCredit, decimal Debit, decimal Credit, decimal ClosingDebit, decimal ClosingCredit);
public sealed record TrialBalanceDto(DateOnly From, DateOnly To, IReadOnlyList<TrialBalanceRowDto> Rows, TrialBalanceTotalsDto Totals);

public sealed record PeriodReasonRequest(string? Reason);
public sealed record PeriodEventDto(long Id, int Year, int Month, string Action, string Reason, string? Actor, DateTimeOffset At);
public enum PeriodResult { Success, Forbidden, NotFound, InvalidData, NotFinished, OutOfOrder, NoExchangeRate }

public interface ILedgerReportStore
{
    // Null: no such account in this company. The ledger of a group holds the entries of every account below it.
    Task<AccountLedgerDto?> GetLedgerAsync(TenantId tenantId, LedgerFilter filter, CancellationToken cancellationToken);
    Task<IReadOnlyList<TrialBalanceRowDto>> GetTrialBalanceAsync(TenantId tenantId, DateOnly from, DateOnly to, CancellationToken cancellationToken);
    Task<DateOnly?> PeriodEndAsync(TenantId tenantId, Guid periodId, CancellationToken cancellationToken);
    // A month that is in this state already answers Success and gets no second event.
    Task<PeriodResult> SetPeriodAsync(TenantId tenantId, UserId actorId, Guid periodId, bool closed, string reason, CancellationToken cancellationToken);
    Task<IReadOnlyList<PeriodEventDto>> ListPeriodEventsAsync(TenantId tenantId, int year, CancellationToken cancellationToken);
}

public sealed class LedgerReports(ILedgerReportStore store, IPermissionStore permissions, TimeProvider clock)
{
    public const int MaxLimit = 500;

    public async Task<(LedgerResult Result, AccountLedgerDto? Ledger)> GetLedgerAsync(TenantId tenantId, UserId actorId, Guid accountId, DateOnly from, DateOnly to, long? after, int? limit, CancellationToken cancellationToken)
    {
        if (!await permissions.MayAsync(tenantId, actorId, FinanceAccess.Read, cancellationToken)) return (LedgerResult.Forbidden, null);
        if (from > to || limit is < 1 or > MaxLimit || after is < 1) return (LedgerResult.InvalidData, null);
        var ledger = await store.GetLedgerAsync(tenantId, new LedgerFilter(accountId, from, to, after, limit ?? 100), cancellationToken);
        return ledger is null ? (LedgerResult.NotFound, null) : (LedgerResult.Success, ledger);
    }

    public async Task<(LedgerResult Result, TrialBalanceDto? Balance)> GetTrialBalanceAsync(TenantId tenantId, UserId actorId, DateOnly from, DateOnly to, CancellationToken cancellationToken)
    {
        if (!await permissions.MayAsync(tenantId, actorId, FinanceAccess.Read, cancellationToken)) return (LedgerResult.Forbidden, null);
        if (from > to) return (LedgerResult.InvalidData, null);
        var rows = await store.GetTrialBalanceAsync(tenantId, from, to, cancellationToken);
        var totals = new TrialBalanceTotalsDto(rows.Sum(r => Math.Max(r.Opening, 0)), rows.Sum(r => Math.Max(-r.Opening, 0)), rows.Sum(r => r.Debit), rows.Sum(r => r.Credit),
            rows.Sum(r => Math.Max(r.Closing, 0)), rows.Sum(r => Math.Max(-r.Closing, 0)));
        return (LedgerResult.Success, new TrialBalanceDto(from, to, rows, totals));
    }

    // Only a month that is over is closed: the work of today never meets a closed month.
    public async Task<PeriodResult> SetPeriodAsync(TenantId tenantId, UserId actorId, Guid periodId, bool closed, PeriodReasonRequest? request, CancellationToken cancellationToken)
    {
        if (!await permissions.MayAsync(tenantId, actorId, FinanceAccess.Manage, cancellationToken)) return PeriodResult.Forbidden;
        var reason = request?.Reason?.Trim();
        if (string.IsNullOrEmpty(reason) || reason.Length > 300) return PeriodResult.InvalidData;
        if (await store.PeriodEndAsync(tenantId, periodId, cancellationToken) is not { } end) return PeriodResult.NotFound;
        if (closed && end >= IraqCalendar.Today(clock)) return PeriodResult.NotFinished;
        return await store.SetPeriodAsync(tenantId, actorId, periodId, closed, reason, cancellationToken);
    }

    public async Task<(PeriodResult Result, IReadOnlyList<PeriodEventDto> Rows)> ListPeriodEventsAsync(TenantId tenantId, UserId actorId, int year, CancellationToken cancellationToken) =>
        !await permissions.MayAsync(tenantId, actorId, FinanceAccess.Read, cancellationToken) ? (PeriodResult.Forbidden, [])
            : year is < AccountingFoundation.FirstYear or > 2200 ? (PeriodResult.InvalidData, [])
            : (PeriodResult.Success, await store.ListPeriodEventsAsync(tenantId, year, cancellationToken));
}
