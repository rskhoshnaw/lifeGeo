using System.Text.RegularExpressions;
using LifeDrop.Application.Catalog;
using LifeDrop.Application.Roles;
using LifeDrop.Application.Visits;
using LifeDrop.Domain.Common;

namespace LifeDrop.Application.Accounting;

// The general ledger (plan step 5.148, docs/ERP-DESIGN.md): the chart of accounts, voucher drafts, posted entries and their reversal. The rules of a posted entry (balance, open month, never
// changed, one reversal) are kept by the database itself (migration 0103); this service checks who may do what and that the request makes sense.

// Name: null for a system account that still has its built-in name (SystemKey says which). ManualPosting: false for a control account that only the program writes.
public sealed record GlAccountDto(Guid Id, string Code, string? Name, string? SystemKey, string Type, Guid? ParentId, bool IsGroup, string? Currency, bool ManualPosting, bool IsActive);
public sealed record CreateGlAccountRequest(string? Code, string? Name, Guid ParentId, bool IsGroup = false, string? Currency = null);
public sealed record UpdateGlAccountRequest(string? Name, bool IsActive);

// Debit and Credit are in the line's own currency; one of them is 0.
public sealed record JournalDraftLine(Guid AccountId, string Currency, decimal Debit, decimal Credit, string? Note = null);
public sealed record JournalDraftDto(Guid Id, DateOnly Date, string? Description, string? Reference, IReadOnlyList<JournalDraftLine> Lines, int Version, string? CreatedBy, DateTimeOffset UpdatedAt);
// Id is chosen by the client: sending the same new draft twice makes one. Version: the one that was read; null for a new draft.
public sealed record SaveJournalDraftRequest(Guid Id, DateOnly Date, string? Description, string? Reference, IReadOnlyList<JournalDraftLine>? Lines, int? Version = null);

public sealed record JournalEntryDto(Guid Id, long Seq, string Number, string Kind, DateOnly Date, string? Description, string? Reference, decimal Total,
    string? CreatedBy, DateTimeOffset CreatedAt, Guid? ReversesId, string? ReversesNumber, Guid? ReversedById, string? ReversedByNumber,
    // What the program did when it wrote this entry by itself (invoice, payment, order_delivered, goods_received ...); null for a voucher.
    string? Event = null);
// Debit and Credit in the base currency; Amount in Currency, converted with Rate.
public sealed record JournalLineDto(int LineNo, Guid AccountId, string AccountCode, string? AccountName, string? AccountSystemKey, decimal Debit, decimal Credit, string Currency, decimal Amount, decimal Rate, string? Note);
public sealed record JournalDetailDto(JournalEntryDto Entry, IReadOnlyList<JournalLineDto> Lines);
public sealed record ReverseJournalRequest(DateOnly Date, string? Reason);
public sealed record PostedJournalDto(Guid Id, string Number);

// Before: the Seq of the last entry already read; the list is ordered by day, then by the order of posting.
public sealed record JournalFilter(DateOnly? From, DateOnly? To, string? Query, long? Before, int Limit);

public enum LedgerResult { Success, Forbidden, NotFound, InvalidData, DuplicateCode, VersionConflict, NotBalanced, PeriodNotOpen, NoExchangeRate, AccountNotAllowed, AlreadyReversed, InUse, WrongState, MoreThanOrdered, BatchRequired, StockGone, ApprovalRequired }

public interface IGeneralLedgerStore
{
    Task<IReadOnlyList<GlAccountDto>> ListAccountsAsync(TenantId tenantId, CancellationToken cancellationToken);
    Task<(LedgerResult Result, Guid Id)> CreateAccountAsync(TenantId tenantId, UserId actorId, CreateGlAccountRequest account, CancellationToken cancellationToken);
    Task<LedgerResult> UpdateAccountAsync(TenantId tenantId, UserId actorId, Guid accountId, UpdateGlAccountRequest account, CancellationToken cancellationToken);
    Task<decimal?> RateOnAsync(TenantId tenantId, DateOnly date, CancellationToken cancellationToken);
    Task<IReadOnlyList<JournalDraftDto>> ListDraftsAsync(TenantId tenantId, CancellationToken cancellationToken);
    // Success with the version the draft has now. A draft that was posted already answers NotFound.
    Task<(LedgerResult Result, int Version)> SaveDraftAsync(TenantId tenantId, UserId actorId, SaveJournalDraftRequest draft, CancellationToken cancellationToken);
    Task<bool> DeleteDraftAsync(TenantId tenantId, UserId actorId, Guid draftId, CancellationToken cancellationToken);
    // A draft that was posted already gives the entry it became, so a repeated request makes no second one.
    Task<(LedgerResult Result, PostedJournalDto? Entry)> PostDraftAsync(TenantId tenantId, UserId actorId, Guid draftId, int version, CancellationToken cancellationToken, WorkApproval? approval = null);
    Task<IReadOnlyList<JournalEntryDto>> ListEntriesAsync(TenantId tenantId, JournalFilter filter, CancellationToken cancellationToken);
    Task<JournalDetailDto?> GetEntryAsync(TenantId tenantId, Guid entryId, CancellationToken cancellationToken);
    Task<(LedgerResult Result, PostedJournalDto? Entry)> ReverseAsync(TenantId tenantId, UserId actorId, Guid entryId, DateOnly date, string reason, CancellationToken cancellationToken);
}

