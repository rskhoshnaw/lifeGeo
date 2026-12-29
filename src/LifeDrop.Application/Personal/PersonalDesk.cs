using System.Text.Json;
using LifeDrop.Application.Accounting;
using LifeDrop.Application.Customers;
using LifeDrop.Application.Roles;
using LifeDrop.Domain.Common;

namespace LifeDrop.Application.Personal;

// What somebody keeps for himself: orders he has not sent yet (plan step 5.173), the filters of a list under a name and the notifications he does not want on his phone (step 5.175).
// Everything here belongs to the caller; nobody else reads or changes it, whatever his role.
public sealed record DraftLineDto(Guid ProductId, decimal Quantity);
public sealed record OrderDraftBody(Guid? WarehouseId, string? Note, IReadOnlyList<DraftLineDto> Lines);
public sealed record OrderDraftDto(Guid Id, Guid? CustomerId, string? CustomerCode, string? CustomerName, OrderDraftBody Body, DateTimeOffset UpdatedAt);
public sealed record SaveOrderDraftRequest(Guid? CustomerId, OrderDraftBody? Body);

public sealed record SavedViewDto(Guid Id, string Page, string Name, JsonElement Filters);
public sealed record SaveViewRequest(string? Page, string? Name, JsonElement? Filters);

// Muted: the kinds that are not sent to the phone or Telegram. They still stand in the list of notifications.
public sealed record NotificationChoicesDto(IReadOnlyList<string> Kinds, IReadOnlyList<string> Muted);
public sealed record NotificationChoicesRequest(IReadOnlyList<string>? Muted);

public interface IPersonalStore
{
    Task<IReadOnlyList<OrderDraftDto>> DraftsAsync(TenantId tenantId, UserId userId, CancellationToken cancellationToken);
    // NotFound: no such customer, or a draft of somebody else. InUse: he has too many.
    Task<LedgerResult> SaveDraftAsync(TenantId tenantId, UserId userId, Guid id, Guid? customerId, OrderDraftBody body, int most, CancellationToken cancellationToken);
    Task<LedgerResult> DeleteDraftAsync(TenantId tenantId, UserId userId, Guid id, CancellationToken cancellationToken);
    Task<IReadOnlyList<SavedViewDto>> ViewsAsync(TenantId tenantId, UserId userId, string? page, CancellationToken cancellationToken);
    Task<LedgerResult> SaveViewAsync(TenantId tenantId, UserId userId, Guid id, string page, string name, string filters, int most, CancellationToken cancellationToken);
    Task<LedgerResult> DeleteViewAsync(TenantId tenantId, UserId userId, Guid id, CancellationToken cancellationToken);
    Task<IReadOnlyList<string>> MutedAsync(TenantId tenantId, UserId userId, CancellationToken cancellationToken);
    Task SetMutedAsync(TenantId tenantId, UserId userId, IReadOnlyCollection<string> kinds, CancellationToken cancellationToken);
}

public sealed class PersonalDesk(IPersonalStore store, IPermissionStore permissions, ICustomerStore customers)
{
    public const int MaxDrafts = 50;
    public const int MaxViews = 100;
    // tracking.stopped is not here: a phone that stopped sending its position must always tell its owner. The same for a message of a manager.
    public static readonly string[] Kinds =
    [
        "approval.new", "approval.decided", "customer.profile_changed", "customer.location_changed", "customer.owner_changed", "return.new", "return.decided", "transfer.sent", "transfer.received", "transfer.cancelled",
        "team.shift_stopped", "feedback.new", "feedback.reply",
    ];

    private async Task<AccessScope?> SellsAsync(TenantId tenantId, UserId actorId, CancellationToken cancellationToken) =>
        tenantId.IsEmpty || actorId.IsEmpty ? null : await permissions.GetAccessScopeAsync(tenantId, actorId, PermissionKeys.OrdersCreate, cancellationToken);

    public async Task<(LedgerResult Result, IReadOnlyList<OrderDraftDto>? Rows)> DraftsAsync(TenantId tenantId, UserId actorId, CancellationToken cancellationToken) =>
        await SellsAsync(tenantId, actorId, cancellationToken) is null ? (LedgerResult.Forbidden, null) : (LedgerResult.Success, await store.DraftsAsync(tenantId, actorId, cancellationToken));

