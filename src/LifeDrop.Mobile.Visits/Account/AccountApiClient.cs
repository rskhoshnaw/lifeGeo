using LifeDrop.Mobile.Auth;

namespace LifeDrop.Mobile.Visits;

// Who the signed-in user is (GET /me).
public sealed record MyAccount(string? Email, IReadOnlyList<string> Roles, IReadOnlyList<string> Permissions);

// "My account" (plan step 4.46): the profile and changing one's own password. Online only.
public interface IAccountApiClient
{
    Task<(VisitActionResult Result, MyAccount? Account)> GetAccountAsync(CancellationToken cancellationToken = default);
    // WrongPassword: the current password is not right (nothing changes). On success the user's other sessions end; this one stays.
    Task<VisitActionResult> ChangePasswordAsync(string currentPassword, string newPassword, CancellationToken cancellationToken = default);

    // My messages, what of them comes to the phone, and my commission of a month (plan step 5.144-13).
    Task<(VisitActionResult Result, IReadOnlyList<MyNotification> Items)> GetNotificationsAsync(CancellationToken cancellationToken = default) =>
        Task.FromResult<(VisitActionResult, IReadOnlyList<MyNotification>)>((VisitActionResult.ServerError, Array.Empty<MyNotification>()));
    Task<int?> CountUnreadAsync(CancellationToken cancellationToken = default) => Task.FromResult<int?>(null);
    // id null: all of them.
    Task<VisitActionResult> MarkReadAsync(Guid? id, CancellationToken cancellationToken = default) => Task.FromResult(VisitActionResult.ServerError);
    Task<(VisitActionResult Result, MyNotificationChoices? Choices)> GetChoicesAsync(CancellationToken cancellationToken = default) =>
        Task.FromResult<(VisitActionResult, MyNotificationChoices?)>((VisitActionResult.ServerError, null));
    Task<VisitActionResult> SetChoicesAsync(IReadOnlyList<string> muted, CancellationToken cancellationToken = default) => Task.FromResult(VisitActionResult.ServerError);
    Task<(VisitActionResult Result, IReadOnlyList<MyCommission> Rows)> GetCommissionsAsync(DateOnly month, CancellationToken cancellationToken = default) =>
        Task.FromResult<(VisitActionResult, IReadOnlyList<MyCommission>)>((VisitActionResult.ServerError, Array.Empty<MyCommission>()));

    // Approvals of daily work (plan step 5.144-14): what waits for me and what I asked; asking, deciding, taking back.
    Task<(VisitActionResult Result, IReadOnlyList<MyWorkRequest> Rows)> GetWorkRequestsAsync(CancellationToken cancellationToken = default) =>
        Task.FromResult<(VisitActionResult, IReadOnlyList<MyWorkRequest>)>((VisitActionResult.ServerError, Array.Empty<MyWorkRequest>()));
    Task<VisitActionResult> AskApprovalAsync(NewWorkRequest request, CancellationToken cancellationToken = default) => Task.FromResult(VisitActionResult.ServerError);
    Task<VisitActionResult> DecideAsync(Guid id, bool approve, string? note, CancellationToken cancellationToken = default) => Task.FromResult(VisitActionResult.ServerError);
    Task<VisitActionResult> TakeBackAsync(Guid id, CancellationToken cancellationToken = default) => Task.FromResult(VisitActionResult.ServerError);

    // The token of the public check page of a document (plan step 5.144-14): kind "delivery" (the order) or "payment".
    Task<(VisitActionResult Result, string? Token)> GetCheckTokenAsync(string kind, Guid recordId, CancellationToken cancellationToken = default) =>
        Task.FromResult<(VisitActionResult, string?)>((VisitActionResult.ServerError, null));
}

public static class PasswordRules
{
    public const int MinLength = 12;
    public const int MaxLength = 200;

    // Checked on the phone before anything is sent; the server checks again.
    public static VisitActionResult? Check(string? current, string? next, string? repeat)
    {
        if (string.IsNullOrEmpty(current) || string.IsNullOrEmpty(next)) return VisitActionResult.InvalidData;
        if (next.Length < MinLength || next.Length > MaxLength || next == current) return VisitActionResult.InvalidData;
        return next == repeat ? null : VisitActionResult.InvalidData;
    }
}

public sealed class AccountApiClient : IAccountApiClient
{
    private readonly OrdersHttp _http;

    public AccountApiClient(HttpClient httpClient, IAuthSession session)
    {
        _http = new OrdersHttp(httpClient ?? throw new ArgumentNullException(nameof(httpClient)), session ?? throw new ArgumentNullException(nameof(session)));
    }

    public async Task<(VisitActionResult Result, MyAccount? Account)> GetAccountAsync(CancellationToken cancellationToken = default)
    {
        var (result, me) = await _http.CallAsync<MeDto>(HttpMethod.Get, "/me", null, cancellationToken);
        if (result != VisitActionResult.Success) return (result, null);
        return me is null ? (VisitActionResult.ServerError, null) : (result, new MyAccount(me.Email, me.Roles ?? [], me.Permissions ?? []));
    }

    public async Task<VisitActionResult> ChangePasswordAsync(string currentPassword, string newPassword, CancellationToken cancellationToken = default) =>
        (await _http.CallAsync<object>(HttpMethod.Put, "/me/password", new { currentPassword, newPassword }, cancellationToken)).Result;

