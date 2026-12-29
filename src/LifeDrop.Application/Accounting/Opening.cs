using LifeDrop.Application.Roles;
using LifeDrop.Domain.Common;

namespace LifeDrop.Application.Accounting;

// The day the accounting starts and the comparison of the books with the lists of the program (plan step 5.160, docs/ERP-DESIGN.md, sections 5 and 8).

// Balance: what was counted in this box, or stands on the statement of the bank, in the currency of the account.
public sealed record MoneyBalanceRequest(Guid AccountId, decimal Balance);
public sealed record OpeningRequest(IReadOnlyList<MoneyBalanceRequest>? Money);
public sealed record StopAccountingRequest(string? Reason);
// Amount: above zero = debit, in Currency; Base: the same in the currency of the books.
public sealed record OpeningLineDto(Guid AccountId, string Code, string? Name, string? SystemKey, string Currency, decimal Amount, decimal Base);
// Key: started, no_rate, month_closed, no_account_for_method, before_planned (blocking); old_rate, no_cost, not_first_day, money_not_counted.
public sealed record OpeningProblemDto(string Key, bool Blocking, long Count, string? Detail);
// Capital: what is left when everything that is owed is taken off everything there is.
public sealed record OpeningReportDto(DateOnly Date, decimal? Rate, IReadOnlyList<OpeningLineDto> Lines, decimal Capital, IReadOnlyList<OpeningProblemDto> Problems);
public sealed record AccountingStartDto(long Id, string Action, Guid? EntryId, string? EntryNumber, string? Reason, string? Actor, DateTimeOffset At);

// Program: counted from the lists of the program; Books: what the account holds. SystemKey: the account.
public sealed record IntegrityRowDto(string SystemKey, string Currency, decimal Program, decimal Books, decimal Difference);
// Key: wholesale_orders, payments_without_account, goods_without_cost, count_surplus, stock_not_equal, unbalanced_entries, old_rate.
public sealed record IntegrityNoteDto(string Key, string? Currency, long Count, decimal? Amount);
public sealed record IntegrityDto(bool Started, DateOnly? StartDate, bool Agrees, IReadOnlyList<IntegrityRowDto> Rows, IReadOnlyList<IntegrityNoteDto> Notes, IReadOnlyList<AccountingStartDto> History);

public interface IOpeningStore
{
    Task<OpeningReportDto> PreviewAsync(TenantId tenantId, IReadOnlyList<MoneyBalanceRequest> money, CancellationToken cancellationToken);
    Task<LedgerResult> StartAsync(TenantId tenantId, UserId actorId, IReadOnlyList<MoneyBalanceRequest> money, CancellationToken cancellationToken);
    Task<LedgerResult> StopAsync(TenantId tenantId, UserId actorId, string reason, CancellationToken cancellationToken);
    Task<IntegrityDto> IntegrityAsync(TenantId tenantId, CancellationToken cancellationToken);
}

public sealed class Opening(IOpeningStore store, IPermissionStore permissions, IWorkApprovalStore approvals)
{
    // Who starts the accounting is chosen in the system settings (step 5.170); without a choice whoever manages the finances, as before.
    private async Task<bool> MayStartAsync(TenantId tenantId, UserId actorId, CancellationToken cancellationToken) => !tenantId.IsEmpty && !actorId.IsEmpty && await approvals.MayApproveAsync(tenantId, "accounting_start", actorId, cancellationToken);

    // A difference of up to one dinar comes from rounding (a receipt that was billed in parts).
    public const decimal Tolerance = 1m;

    // Null: not a list that can be used.
    private static IReadOnlyList<MoneyBalanceRequest>? Clean(OpeningRequest? request)
    {
        var money = request?.Money ?? [];
        return money.Count <= 200 && money.Select(m => m.AccountId).Distinct().Count() == money.Count && money.All(m => m.AccountId != Guid.Empty && Math.Abs(m.Balance) < 1_000_000_000_000m && decimal.Round(m.Balance, 3) == m.Balance) ? money : null;
    }

    public async Task<(LedgerResult Result, OpeningReportDto? Report)> PreviewAsync(TenantId tenantId, UserId actorId, OpeningRequest? request, CancellationToken cancellationToken)
    {
        if (!await permissions.MayAsync(tenantId, actorId, FinanceAccess.Manage, cancellationToken) && !await MayStartAsync(tenantId, actorId, cancellationToken)) return (LedgerResult.Forbidden, null);
        return Clean(request) is { } money ? (LedgerResult.Success, await store.PreviewAsync(tenantId, money, cancellationToken)) : (LedgerResult.InvalidData, null);
    }

    public async Task<LedgerResult> StartAsync(TenantId tenantId, UserId actorId, OpeningRequest? request, CancellationToken cancellationToken)
    {
        if (!await MayStartAsync(tenantId, actorId, cancellationToken)) return LedgerResult.Forbidden;
        return Clean(request) is { } money ? await store.StartAsync(tenantId, actorId, money, cancellationToken) : LedgerResult.InvalidData;
    }

    public async Task<LedgerResult> StopAsync(TenantId tenantId, UserId actorId, StopAccountingRequest? request, CancellationToken cancellationToken)
    {
        if (!await permissions.MayAsync(tenantId, actorId, FinanceAccess.Manage, cancellationToken)) return LedgerResult.Forbidden;
        var reason = request?.Reason?.Trim();
        return reason is { Length: > 0 and <= 300 } ? await store.StopAsync(tenantId, actorId, reason, cancellationToken) : LedgerResult.InvalidData;
    }

    public async Task<(LedgerResult Result, IntegrityDto? Report)> IntegrityAsync(TenantId tenantId, UserId actorId, CancellationToken cancellationToken) =>
        await permissions.MayAsync(tenantId, actorId, FinanceAccess.Read, cancellationToken) ? (LedgerResult.Success, await store.IntegrityAsync(tenantId, cancellationToken)) : (LedgerResult.Forbidden, null);
}