public sealed partial class GeneralLedger(IGeneralLedgerStore store, IPermissionStore permissions, TimeProvider clock)
{
    public const int MaxLines = 200;
    public const int MaxLimit = 200;
    public const decimal MaxAmount = 100_000_000_000_000m;   // fits numeric(18,3)

    [GeneratedRegex("^[0-9]{3,10}$")]
    private static partial Regex CodePattern();

    public async Task<(LedgerResult Result, IReadOnlyList<GlAccountDto> Rows)> ListAccountsAsync(TenantId tenantId, UserId actorId, CancellationToken cancellationToken) =>
        await permissions.MayAsync(tenantId, actorId, FinanceAccess.Read, cancellationToken) ? (LedgerResult.Success, await store.ListAccountsAsync(tenantId, cancellationToken)) : (LedgerResult.Forbidden, []);

    public async Task<(LedgerResult Result, Guid Id)> CreateAccountAsync(TenantId tenantId, UserId actorId, CreateGlAccountRequest? request, CancellationToken cancellationToken)
    {
        if (!await permissions.MayAsync(tenantId, actorId, FinanceAccess.Manage, cancellationToken)) return (LedgerResult.Forbidden, default);
        var (code, name) = (Clean(request?.Code), Clean(request?.Name));
        if (request is null || code is null || !CodePattern().IsMatch(code) || name is null || name.Length > 120 || request.ParentId == Guid.Empty ||
            request.Currency is not (null or "IQD" or "USD") || (request.IsGroup && request.Currency is not null)) return (LedgerResult.InvalidData, default);
        return await store.CreateAccountAsync(tenantId, actorId, request with { Code = code, Name = name }, cancellationToken);
    }

    // An empty name gives a system account its built-in name back; the store refuses it for the others.
    public async Task<LedgerResult> UpdateAccountAsync(TenantId tenantId, UserId actorId, Guid accountId, UpdateGlAccountRequest? request, CancellationToken cancellationToken)
    {
        if (!await permissions.MayAsync(tenantId, actorId, FinanceAccess.Manage, cancellationToken)) return LedgerResult.Forbidden;
        var name = Clean(request?.Name);
        return request is null || name?.Length > 120 ? LedgerResult.InvalidData : await store.UpdateAccountAsync(tenantId, actorId, accountId, request with { Name = name }, cancellationToken);
    }

    public async Task<(LedgerResult Result, decimal? Rate)> RateOnAsync(TenantId tenantId, UserId actorId, DateOnly date, CancellationToken cancellationToken) =>
        await permissions.MayAsync(tenantId, actorId, FinanceAccess.Read, cancellationToken) ? (LedgerResult.Success, await store.RateOnAsync(tenantId, date, cancellationToken)) : (LedgerResult.Forbidden, null);

    public async Task<(LedgerResult Result, IReadOnlyList<JournalDraftDto> Rows)> ListDraftsAsync(TenantId tenantId, UserId actorId, CancellationToken cancellationToken) =>
        await permissions.MayAsync(tenantId, actorId, FinanceAccess.Read, cancellationToken) ? (LedgerResult.Success, await store.ListDraftsAsync(tenantId, cancellationToken)) : (LedgerResult.Forbidden, []);

