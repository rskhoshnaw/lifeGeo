using LifeDrop.Application.Roles;
using LifeDrop.Application.Visits;
using LifeDrop.Domain.Common;

namespace LifeDrop.Application.Accounting;

// Expenses and the comparison of a money account with the statement of the bank (plan step 5.161).

public sealed record ExpenseDto(Guid Id, long Seq, string Number, DateOnly Date, Guid AccountId, string AccountCode, string? AccountName, string? AccountSystemKey, string PaidFrom, string Currency, decimal Amount, string? ReceiptNumber, string? Note,
    Guid EntryId, string EntryNumber, string? CreatedBy, Guid? ReversesId, Guid? ReversedById);
// The id is chosen by the client, so sending the same request twice makes one expense. The currency is the one of the money account.
public sealed record ExpenseRequest(Guid Id, DateOnly Date, Guid AccountId, Guid MoneyAccountId, decimal Amount, string? ReceiptNumber, string? Note);
public sealed record ExpenseFilter(DateOnly? From, DateOnly? To, Guid? AccountId, long? Before, int Limit);

// Amount above zero = money that came in.
public sealed record StatementLineDto(Guid EntryId, int LineNo, string EntryNumber, DateOnly Date, string? Description, string? Reference, string? Event, decimal Amount);
// LastBalance: what the last statement ended with. The lines that are ticked have to bring it to the balance of the new one.
public sealed record OpenStatementDto(decimal LastBalance, DateOnly? LastDate, decimal BooksBalance, IReadOnlyList<StatementLineDto> Lines);
public sealed record ReconciliationDto(Guid Id, Guid AccountId, string AccountName, string Currency, DateOnly Date, decimal Balance, int Lines, string? Note, string? CreatedBy, DateTimeOffset CreatedAt, string? CancelledBy, string? CancelReason, bool MayCancel);
public sealed record ReconciledLineRequest(Guid EntryId, int LineNo);
public sealed record ReconciliationRequest(Guid Id, Guid AccountId, DateOnly Date, decimal Balance, string? Note, IReadOnlyList<ReconciledLineRequest>? Lines);
public sealed record CancelReconciliationRequest(string? Reason);

public interface IExpenseStore
{
    Task<IReadOnlyList<ExpenseDto>> ListAsync(TenantId tenantId, ExpenseFilter filter, CancellationToken cancellationToken);
    Task<LedgerResult> PostAsync(TenantId tenantId, UserId actorId, ExpenseRequest expense, CancellationToken cancellationToken);
    Task<LedgerResult> ReverseAsync(TenantId tenantId, UserId actorId, Guid expenseId, ReverseTransferRequest request, CancellationToken cancellationToken);
    Task<OpenStatementDto?> OpenLinesAsync(TenantId tenantId, Guid accountId, DateOnly day, CancellationToken cancellationToken);
    Task<IReadOnlyList<ReconciliationDto>> ListReconciliationsAsync(TenantId tenantId, CancellationToken cancellationToken);
    Task<IReadOnlyList<StatementLineDto>> ReconciledLinesAsync(TenantId tenantId, Guid reconciliationId, CancellationToken cancellationToken);
    Task<LedgerResult> ReconcileAsync(TenantId tenantId, UserId actorId, ReconciliationRequest request, CancellationToken cancellationToken);
    Task<LedgerResult> CancelAsync(TenantId tenantId, UserId actorId, Guid reconciliationId, string reason, CancellationToken cancellationToken);
}

public sealed class Expenses(IExpenseStore store, IPermissionStore permissions, TimeProvider clock)
{
    public const int MaxLines = 2000;
    private static string? Clean(string? text) => string.IsNullOrWhiteSpace(text) ? null : text.Trim();
    private Task<bool> MayAsync(TenantId tenantId, UserId actorId, string[] anyOf, CancellationToken cancellationToken) => permissions.MayAsync(tenantId, actorId, anyOf, cancellationToken);

    public async Task<(LedgerResult Result, IReadOnlyList<ExpenseDto>? Rows)> ListAsync(TenantId tenantId, UserId actorId, DateOnly? from, DateOnly? to, Guid? accountId, long? before, int? limit, CancellationToken cancellationToken)
    {
        if (!await MayAsync(tenantId, actorId, FinanceAccess.Read, cancellationToken)) return (LedgerResult.Forbidden, null);
        if (limit is < 1 or > 200 || from > to) return (LedgerResult.InvalidData, null);
        return (LedgerResult.Success, await store.ListAsync(tenantId, new ExpenseFilter(from, to, accountId, before, limit ?? 50), cancellationToken));
    }

