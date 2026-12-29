using LifeDrop.Application.Roles;
using LifeDrop.Domain.Common;

namespace LifeDrop.Application.Accounting;

// The queue of approvals: purchase orders and payments to suppliers (plan step 5.163). The routes of the documents themselves (steps 5.152 and 5.156) follow the same rules.

public sealed record ApprovalDecisionDto(int Level, string Decision, string? By, DateTimeOffset At, string? Note);
// BaseAmount in IQD with the rate of the day, null when there was none. ApprovedByMe: the second level has to be another person.
public sealed record ApprovalDto(Guid Id, long Seq, string Kind, Guid DocumentId, string Number, string SupplierName, decimal Amount, string Currency, decimal? BaseAmount, int Levels, string Status, string? RequestedBy, DateTimeOffset RequestedAt, bool ApprovedByMe,
    IReadOnlyList<ApprovalDecisionDto> Decisions);
public sealed record ApprovalMoneyDto(string Currency, decimal Total);
public sealed record ApprovalSummaryDto(int Waiting, IReadOnlyList<ApprovalMoneyDto> WaitingValue, int ApprovedToday, int RejectedToday);
public sealed record ApprovalDecisionRequest(string? Decision, string? Note);
// AboveIqd: a second person is asked for from more than this amount; null = for every document of this kind.
public sealed record ApprovalRuleDto(string Kind, bool SecondLevel, decimal? AboveIqd, string? UpdatedBy, DateTimeOffset? UpdatedAt);
public sealed record ApprovalRulesDto(int Approvers, IReadOnlyList<ApprovalRuleDto> Rules);
public sealed record ApprovalRuleRequest(bool SecondLevel, decimal? AboveIqd);
public sealed record ApprovalFilter(string? Status, string? Kind, long? Before, int Limit);

public interface IApprovalStore
{
    Task<IReadOnlyList<ApprovalDto>> ListAsync(TenantId tenantId, UserId actorId, ApprovalFilter filter, CancellationToken cancellationToken);
    Task<ApprovalSummaryDto> SummaryAsync(TenantId tenantId, CancellationToken cancellationToken);
    Task<LedgerResult> DecideAsync(TenantId tenantId, UserId actorId, Guid requestId, string decision, string? note, CancellationToken cancellationToken);
    Task<ApprovalRulesDto> RulesAsync(TenantId tenantId, CancellationToken cancellationToken);
    Task<LedgerResult> SetRuleAsync(TenantId tenantId, UserId actorId, string kind, ApprovalRuleRequest rule, CancellationToken cancellationToken);
}

public sealed class Approvals(IApprovalStore store, IPermissionStore permissions)
{
    public static readonly string[] Kinds = ["purchase_order", "supplier_payment"];
    private static readonly string[] Statuses = ["submitted", "approved", "rejected", "cancelled"];
    private Task<bool> ApprovesAsync(TenantId tenantId, UserId actorId, CancellationToken cancellationToken) => permissions.MayAsync(tenantId, actorId, [PermissionKeys.FinanceApprove], cancellationToken);
    private Task<bool> SeesAsync(TenantId tenantId, UserId actorId, CancellationToken cancellationToken) => permissions.MayAsync(tenantId, actorId, [PermissionKeys.FinanceApprove, PermissionKeys.CostsRead], cancellationToken);

    public async Task<(LedgerResult Result, IReadOnlyList<ApprovalDto>? Rows)> ListAsync(TenantId tenantId, UserId actorId, string? status, string? kind, long? before, int? limit, CancellationToken cancellationToken)
    {
        if (!await SeesAsync(tenantId, actorId, cancellationToken)) return (LedgerResult.Forbidden, null);
        if (limit is < 1 or > 200 || (status is not null && !Statuses.Contains(status)) || (kind is not null && !Kinds.Contains(kind))) return (LedgerResult.InvalidData, null);
        return (LedgerResult.Success, await store.ListAsync(tenantId, actorId, new ApprovalFilter(status, kind, before, limit ?? 50), cancellationToken));
    }

    public async Task<(LedgerResult Result, ApprovalSummaryDto? Summary)> SummaryAsync(TenantId tenantId, UserId actorId, CancellationToken cancellationToken) =>
        await SeesAsync(tenantId, actorId, cancellationToken) ? (LedgerResult.Success, await store.SummaryAsync(tenantId, cancellationToken)) : (LedgerResult.Forbidden, null);

    // A refusal needs a reason; it ends the request on any level.
    public async Task<LedgerResult> DecideAsync(TenantId tenantId, UserId actorId, Guid requestId, ApprovalDecisionRequest? request, CancellationToken cancellationToken)
    {
        if (!await ApprovesAsync(tenantId, actorId, cancellationToken)) return LedgerResult.Forbidden;
        var note = string.IsNullOrWhiteSpace(request?.Note) ? null : request.Note.Trim();
        return request?.Decision is "approved" or "rejected" && !(note?.Length > 500) && (request.Decision == "approved" || note is not null)
            ? await store.DecideAsync(tenantId, actorId, requestId, request.Decision, note, cancellationToken) : LedgerResult.InvalidData;
    }

    public async Task<(LedgerResult Result, ApprovalRulesDto? Rules)> RulesAsync(TenantId tenantId, UserId actorId, CancellationToken cancellationToken) =>
        await SeesAsync(tenantId, actorId, cancellationToken) ? (LedgerResult.Success, await store.RulesAsync(tenantId, cancellationToken)) : (LedgerResult.Forbidden, null);

    public async Task<LedgerResult> SetRuleAsync(TenantId tenantId, UserId actorId, string kind, ApprovalRuleRequest? rule, CancellationToken cancellationToken)
    {
        if (!await permissions.MayAsync(tenantId, actorId, [PermissionKeys.FinanceManage], cancellationToken)) return LedgerResult.Forbidden;
        return rule is not null && Kinds.Contains(kind) && (rule.AboveIqd is not { } above || Treasury.IsAmount(above)) ? await store.SetRuleAsync(tenantId, actorId, kind, rule, cancellationToken) : LedgerResult.InvalidData;
    }
}
