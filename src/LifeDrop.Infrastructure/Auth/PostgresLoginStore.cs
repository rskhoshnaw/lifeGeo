using System.Security.Cryptography;
using System.Text;
using LifeDrop.Application.Auth;
using LifeDrop.Domain.Common;
using Npgsql;

namespace LifeDrop.Infrastructure.Auth;

public sealed class PostgresLoginStore(NpgsqlDataSource dataSource) : ILoginStore
{
    private static readonly string DummyHash = PasswordHash.Create("unused-dummy-password");

    public async Task<LoginIdentity?> AuthenticateAsync(LoginRequest request,
        CancellationToken cancellationToken)
    {
        await using var connection = await dataSource.OpenConnectionAsync(cancellationToken);
        await using var transaction = await connection.BeginTransactionAsync(cancellationToken);

        const string lookupSql = """
            SELECT t.id, u.id, u.password_hash,
              EXISTS (
                SELECT 1 FROM user_roles ur JOIN roles r
                  ON r.tenant_id=ur.tenant_id AND r.id=ur.role_id
                WHERE ur.tenant_id=t.id AND ur.user_id=u.id AND r.requires_device_binding
              ), t.is_active
            FROM tenants t
            LEFT JOIN users u ON u.tenant_id=t.id AND lower(u.email)=@email AND u.is_active
            WHERE t.code=@tenant_code
            """;
        Guid? tenantId = null;
        Guid? userId = null;
        string? storedHash = null;
        var requiresDeviceBinding = false;
        var companyActive = true;
        await using (var lookup = new NpgsqlCommand(lookupSql, connection, transaction))
        {
            lookup.Parameters.AddWithValue("tenant_code", request.TenantCode);
            lookup.Parameters.AddWithValue("email", request.Email);
            await using var reader = await lookup.ExecuteReaderAsync(cancellationToken);
            if (await reader.ReadAsync(cancellationToken))
            {
                tenantId = reader.GetGuid(0);
                if (!reader.IsDBNull(1)) userId = reader.GetGuid(1);
                if (!reader.IsDBNull(2)) storedHash = reader.GetString(2);
                requiresDeviceBinding = reader.GetBoolean(3);
                companyActive = reader.GetBoolean(4);
            }
        }

        var emailDigest = SHA256.HashData(Encoding.UTF8.GetBytes(request.Email));
        if (tenantId.HasValue)
        {
            // One attempt at a time for one address, so parallel guesses cannot all pass the count.
            await using (var serialize = new NpgsqlCommand("SELECT pg_advisory_xact_lock(hashtextextended(@key, 0))", connection, transaction))
            {
                serialize.Parameters.AddWithValue("key", "login:" + tenantId.Value + ":" + Convert.ToHexString(emailDigest));
                await serialize.ExecuteNonQueryAsync(cancellationToken);
            }
            await using var count = new NpgsqlCommand("SELECT " + LoginLockSql.Failures("@tenant", "@digest", "(SELECT login_unlocked_at FROM users WHERE tenant_id = @tenant AND id = @user)"), connection, transaction);
            count.Parameters.AddWithValue("tenant", tenantId.Value);
            count.Parameters.AddWithValue("digest", emailDigest);
            count.Parameters.AddWithValue("user", NpgsqlTypes.NpgsqlDbType.Uuid, (object?)userId ?? DBNull.Value);
            // A refused attempt is not written down: it would keep the lock for ever.
            if ((long)(await count.ExecuteScalarAsync(cancellationToken))! >= LoginLock.MaxFailures) throw new AccountLockedException();
        }

        var valid = PasswordHash.Verify(request.Password, storedHash ?? DummyHash);
        var proven = tenantId.HasValue && userId.HasValue && storedHash is not null && valid;
        var authenticated = proven && companyActive;
        const string auditSql = """
            INSERT INTO auth_login_audit
                (id, tenant_code, email_sha256, tenant_id, user_id, succeeded)
            VALUES (gen_random_uuid(), @tenant_code, @email_digest, @tenant_id, @user_id, @succeeded)
            """;
        await using (var audit = new NpgsqlCommand(auditSql, connection, transaction))
        {
            audit.Parameters.AddWithValue("tenant_code", request.TenantCode);
            audit.Parameters.AddWithValue("email_digest", emailDigest);
            audit.Parameters.AddWithValue("tenant_id", (object?)tenantId ?? DBNull.Value);
            audit.Parameters.AddWithValue("user_id", authenticated ? userId!.Value : DBNull.Value);
            audit.Parameters.AddWithValue("succeeded", authenticated);
            await audit.ExecuteNonQueryAsync(cancellationToken);
        }
        await transaction.CommitAsync(cancellationToken);
        if (proven && !companyActive) throw new CompanySuspendedException();
        return authenticated
            ? new LoginIdentity(new TenantId(tenantId!.Value), new UserId(userId!.Value),
                requiresDeviceBinding)
            : null;
    }
}
