using LifeDrop.Application.Payments;
using LifeDrop.Application.Roles;
using LifeDrop.Domain.Common;

namespace LifeDrop.Application.Accounting;

// Cheques of customers and for suppliers (plan step 5.162, migration 0123). A cheque changes no balance until it is cleared: then a received one is a confirmed payment of the customer, and a given one
// a payment to the supplier with the approval that payment needs.

public sealed record ChequeEventDto(string Action, string? Note, string? Actor, DateTimeOffset At);
// WaitsForApproval: the payment of a given cheque still needs a second person. Next: the states it can go to now.
public sealed record ChequeDto(Guid Id, long Seq, string Number, string Direction, Guid PartyId, string PartyName, string? PartyCode, string Bank, string ChequeNumber, string Currency, decimal Amount, DateOnly DueDate, string Status, bool Overdue,
    string? Note, string? AccountName, string? PaymentNumber, bool WaitsForApproval, string? CreatedBy, DateTimeOffset CreatedAt, IReadOnlyList<string> Next);
public sealed record ChequeDetailDto(ChequeDto Cheque, IReadOnlyList<ChequeEventDto> Events);
public sealed record ChequeSumDto(string Direction, string Currency, int Open, decimal OpenAmount, int Overdue, decimal OverdueAmount, int Bounced, decimal BouncedAmount);
public sealed record NewChequeRequest(Guid Id, string? Direction, Guid PartyId, string? Bank, string? ChequeNumber, string? Currency, decimal? Amount, DateOnly? DueDate, string? Note);
// Id: chosen by the client; a step that is sent twice is done once. AccountId: the bank account or cash box, for "deposited" and "cleared".
public sealed record ChequeStepRequest(Guid Id, string? Status, Guid? AccountId, string? Note);

public interface IChequeStore
{
    Task<IReadOnlyList<ChequeDto>> ListAsync(TenantId tenantId, string? direction, string? status, string? search, long? before, int limit, CancellationToken cancellationToken);
    Task<ChequeDetailDto?> GetAsync(TenantId tenantId, Guid chequeId, CancellationToken cancellationToken);
    Task<IReadOnlyList<ChequeSumDto>> SumsAsync(TenantId tenantId, CancellationToken cancellationToken);
    Task<LedgerResult> AddAsync(TenantId tenantId, UserId actorId, NewChequeRequest cheque, CancellationToken cancellationToken);
    Task<LedgerResult> MoveAsync(TenantId tenantId, UserId actorId, Guid chequeId, ChequeStepRequest step, CancellationToken cancellationToken);
}

public sealed class Cheques(IChequeStore store, IPermissionStore permissions)
{
    public static readonly string[] States = ["in_hand", "deposited", "cleared", "bounced", "returned", "issued", "cancelled"];
    private static readonly string[] Directions = ["received", "given"];

    // "open": everything that is not finished; "overdue": open and past its day.
    public async Task<(LedgerResult Result, IReadOnlyList<ChequeDto>? Rows)> ListAsync(TenantId tenantId, UserId actorId, string? direction, string? status, string? search, long? before, int? limit, CancellationToken cancellationToken)
    {
        if (!await permissions.MayAsync(tenantId, actorId, FinanceAccess.Read, cancellationToken)) return (LedgerResult.Forbidden, null);
        if (limit is < 1 or > 200 || search?.Length > 100 || (direction is not null && !Directions.Contains(direction)) || (status is not (null or "open" or "overdue") && !States.Contains(status))) return (LedgerResult.InvalidData, null);
        return (LedgerResult.Success, await store.ListAsync(tenantId, direction, status, string.IsNullOrWhiteSpace(search) ? null : search.Trim(), before, limit ?? 50, cancellationToken));
    }

    public async Task<(LedgerResult Result, ChequeDetailDto? Cheque)> GetAsync(TenantId tenantId, UserId actorId, Guid chequeId, CancellationToken cancellationToken)
    {
        if (!await permissions.MayAsync(tenantId, actorId, FinanceAccess.Read, cancellationToken)) return (LedgerResult.Forbidden, null);
        return await store.GetAsync(tenantId, chequeId, cancellationToken) is { } cheque ? (LedgerResult.Success, cheque) : (LedgerResult.NotFound, null);
    }

    public async Task<(LedgerResult Result, IReadOnlyList<ChequeSumDto>? Sums)> SumsAsync(TenantId tenantId, UserId actorId, CancellationToken cancellationToken) =>
        await permissions.MayAsync(tenantId, actorId, FinanceAccess.Read, cancellationToken) ? (LedgerResult.Success, await store.SumsAsync(tenantId, cancellationToken)) : (LedgerResult.Forbidden, null);

    public async Task<LedgerResult> AddAsync(TenantId tenantId, UserId actorId, NewChequeRequest? cheque, CancellationToken cancellationToken)
    {
        if (!await permissions.MayAsync(tenantId, actorId, FinanceAccess.Post, cancellationToken)) return LedgerResult.Forbidden;
        var (bank, paper, note) = (Clean(cheque?.Bank), Clean(cheque?.ChequeNumber), Clean(cheque?.Note));
        if (cheque is null || cheque.Id == Guid.Empty || cheque.PartyId == Guid.Empty || !Directions.Contains(cheque.Direction) || bank is not { Length: <= 120 } || paper is not { Length: <= 60 } || note?.Length > 500 || cheque.Currency is not ("IQD" or "USD")
            || cheque.Amount is not { } amount || !Treasury.IsAmount(amount) || cheque.DueDate is not { Year: >= 2000 and <= 2100 }) return LedgerResult.InvalidData;
        return await store.AddAsync(tenantId, actorId, cheque with { Bank = bank, ChequeNumber = paper, Note = note }, cancellationToken);
    }

    // Clearing a cheque of a customer is a confirmed payment, clearing our own is an approved payment: each needs that permission as well.
    public async Task<LedgerResult> MoveAsync(TenantId tenantId, UserId actorId, Guid chequeId, ChequeStepRequest? step, CancellationToken cancellationToken)
    {
        if (!await permissions.MayAsync(tenantId, actorId, FinanceAccess.Post, cancellationToken)) return LedgerResult.Forbidden;
        var note = Clean(step?.Note);
        if (step is null || step.Id == Guid.Empty || !States.Contains(step.Status) || note?.Length > 500 || (step.Status is "bounced" or "returned" or "cancelled" && note is null)
            || (step.Status is "deposited" or "cleared") != (step.AccountId is { } account && account != Guid.Empty)) return LedgerResult.InvalidData;
        if (step.Status == "cleared")
        {
            if (await store.GetAsync(tenantId, chequeId, cancellationToken) is not { } found) return LedgerResult.NotFound;
            if (!await permissions.MayAsync(tenantId, actorId, [found.Cheque.Direction == "received" ? PermissionKeys.PaymentsManage : PermissionKeys.FinanceApprove], cancellationToken)) return LedgerResult.Forbidden;
        }
        return await store.MoveAsync(tenantId, actorId, chequeId, step with { Note = note }, cancellationToken);
    }

    private static string? Clean(string? text) => string.IsNullOrWhiteSpace(text) ? null : text.Trim();
}