    public async Task<LedgerResult> PostAsync(TenantId tenantId, UserId actorId, ExpenseRequest? request, CancellationToken cancellationToken)
    {
        if (!await MayAsync(tenantId, actorId, FinanceAccess.Post, cancellationToken)) return LedgerResult.Forbidden;
        if (request is null || request.Id == Guid.Empty || request.Date > IraqCalendar.Today(clock) || !Treasury.IsAmount(request.Amount) || Clean(request.ReceiptNumber)?.Length > 80 || Clean(request.Note)?.Length > 300) return LedgerResult.InvalidData;
        return await store.PostAsync(tenantId, actorId, request with { ReceiptNumber = Clean(request.ReceiptNumber), Note = Clean(request.Note) }, cancellationToken);
    }

    public async Task<LedgerResult> ReverseAsync(TenantId tenantId, UserId actorId, Guid expenseId, ReverseTransferRequest? request, CancellationToken cancellationToken)
    {
        if (!await MayAsync(tenantId, actorId, FinanceAccess.Post, cancellationToken)) return LedgerResult.Forbidden;
        if (request is null || request.Id == Guid.Empty || request.Date > IraqCalendar.Today(clock) || Clean(request.Reason) is not { Length: <= 300 } reason) return LedgerResult.InvalidData;
        return await store.ReverseAsync(tenantId, actorId, expenseId, request with { Reason = reason }, cancellationToken);
    }

    public async Task<(LedgerResult Result, OpenStatementDto? Statement)> OpenLinesAsync(TenantId tenantId, UserId actorId, Guid accountId, DateOnly day, CancellationToken cancellationToken)
    {
        if (!await MayAsync(tenantId, actorId, FinanceAccess.Post, cancellationToken)) return (LedgerResult.Forbidden, null);
        return await store.OpenLinesAsync(tenantId, accountId, day, cancellationToken) is { } found ? (LedgerResult.Success, found) : (LedgerResult.NotFound, null);
    }

    public async Task<(LedgerResult Result, IReadOnlyList<ReconciliationDto>? Rows)> ListReconciliationsAsync(TenantId tenantId, UserId actorId, CancellationToken cancellationToken) =>
        await MayAsync(tenantId, actorId, FinanceAccess.Read, cancellationToken) ? (LedgerResult.Success, await store.ListReconciliationsAsync(tenantId, cancellationToken)) : (LedgerResult.Forbidden, null);

    public async Task<(LedgerResult Result, IReadOnlyList<StatementLineDto>? Rows)> ReconciledLinesAsync(TenantId tenantId, UserId actorId, Guid reconciliationId, CancellationToken cancellationToken) =>
        await MayAsync(tenantId, actorId, FinanceAccess.Read, cancellationToken) ? (LedgerResult.Success, await store.ReconciledLinesAsync(tenantId, reconciliationId, cancellationToken)) : (LedgerResult.Forbidden, null);

    public async Task<LedgerResult> ReconcileAsync(TenantId tenantId, UserId actorId, ReconciliationRequest? request, CancellationToken cancellationToken)
    {
        if (!await MayAsync(tenantId, actorId, FinanceAccess.Post, cancellationToken)) return LedgerResult.Forbidden;
        if (request is null || request.Id == Guid.Empty || request.Date > IraqCalendar.Today(clock) || request.Balance != 0 && !Treasury.IsAmount(Math.Abs(request.Balance)) || Clean(request.Note)?.Length > 300 || request.Lines?.Count > MaxLines) return LedgerResult.InvalidData;
        return await store.ReconcileAsync(tenantId, actorId, request with { Note = Clean(request.Note), Lines = request.Lines ?? [] }, cancellationToken);
    }

    public async Task<LedgerResult> CancelAsync(TenantId tenantId, UserId actorId, Guid reconciliationId, CancelReconciliationRequest? request, CancellationToken cancellationToken)
    {
        if (!await MayAsync(tenantId, actorId, FinanceAccess.Post, cancellationToken)) return LedgerResult.Forbidden;
        return Clean(request?.Reason) is { Length: <= 300 } reason ? await store.CancelAsync(tenantId, actorId, reconciliationId, reason, cancellationToken) : LedgerResult.InvalidData;
    }
}
