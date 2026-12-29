using System.Text.Json;
using LifeDrop.Application.Orders;
using LifeDrop.Application.Roles;
using LifeDrop.Domain.Common;

namespace LifeDrop.Application.Accounting;

// Who has to agree to daily work (plan step 5.170, migration 0122): a voucher, a discount, a correction of the stock, goods without a batch, and the start of the accounting. The owner chooses in the system
// settings whether an approval is needed and which roles give it; until then everything is as before. An approved request does its work at once, in one transaction with the decision.

public sealed record WorkRoleDto(Guid Id, string Name);
// Above: percent for a discount, IQD for a voucher; null = always. Approvers: how many people may approve now. MayApprove: the reader himself.
public sealed record WorkRuleDto(string Kind, bool Required, decimal? Above, IReadOnlyList<WorkRoleDto> Roles, int Approvers, bool MayApprove, string? UpdatedBy, DateTimeOffset? UpdatedAt);
public sealed record WorkRulesDto(IReadOnlyList<WorkRuleDto> Rules, IReadOnlyList<WorkRoleDto> Roles, DateOnly? PlannedStart, bool AccountingStarted);
public sealed record WorkRuleRequest(bool Required, decimal? Above, IReadOnlyList<Guid>? RoleIds);
public sealed record PlannedStartRequest(DateOnly? Month);

public sealed record WorkLineDto(string Code, string? Name, string? SystemKey, string Currency, decimal Debit, decimal Credit, string? Note);
// Percent: the discount asked for. From, To: the stock when it was counted and what was counted. Action: count, expired or damaged. Date, Lines: of a voucher.
public sealed record WorkRequestDto(Guid Id, long Seq, string Kind, string Title, decimal? Amount, string? Currency, string? Reason, string Status, string? RequestedBy, DateTimeOffset RequestedAt, string? DecidedBy, DateTimeOffset? DecidedAt, string? Note,
    Guid? OrderId, bool Mine, bool MayDecide, decimal? Percent, decimal? From, decimal? To, string? Action, DateOnly? Date, IReadOnlyList<WorkLineDto> Lines);
// Id is chosen by the client: sending the same request twice makes one. Only the fields of its kind are read.
public sealed record CreateWorkRequest(Guid Id, string? Kind, string? Reason, Guid? OrderId = null, FinalizeOrderRequest? Finalize = null, Guid? DraftId = null, int? Version = null,
    Guid? WarehouseId = null, Guid? ProductId = null, SetStockRequest? Count = null, WriteOffRequest? WriteOff = null);

// The request whose approval does the work, and who gave it.
public sealed record WorkApproval(Guid RequestId, UserId By, string? Note);
// What is kept to do the work later. Was: the stock at the moment of the request.
public sealed record WorkPayload(FinalizeOrderRequest? Finalize = null, int? Version = null, SetStockRequest? Count = null, WriteOffRequest? WriteOff = null, decimal? Was = null);
public sealed record StoredWork(string Status, string Kind, UserId RequestedBy, Guid? OrderId, Guid? DraftId, Guid? WarehouseId, Guid? ProductId, WorkPayload Payload);

public interface IWorkApprovalStore
{
    Task<WorkRulesDto> RulesAsync(TenantId tenantId, UserId actorId, CancellationToken cancellationToken);
    Task<LedgerResult> SetRuleAsync(TenantId tenantId, UserId actorId, string kind, WorkRuleRequest rule, CancellationToken cancellationToken);
    Task<LedgerResult> SetPlannedStartAsync(TenantId tenantId, UserId actorId, DateOnly? month, CancellationToken cancellationToken);
    Task<bool> MayApproveAsync(TenantId tenantId, string kind, UserId userId, CancellationToken cancellationToken);
    // The requests this person may decide, and his own.
    Task<IReadOnlyList<WorkRequestDto>> ListAsync(TenantId tenantId, UserId actorId, string? status, string? kind, Guid? orderId, long? before, int limit, CancellationToken cancellationToken);
    // onlyStaffOf: a warehouse worker asks only for his own warehouses.
    Task<LedgerResult> CreateAsync(TenantId tenantId, UserId actorId, CreateWorkRequest request, Guid? onlyStaffOf, CancellationToken cancellationToken);
    Task<StoredWork?> GetAsync(TenantId tenantId, Guid requestId, CancellationToken cancellationToken);
    Task<LedgerResult> CloseAsync(TenantId tenantId, UserId actorId, Guid requestId, string status, string? note, CancellationToken cancellationToken);
}