    public async Task<(VisitActionResult Result, IReadOnlyList<MyNotification> Items)> GetNotificationsAsync(CancellationToken cancellationToken = default)
    {
        var (result, items) = await _http.CallAsync<List<MyNotification>>(HttpMethod.Get, "/notifications?limit=100", null, cancellationToken);
        if (result != VisitActionResult.Success) return (result, Array.Empty<MyNotification>());
        if (items is null || items.Any(n => n is null || n.Id == Guid.Empty || n.Kind is null)) return (VisitActionResult.ServerError, Array.Empty<MyNotification>());
        return (result, items);
    }

    public async Task<int?> CountUnreadAsync(CancellationToken cancellationToken = default)
    {
        var (result, count) = await _http.CallAsync<CountDto>(HttpMethod.Get, "/notifications/unread-count", null, cancellationToken);
        return result == VisitActionResult.Success ? count?.Count : null;
    }

    public async Task<VisitActionResult> MarkReadAsync(Guid? id, CancellationToken cancellationToken = default) =>
        (await _http.CallAsync<object>(HttpMethod.Post, id is null ? "/notifications/read-all" : $"/notifications/{id}/read", null, cancellationToken)).Result;

    public async Task<(VisitActionResult Result, MyNotificationChoices? Choices)> GetChoicesAsync(CancellationToken cancellationToken = default)
    {
        var (result, choices) = await _http.CallAsync<MyNotificationChoices>(HttpMethod.Get, "/notifications/choices", null, cancellationToken);
        if (result != VisitActionResult.Success) return (result, null);
        return choices?.Muted is null ? (VisitActionResult.ServerError, null) : (result, choices);
    }

    public async Task<VisitActionResult> SetChoicesAsync(IReadOnlyList<string> muted, CancellationToken cancellationToken = default) =>
        (await _http.CallAsync<object>(HttpMethod.Put, "/notifications/choices", new { muted }, cancellationToken)).Result;

    public async Task<(VisitActionResult Result, IReadOnlyList<MyCommission> Rows)> GetCommissionsAsync(DateOnly month, CancellationToken cancellationToken = default)
    {
        var (result, report) = await _http.CallAsync<CommissionsDto>(HttpMethod.Get, $"/reports/commissions?month={month.ToString("yyyy-MM-01", System.Globalization.CultureInfo.InvariantCulture)}", null, cancellationToken);
        if (result != VisitActionResult.Success) return (result, Array.Empty<MyCommission>());
        return report?.Rows is null ? (VisitActionResult.ServerError, Array.Empty<MyCommission>()) : (result, report.Rows);
    }

    public async Task<(VisitActionResult Result, IReadOnlyList<MyWorkRequest> Rows)> GetWorkRequestsAsync(CancellationToken cancellationToken = default)
    {
        var (result, rows) = await _http.CallAsync<List<MyWorkRequest>>(HttpMethod.Get, "/work-approvals?limit=50", null, cancellationToken);
        if (result != VisitActionResult.Success) return (result, Array.Empty<MyWorkRequest>());
        if (rows is null || rows.Any(r => r is null || r.Id == Guid.Empty || r.Kind is null || r.Status is null)) return (VisitActionResult.ServerError, Array.Empty<MyWorkRequest>());
        return (result, rows);
    }

    public async Task<VisitActionResult> AskApprovalAsync(NewWorkRequest request, CancellationToken cancellationToken = default) =>
        (await _http.CallAsync<object>(HttpMethod.Post, "/work-approvals", new
        {
            id = request.Id, kind = request.Kind, reason = request.Reason, orderId = request.OrderId, warehouseId = request.WarehouseId, productId = request.ProductId,
            count = request.Counted is { } quantity ? new { quantity } : null
        }, cancellationToken)).Result;

    public async Task<VisitActionResult> DecideAsync(Guid id, bool approve, string? note, CancellationToken cancellationToken = default) =>
        (await _http.CallAsync<object>(HttpMethod.Post, $"/work-approvals/{id}/decision", new { decision = approve ? "approved" : "rejected", note }, cancellationToken)).Result;

    public async Task<VisitActionResult> TakeBackAsync(Guid id, CancellationToken cancellationToken = default) =>
        (await _http.CallAsync<object>(HttpMethod.Post, $"/work-approvals/{id}/cancel", new { }, cancellationToken)).Result;

    public async Task<(VisitActionResult Result, string? Token)> GetCheckTokenAsync(string kind, Guid recordId, CancellationToken cancellationToken = default)
    {
        var (result, links) = await _http.CallAsync<List<CheckDto>>(HttpMethod.Post, "/documents/checks", new { kind, recordIds = new[] { recordId } }, cancellationToken);
        if (result != VisitActionResult.Success) return (result, null);
        var token = links?.FirstOrDefault(l => l is not null && l.RecordId == recordId)?.Token;
        return string.IsNullOrWhiteSpace(token) ? (VisitActionResult.NotFound, null) : (result, token);
    }

    private sealed record CheckDto(Guid RecordId, string? Token);

    private sealed record CountDto(int Count);
    private sealed record CommissionsDto(List<MyCommission>? Rows);
    private sealed record MeDto(string? Email, string[]? Roles, string[]? Permissions);
}
