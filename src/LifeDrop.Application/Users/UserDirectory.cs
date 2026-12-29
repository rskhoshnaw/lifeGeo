using LifeDrop.Application.Roles;
using LifeDrop.Domain.Common;

namespace LifeDrop.Application.Users;

// Read models for the web panel (plan step 1.17): the signed-in user, users, roles and devices. Every change
// (approve/block device, kill sessions, assign role) stays on its own route with its own server-side check;
// the panel uses Permissions only to decide which buttons to show.
public sealed record CurrentUserDto(Guid Id, string? Email, IReadOnlyList<string> Roles, IReadOnlyList<string> Permissions,
    IReadOnlyList<string>? Approves = null);   // step 5.170: the kinds of work requests this person decides

public sealed record UserSummaryDto(Guid Id, string? Email, IReadOnlyList<string> Roles, Guid? TeamId, string? TeamName,
    Guid? RegionId, int ActiveSessions, bool IsActive,
    // Plan step 4.37: city and the platform (android | ios) of the newest phone the user registered.
    string? City = null, string? PhoneType = null,
    // Plan step 5.22: the mobile number of the staff member (WhatsApp link in the panel).
    string? Phone = null,
    // Plan step 5.177: too many wrong passwords just now.
    bool Locked = false);

// Plan step 4.38: the permissions of the role, how many users have it, whether it is one of the default roles, and whether it needs a registered phone.
public sealed record RoleDto(Guid Id, string Name, string DataScope, IReadOnlyList<string>? Permissions = null, int UserCount = 0, bool IsDefault = false, bool RequiresDeviceBinding = false);

// Never includes the device secret.
public sealed record DeviceSummaryDto(Guid Id, Guid UserId, string? UserEmail, string Label, string Platform, string AppVersion,
    string Status, DateTimeOffset RegisteredAt,
    // Plan step 4.39: the manager's label, the phone model and the system version.
    string? AdminLabel = null, string? Model = null, string? OsVersion = null);

public enum DirectoryResult { Success, Forbidden, InvalidData }

public interface IUserDirectoryStore
{
    Task<CurrentUserDto?> GetCurrentAsync(TenantId tenantId, UserId userId, CancellationToken cancellationToken);
    // Active users (also locked ones with includeInactive, for the panel's Users page); Region scope = members of teams in scope.RegionId, Own = only the actor.
    Task<IReadOnlyList<UserSummaryDto>> ListUsersAsync(TenantId tenantId, AccessScope scope, bool includeInactive, CancellationToken cancellationToken);
    Task<IReadOnlyList<RoleDto>> ListRolesAsync(TenantId tenantId, CancellationToken cancellationToken);
    // platform: android | ios; search: text in the label, the manager's label, the model or the user's e-mail. Deleted devices are never listed.
    Task<IReadOnlyList<DeviceSummaryDto>> ListDevicesAsync(TenantId tenantId, string? status, string? platform, string? search, CancellationToken cancellationToken);
}

public sealed class UserDirectory(IUserDirectoryStore store, IPermissionStore permissions)
{
    // Same permission sets as the routes that change these records; visits.write lists the users a planner may
    // assign visits to (plan step 1.18), within its own scope.
    private static readonly string[] UserListPermissions = [PermissionKeys.SessionsKill, PermissionKeys.UserManageRoles, PermissionKeys.SystemAdmin, PermissionKeys.VisitsWrite];
    private static readonly string[] RolePermissions = [PermissionKeys.UserManageRoles, PermissionKeys.SystemAdmin];
    private static readonly string[] DevicePermissions = [PermissionKeys.DeviceApprove, PermissionKeys.DevicesManage, PermissionKeys.SystemAdmin];
    private static readonly string[] DeviceStatuses = ["pending", "approved", "blocked"];

    public Task<CurrentUserDto?> GetCurrentAsync(TenantId tenantId, UserId actorId, CancellationToken cancellationToken) =>
        tenantId.IsEmpty || actorId.IsEmpty ? Task.FromResult<CurrentUserDto?>(null) : store.GetCurrentAsync(tenantId, actorId, cancellationToken);

    public async Task<(DirectoryResult Result, IReadOnlyList<UserSummaryDto> Items)> ListUsersAsync(TenantId tenantId, UserId actorId, bool includeInactive, CancellationToken cancellationToken)
    {
        if (tenantId.IsEmpty || actorId.IsEmpty) return (DirectoryResult.Forbidden, []);
        AccessScope? widest = null;
        foreach (var key in UserListPermissions)
        {
            var scope = await permissions.GetAccessScopeAsync(tenantId, actorId, key, cancellationToken);
            if (scope is not null && (widest is null || scope.Scope > widest.Scope)) widest = scope;
        }
        if (widest is null) return (DirectoryResult.Forbidden, []);
        // Deactivated accounts are shown only to those who may reactivate them.
        var showInactive = includeInactive && await HasAnyAsync(tenantId, actorId, RolePermissions, cancellationToken);
        return (DirectoryResult.Success, await store.ListUsersAsync(tenantId, widest, showInactive, cancellationToken));
    }

    public async Task<(DirectoryResult Result, IReadOnlyList<RoleDto> Items)> ListRolesAsync(TenantId tenantId, UserId actorId, CancellationToken cancellationToken)
    {
        if (!await HasAnyAsync(tenantId, actorId, RolePermissions, cancellationToken)) return (DirectoryResult.Forbidden, []);
        return (DirectoryResult.Success, await store.ListRolesAsync(tenantId, cancellationToken));
    }

    public async Task<(DirectoryResult Result, IReadOnlyList<DeviceSummaryDto> Items)> ListDevicesAsync(TenantId tenantId, UserId actorId, string? status, string? platform, string? search, CancellationToken cancellationToken)
    {
        if (!await HasAnyAsync(tenantId, actorId, DevicePermissions, cancellationToken)) return (DirectoryResult.Forbidden, []);
        search = string.IsNullOrWhiteSpace(search) ? null : search.Trim();
        if ((status is not null && !DeviceStatuses.Contains(status)) || (platform is not null && platform is not ("android" or "ios")) || search?.Length > 100) return (DirectoryResult.InvalidData, []);
        return (DirectoryResult.Success, await store.ListDevicesAsync(tenantId, status, platform, search, cancellationToken));
    }

    private async Task<bool> HasAnyAsync(TenantId tenantId, UserId actorId, string[] keys, CancellationToken cancellationToken)
    {
        if (tenantId.IsEmpty || actorId.IsEmpty) return false;
        foreach (var key in keys)
            if (await permissions.HasPermissionAsync(tenantId, actorId, key, cancellationToken)) return true;
        return false;
    }
}
