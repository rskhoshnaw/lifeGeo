using LifeDrop.Application.Auth;

namespace LifeDrop.Infrastructure.Auth;

// The wrong passwords that still count against one account (plan step 5.177): the recent ones after the last successful sign-in and after the last unlock.
internal static class LoginLockSql
{
    public static string Failures(string tenant, string digest, string unlockedAt) => $"""
        (SELECT count(*) FROM auth_login_audit f
          WHERE f.tenant_id = {tenant} AND f.email_sha256 = {digest} AND NOT f.succeeded
            AND f.occurred_at > now() - interval '{LoginLock.Minutes} minutes'
            AND f.occurred_at > COALESCE({unlockedAt}, '-infinity')
            AND f.occurred_at > COALESCE((SELECT max(s.occurred_at) FROM auth_login_audit s WHERE s.tenant_id = {tenant} AND s.email_sha256 = {digest} AND s.succeeded), '-infinity'))
        """;
}