    // A draft may be unfinished: not balanced, one line only. What is in it must still be amounts that can exist.
    public async Task<(LedgerResult Result, int Version)> SaveDraftAsync(TenantId tenantId, UserId actorId, SaveJournalDraftRequest? request, CancellationToken cancellationToken)
    {
        if (!await permissions.MayAsync(tenantId, actorId, FinanceAccess.Post, cancellationToken)) return (LedgerResult.Forbidden, 0);
        if (request?.Lines is null || request.Id == Guid.Empty || !DateIsGood(request.Date) || Clean(request.Description)?.Length > 300 || Clean(request.Reference)?.Length > 80 ||
            request.Lines.Count is 0 or > MaxLines || !request.Lines.All(LineIsGood)) return (LedgerResult.InvalidData, 0);
        return await store.SaveDraftAsync(tenantId, actorId, request with
        {
            Description = Clean(request.Description), Reference = Clean(request.Reference), Lines = request.Lines.Select(l => l with { Note = Clean(l.Note) }).ToList()
        }, cancellationToken);
    }

    public async Task<LedgerResult> DeleteDraftAsync(TenantId tenantId, UserId actorId, Guid draftId, CancellationToken cancellationToken) =>
        !await permissions.MayAsync(tenantId, actorId, FinanceAccess.Post, cancellationToken) ? LedgerResult.Forbidden
            : await store.DeleteDraftAsync(tenantId, actorId, draftId, cancellationToken) ? LedgerResult.Success : LedgerResult.NotFound;

    public async Task<(LedgerResult Result, PostedJournalDto? Entry)> PostDraftAsync(TenantId tenantId, UserId actorId, Guid draftId, int version, CancellationToken cancellationToken) =>
        await permissions.MayAsync(tenantId, actorId, FinanceAccess.Post, cancellationToken) ? await store.PostDraftAsync(tenantId, actorId, draftId, version, cancellationToken) : (LedgerResult.Forbidden, null);

    public async Task<(LedgerResult Result, IReadOnlyList<JournalEntryDto> Rows)> ListEntriesAsync(TenantId tenantId, UserId actorId, DateOnly? from, DateOnly? to, string? query, long? before, int? limit, CancellationToken cancellationToken)
    {
        if (!await permissions.MayAsync(tenantId, actorId, FinanceAccess.Read, cancellationToken)) return (LedgerResult.Forbidden, []);
        if (limit is < 1 or > MaxLimit || before is < 1 || from > to || query?.Length > 100) return (LedgerResult.InvalidData, []);
        return (LedgerResult.Success, await store.ListEntriesAsync(tenantId, new JournalFilter(from, to, Clean(query), before, limit ?? 50), cancellationToken));
    }

    public async Task<(LedgerResult Result, JournalDetailDto? Entry)> GetEntryAsync(TenantId tenantId, UserId actorId, Guid entryId, CancellationToken cancellationToken)
    {
        if (!await permissions.MayAsync(tenantId, actorId, FinanceAccess.Read, cancellationToken)) return (LedgerResult.Forbidden, null);
        var entry = await store.GetEntryAsync(tenantId, entryId, cancellationToken);
        return entry is null ? (LedgerResult.NotFound, null) : (LedgerResult.Success, entry);
    }

    public async Task<(LedgerResult Result, PostedJournalDto? Entry)> ReverseAsync(TenantId tenantId, UserId actorId, Guid entryId, ReverseJournalRequest? request, CancellationToken cancellationToken)
    {
        if (!await permissions.MayAsync(tenantId, actorId, FinanceAccess.Post, cancellationToken)) return (LedgerResult.Forbidden, null);
        var reason = Clean(request?.Reason);
        if (request is null || reason is null || reason.Length > 300 || !DateIsGood(request.Date)) return (LedgerResult.InvalidData, null);
        return await store.ReverseAsync(tenantId, actorId, entryId, request.Date, reason, cancellationToken);
    }

    private bool DateIsGood(DateOnly date) => date.Year >= AccountingFoundation.FirstYear && date <= IraqCalendar.Today(clock);

    private static bool LineIsGood(JournalDraftLine? line) => line is { Currency: "IQD" or "USD", Debit: >= 0 and < MaxAmount, Credit: >= 0 and < MaxAmount } && line.AccountId != Guid.Empty &&
        (line.Debit > 0) != (line.Credit > 0) && MoneyRules.IsValidAmount(line.Debit + line.Credit, line.Currency) && !(line.Note?.Trim().Length > 300);

    private static string? Clean(string? text) => string.IsNullOrWhiteSpace(text) ? null : text.Trim();
}
