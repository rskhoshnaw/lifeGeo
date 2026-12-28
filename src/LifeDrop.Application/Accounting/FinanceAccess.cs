using LifeDrop.Application.Roles;
using LifeDrop.Domain.Common;

namespace LifeDrop.Application.Accounting;

// Who may reach the books. They belong to the whole company, so a role that reaches only a region or its own records gets nothing. Whoever writes or manages may read too.
internal static class FinanceAccess
{
    public static readonly string[] Read = [PermissionKeys.FinanceRead, PermissionKeys.FinancePost, PermissionKeys.FinanceManage];
    public static readonly string[] Post = [PermissionKeys.FinancePost];
    public static readonly string[] Manage = [PermissionKeys.FinanceManage];

    public static async Task<bool> MayAsync(this IPermissionStore permissions, TenantId tenantId, UserId actorId, string[] anyOf, CancellationToken cancellationToken)
    {
        if (tenantId.IsEmpty || actorId.IsEmpty) return false;
        foreach (var key in anyOf)
            if (await permissions.GetAccessScopeAsync(tenantId, actorId, key, cancellationToken) is { Scope: DataScope.Tenant }) return true;
        return false;
    }
}