public sealed class WorkApprovals(IWorkApprovalStore store, IOrderStore orders, IGeneralLedgerStore ledger, IPermissionStore permissions)
{
    public static readonly string[] Kinds = ["journal_voucher", "order_discount", "stock_correction", "unbatched_handover", "accounting_start"];
    private static readonly string[] Statuses = ["submitted", "approved", "rejected", "cancelled"];
    private static readonly string[] Settings = [PermissionKeys.UserManageRoles, PermissionKeys.SystemAdmin];

    // Everybody of the company may know whether his work needs an approval and who gives it.
    public async Task<(LedgerResult Result, WorkRulesDto? Rules)> RulesAsync(TenantId tenantId, UserId actorId, CancellationToken cancellationToken) =>
        tenantId.IsEmpty || actorId.IsEmpty ? (LedgerResult.Forbidden, null) : (LedgerResult.Success, await store.RulesAsync(tenantId, actorId, cancellationToken));

    // Who may approve is a question of roles, so it belongs to whoever manages the roles; what is about money also to the finance manager.
    public async Task<LedgerResult> SetRuleAsync(TenantId tenantId, UserId actorId, string kind, WorkRuleRequest? rule, CancellationToken cancellationToken)
    {
        if (!await permissions.MayAsync(tenantId, actorId, kind is "journal_voucher" or "order_discount" or "accounting_start" ? [.. Settings, .. FinanceAccess.Manage] : Settings, cancellationToken)) return LedgerResult.Forbidden;
        if (rule is null || !Kinds.Contains(kind) || rule.RoleIds?.Count > 50 || (rule.Above is { } above && (kind switch { "journal_voucher" => !Treasury.IsAmount(above), "order_discount" => above is <= 0 or >= 100 || decimal.Round(above, 2) != above, _ => true })))
            return LedgerResult.InvalidData;
        return await store.SetRuleAsync(tenantId, actorId, kind, rule with { RoleIds = (rule.RoleIds ?? []).Distinct().ToList() }, cancellationToken);
    }

    public async Task<LedgerResult> SetPlannedStartAsync(TenantId tenantId, UserId actorId, PlannedStartRequest? request, CancellationToken cancellationToken)
    {
        if (!await permissions.MayAsync(tenantId, actorId, [.. FinanceAccess.Manage, .. Settings], cancellationToken)) return LedgerResult.Forbidden;
        return request is not null && request.Month is null or { Day: 1, Year: >= 2020 and <= 2100 } ? await store.SetPlannedStartAsync(tenantId, actorId, request!.Month, cancellationToken) : LedgerResult.InvalidData;
    }

    public async Task<(LedgerResult Result, IReadOnlyList<WorkRequestDto>? Rows)> ListAsync(TenantId tenantId, UserId actorId, string? status, string? kind, Guid? orderId, long? before, int? limit, CancellationToken cancellationToken)
    {
        if (tenantId.IsEmpty || actorId.IsEmpty) return (LedgerResult.Forbidden, null);
        if (limit is < 1 or > 200 || (status is not null && !Statuses.Contains(status)) || (kind is not null && !Kinds.Contains(kind))) return (LedgerResult.InvalidData, null);
        return (LedgerResult.Success, await store.ListAsync(tenantId, actorId, status, kind, orderId, before, limit ?? 50, cancellationToken));
    }