    // A draft promises nothing: no price, no stock. All of that is asked when the order is sent.
    public async Task<LedgerResult> SaveDraftAsync(TenantId tenantId, UserId actorId, Guid id, SaveOrderDraftRequest? request, CancellationToken cancellationToken)
    {
        if (await SellsAsync(tenantId, actorId, cancellationToken) is not { } scope) return LedgerResult.Forbidden;
        if (id == Guid.Empty || request?.Body is not { Lines: { Count: <= 100 } lines } body || body.Note?.Length > 500 || (request.CustomerId is null && lines.Count == 0)
            || lines.Any(l => l is null || l.ProductId == Guid.Empty || l.Quantity <= 0 || l.Quantity > 100_000m || decimal.Round(l.Quantity, 3) != l.Quantity)) return LedgerResult.InvalidData;
        if (request.CustomerId is { } customer && await customers.GetByIdAsync(tenantId, new CustomerId(customer), scope, cancellationToken) is null) return LedgerResult.NotFound;
        return await store.SaveDraftAsync(tenantId, actorId, id, request.CustomerId, body, MaxDrafts, cancellationToken);
    }

    public async Task<LedgerResult> DeleteDraftAsync(TenantId tenantId, UserId actorId, Guid id, CancellationToken cancellationToken) =>
        tenantId.IsEmpty || actorId.IsEmpty ? LedgerResult.Forbidden : await store.DeleteDraftAsync(tenantId, actorId, id, cancellationToken);

    public async Task<(LedgerResult Result, IReadOnlyList<SavedViewDto>? Rows)> ViewsAsync(TenantId tenantId, UserId actorId, string? page, CancellationToken cancellationToken) =>
        tenantId.IsEmpty || actorId.IsEmpty ? (LedgerResult.Forbidden, null) : (LedgerResult.Success, await store.ViewsAsync(tenantId, actorId, page, cancellationToken));

    public async Task<LedgerResult> SaveViewAsync(TenantId tenantId, UserId actorId, Guid id, SaveViewRequest? request, CancellationToken cancellationToken)
    {
        if (tenantId.IsEmpty || actorId.IsEmpty) return LedgerResult.Forbidden;
        var name = request?.Name?.Trim();
        if (id == Guid.Empty || name is not { Length: > 0 and <= 60 } || request!.Page is not { Length: >= 2 and <= 40 } page || !page.All(char.IsAsciiLetter)
            || request.Filters is not { ValueKind: JsonValueKind.Object } filters || filters.GetRawText() is not { Length: <= 4000 } text) return LedgerResult.InvalidData;
        return await store.SaveViewAsync(tenantId, actorId, id, page, name, text, MaxViews, cancellationToken);
    }

    public async Task<LedgerResult> DeleteViewAsync(TenantId tenantId, UserId actorId, Guid id, CancellationToken cancellationToken) =>
        tenantId.IsEmpty || actorId.IsEmpty ? LedgerResult.Forbidden : await store.DeleteViewAsync(tenantId, actorId, id, cancellationToken);

    public async Task<(LedgerResult Result, NotificationChoicesDto? Choices)> ChoicesAsync(TenantId tenantId, UserId actorId, CancellationToken cancellationToken) =>
        tenantId.IsEmpty || actorId.IsEmpty ? (LedgerResult.Forbidden, null) : (LedgerResult.Success, new NotificationChoicesDto(Kinds, await store.MutedAsync(tenantId, actorId, cancellationToken)));

    public async Task<LedgerResult> SetChoicesAsync(TenantId tenantId, UserId actorId, NotificationChoicesRequest? request, CancellationToken cancellationToken)
    {
        if (tenantId.IsEmpty || actorId.IsEmpty) return LedgerResult.Forbidden;
        if (request?.Muted is not { } muted || muted.Any(k => !Kinds.Contains(k))) return LedgerResult.InvalidData;
        await store.SetMutedAsync(tenantId, actorId, muted.Distinct().ToList(), cancellationToken);
        return LedgerResult.Success;
    }
}