    // Asking needs the same permission as doing it.
    public async Task<LedgerResult> CreateAsync(TenantId tenantId, UserId actorId, CreateWorkRequest? request, CancellationToken cancellationToken)
    {
        if (tenantId.IsEmpty || actorId.IsEmpty) return LedgerResult.Forbidden;
        if (request is null || request.Id == Guid.Empty || request.Reason?.Trim().Length > 500) return LedgerResult.InvalidData;
        var clean = new CreateWorkRequest(request.Id, request.Kind, string.IsNullOrWhiteSpace(request.Reason) ? null : request.Reason.Trim());
        Guid? staff = null;
        switch (request.Kind)
        {
            case "journal_voucher":
                if (!await permissions.MayAsync(tenantId, actorId, FinanceAccess.Post, cancellationToken)) return LedgerResult.Forbidden;
                if (request is not { DraftId: { } draft, Version: { } version } || draft == Guid.Empty) return LedgerResult.InvalidData;
                clean = clean with { DraftId = draft, Version = version };
                break;
            case "order_discount":
                if (!await HasAsync(PermissionKeys.OrdersFinalize)) return LedgerResult.Forbidden;
                if (request.OrderId is not { } order || order == Guid.Empty || OrderService.Clean(request.Finalize) is not { DiscountPercent: > 0 } finalize) return LedgerResult.InvalidData;
                clean = clean with { OrderId = order, Finalize = finalize };
                break;
            case "stock_correction":
                var manager = await HasAsync(PermissionKeys.WarehousesManage) || await HasAsync(PermissionKeys.WarehouseCentral);
                if (!manager && !await HasAsync(PermissionKeys.WarehouseWork)) return LedgerResult.Forbidden;
                if (request.WarehouseId is not { } warehouse || request.ProductId is not { } product || warehouse == Guid.Empty || product == Guid.Empty || (request.Count is null) == (request.WriteOff is null)
                    || (request.Count is not null && OrderService.Clean(request.Count) is null) || (request.WriteOff is not null && OrderService.Clean(request.WriteOff) is null)) return LedgerResult.InvalidData;
                clean = clean with { WarehouseId = warehouse, ProductId = product, Count = OrderService.Clean(request.Count), WriteOff = OrderService.Clean(request.WriteOff) };
                staff = manager ? null : actorId.Value;
                break;
            case "unbatched_handover":
                if (!await HasAsync(PermissionKeys.WarehouseWork)) return LedgerResult.Forbidden;
                if (request.OrderId is not { } ready || ready == Guid.Empty) return LedgerResult.InvalidData;
                clean = clean with { OrderId = ready };
                staff = actorId.Value;
                break;
            default: return LedgerResult.InvalidData;
        }
        return await store.CreateAsync(tenantId, actorId, clean, staff, cancellationToken);

        async Task<bool> HasAsync(string key) => await permissions.GetAccessScopeAsync(tenantId, actorId, key, cancellationToken) is not null;
    }

    // Refusing needs a reason. Goods without a batch are only allowed to leave; whoever works in the warehouse hands them over.
    public async Task<LedgerResult> DecideAsync(TenantId tenantId, UserId actorId, Guid requestId, ApprovalDecisionRequest? request, CancellationToken cancellationToken)
    {
        if (tenantId.IsEmpty || actorId.IsEmpty) return LedgerResult.Forbidden;
        if (await store.GetAsync(tenantId, requestId, cancellationToken) is not { } work) return LedgerResult.NotFound;
        if (!await store.MayApproveAsync(tenantId, work.Kind, actorId, cancellationToken)) return LedgerResult.Forbidden;
        var note = string.IsNullOrWhiteSpace(request?.Note) ? null : request.Note.Trim();
        if (request?.Decision is not ("approved" or "rejected") || note?.Length > 500 || (request.Decision == "rejected" && note is null)) return LedgerResult.InvalidData;
        if (work.Status != "submitted") return LedgerResult.WrongState;
        if (request.Decision == "rejected" || work.Kind == "unbatched_handover") return await store.CloseAsync(tenantId, actorId, requestId, request.Decision, note, cancellationToken);
        var approval = new WorkApproval(requestId, actorId, note);
        return work switch
        {
            { DraftId: { } draft } => (await ledger.PostDraftAsync(tenantId, work.RequestedBy, draft, work.Payload.Version!.Value, cancellationToken, approval)).Result,
            { OrderId: { } order, Payload.Finalize: { } f } => Of(await orders.FinalizeAsync(tenantId, work.RequestedBy, order, f.DiscountPercent!.Value, f.Lines!, f.PaymentType, cancellationToken, approval)),
            { WarehouseId: { } w, ProductId: { } p, Payload.Count: { } c } => Of(await orders.SetStockAsync(tenantId, work.RequestedBy, w, p, c.Quantity!.Value, null, cancellationToken, c.BatchNumber, c.ExpiryDate, approval, work.Payload.Was)),
            { WarehouseId: { } w, ProductId: { } p, Payload.WriteOff: { } o } => Of(await orders.WriteOffAsync(tenantId, work.RequestedBy, w, p, o.Quantity!.Value, o.Reason!, o.Note, null, cancellationToken, approval)),
            _ => LedgerResult.WrongState
        };
    }

    public async Task<LedgerResult> CancelAsync(TenantId tenantId, UserId actorId, Guid requestId, CancellationToken cancellationToken) =>
        tenantId.IsEmpty || actorId.IsEmpty ? LedgerResult.Forbidden : await store.CloseAsync(tenantId, actorId, requestId, "cancelled", null, cancellationToken);

    private static LedgerResult Of(OrderResult result) => result switch
    {
        OrderResult.Success => LedgerResult.Success,
        OrderResult.NotFound => LedgerResult.NotFound,
        OrderResult.InvalidData => LedgerResult.InvalidData,
        _ => LedgerResult.WrongState
    };
}
