using LifeDrop.Application.Auth;
using LifeDrop.Application.Users;
using LifeDrop.Domain.Common;
using LifeDrop.Infrastructure.Auth;
using LifeDrop.Infrastructure.Users;
using Npgsql;
using Xunit;

namespace LifeDrop.Database.Tests;

// The store behind the account actions (plan step 4.10) against the first migrations in an isolated schema: e-mail, password and lock/unlock change only a user of
// the actor's own company, write their audit row, end the sessions when the password changes or the account is locked, and refuse a duplicate e-mail.
public class UserAccountStoreTests
{
    [Fact]
    public async Task Creates_the_user_with_role_and_audit_and_refuses_duplicates_and_foreign_roles()
    {
        var url = Environment.GetEnvironmentVariable("TEST_DATABASE_URL")
            ?? throw new InvalidOperationException("TEST_DATABASE_URL must name an isolated lifedrop_test_* database.");
        var builder = new NpgsqlConnectionStringBuilder(url);
        if (builder.Database is null || !builder.Database.StartsWith("lifedrop_test_", StringComparison.OrdinalIgnoreCase))
            throw new InvalidOperationException("Refusing to test a database outside lifedrop_test_*.");

        var schema = "useraccount_test_" + Guid.NewGuid().ToString("N");
        await using var setup = new NpgsqlConnection(url);
        await setup.OpenAsync();
        await using (var create = new NpgsqlCommand($"CREATE SCHEMA {schema}", setup))
            await create.ExecuteNonQueryAsync();

        try
        {
            builder.SearchPath = $"{schema},public";
            await using var dataSource = NpgsqlDataSource.Create(builder.ConnectionString);
            await using var connection = await dataSource.OpenConnectionAsync();
            foreach (var file in new[] { "0001_role_assignment.sql", "0002_login.sql", "0003_sessions_devices.sql", "0052_user_city.sql", "0068_user_phone.sql", "0126_login_lock.sql" })
                await using (var migrate = new NpgsqlCommand(await File.ReadAllTextAsync(Path.Combine(AppContext.BaseDirectory, file)), connection))
                    await migrate.ExecuteNonQueryAsync();

            var tenant = Guid.NewGuid();
            var other = Guid.NewGuid();
            var actor = Guid.NewGuid();
            var otherActor = Guid.NewGuid();
            var rep = Guid.NewGuid();
            var roleA = Guid.NewGuid();
            var roleB = Guid.NewGuid();
            await using (var seed = new NpgsqlCommand("""
                INSERT INTO tenants(id,name,code) VALUES (@tenant,'A','a'),(@other,'B','b');
                INSERT INTO users(id,tenant_id,email) VALUES (@actor,@tenant,'boss@example.test'),(@rep,@tenant,'rep@example.test'),(@otherActor,@other,'rep@example.test');
                INSERT INTO roles(id,tenant_id,name) VALUES (@roleA,@tenant,'SalesRep'),(@roleB,@tenant,'Driver');
                INSERT INTO user_roles(tenant_id,user_id,role_id) VALUES (@tenant,@rep,@roleA),(@tenant,@rep,@roleB);
                INSERT INTO refresh_tokens(id,family_id,tenant_id,user_id,token_hash,expires_at) VALUES
                    (gen_random_uuid(),gen_random_uuid(),@tenant,@rep,'\x01',now()+interval '1 day'),
                    (gen_random_uuid(),gen_random_uuid(),@other,@otherActor,'\x02',now()+interval '1 day');
                """, connection))
            {
                seed.Parameters.AddWithValue("tenant", tenant);
                seed.Parameters.AddWithValue("other", other);
                seed.Parameters.AddWithValue("actor", actor);
                seed.Parameters.AddWithValue("otherActor", otherActor);
                seed.Parameters.AddWithValue("rep", rep);
                seed.Parameters.AddWithValue("roleA", roleA);
                seed.Parameters.AddWithValue("roleB", roleB);
                await seed.ExecuteNonQueryAsync();
            }

            var store = new PostgresUserAccountStore(dataSource);
            var t = new TenantId(tenant);
            var a = new UserId(actor);

            // E-mail: changed with an audit row; the other company's user of the same address is untouched; a taken address is a conflict.
            Assert.Equal(ManageUserResult.Done, await store.ChangeEmailAsync(t, a, new UserId(rep), "new@example.test", CancellationToken.None));
            Assert.Equal("new@example.test", await Text(connection, "SELECT email FROM users WHERE id = @id", rep));
            Assert.Equal("rep@example.test", await Text(connection, "SELECT email FROM users WHERE id = @id", otherActor));
            Assert.Equal(ManageUserResult.Conflict, await store.ChangeEmailAsync(t, a, new UserId(rep), "boss@example.test", CancellationToken.None));
            Assert.Equal(ManageUserResult.NotFound, await store.ChangeEmailAsync(t, a, new UserId(otherActor), "x@example.test", CancellationToken.None));
            Assert.Equal(ManageUserResult.NotFound, await store.ChangeEmailAsync(t, a, new UserId(Guid.NewGuid()), "y@example.test", CancellationToken.None));

            // Password: hashed, and the user's open sessions end; another company's sessions stay.
            Assert.Equal(ManageUserResult.Done, await store.SetPasswordAsync(t, a, new UserId(rep), "a-long-password-1", CancellationToken.None));
            Assert.True(PasswordHash.Verify("a-long-password-1", await Text(connection, "SELECT password_hash FROM users WHERE id = @id", rep)));
            Assert.Equal(0L, await Count(connection, "SELECT count(*) FROM refresh_tokens WHERE user_id = @id AND revoked_at IS NULL", rep));
            Assert.Equal(1L, await Count(connection, "SELECT count(*) FROM refresh_tokens WHERE user_id = @id AND revoked_at IS NULL", otherActor));

            // Lock and unlock.
            Assert.Equal(ManageUserResult.Done, await store.SetActiveAsync(t, a, new UserId(rep), false, CancellationToken.None));
            Assert.Equal(0L, await Count(connection, "SELECT count(*) FROM users WHERE id = @id AND is_active", rep));
            Assert.Equal(ManageUserResult.Done, await store.SetActiveAsync(t, a, new UserId(rep), true, CancellationToken.None));
            Assert.Equal(1L, await Count(connection, "SELECT count(*) FROM users WHERE id = @id AND is_active", rep));
            Assert.Equal(ManageUserResult.NotFound, await store.SetActiveAsync(t, a, new UserId(otherActor), false, CancellationToken.None));
            Assert.Equal(1L, await Count(connection, "SELECT count(*) FROM users WHERE id = @id AND is_active", otherActor));

            // City (plan step 4.37): set and cleared; another company's user is not reachable.
            Assert.Equal(ManageUserResult.Done, await store.SetCityAsync(t, a, new UserId(rep), "Erbil", CancellationToken.None));
            Assert.Equal("Erbil", await Text(connection, "SELECT city FROM users WHERE id = @id", rep));
            Assert.Equal(ManageUserResult.NotFound, await store.SetCityAsync(t, a, new UserId(otherActor), "Duhok", CancellationToken.None));
            Assert.Equal(ManageUserResult.Done, await store.SetCityAsync(t, a, new UserId(rep), null, CancellationToken.None));
            Assert.Equal(0L, await Count(connection, "SELECT count(*) FROM users WHERE id = @id AND city IS NOT NULL", rep));

            // Phone (plan step 5.22): set and cleared; another company's user is not reachable.
            Assert.Equal(ManageUserResult.Done, await store.SetPhoneAsync(t, a, new UserId(rep), "0770 123 4567", CancellationToken.None));
            Assert.Equal("0770 123 4567", await Text(connection, "SELECT phone FROM users WHERE id = @id", rep));
            Assert.Equal(ManageUserResult.NotFound, await store.SetPhoneAsync(t, a, new UserId(otherActor), "0770 123 4567", CancellationToken.None));
            Assert.Equal(ManageUserResult.Done, await store.SetPhoneAsync(t, a, new UserId(rep), null, CancellationToken.None));
            Assert.Equal(0L, await Count(connection, "SELECT count(*) FROM users WHERE id = @id AND phone IS NOT NULL", rep));

            // Taking a role away removes only that role; a role the user does not have, or a foreign user, is not found.
            Assert.Equal(ManageUserResult.Done, await store.RemoveRoleAsync(t, a, new UserId(rep), roleA, CancellationToken.None));
            Assert.Equal(1L, await Count(connection, "SELECT count(*) FROM user_roles WHERE user_id = @id", rep));
            Assert.Equal(ManageUserResult.NotFound, await store.RemoveRoleAsync(t, a, new UserId(rep), roleA, CancellationToken.None));
            Assert.Equal(ManageUserResult.NotFound, await store.RemoveRoleAsync(t, a, new UserId(otherActor), roleB, CancellationToken.None));

            // Own password (plan step 4.46): needs the current one; ends the other sessions of the user and keeps the one that made the change; a wrong current password changes nothing.
            var keep = Guid.NewGuid();
            var second = Guid.NewGuid();
            await using (var tokens = new NpgsqlCommand("INSERT INTO refresh_tokens(id,family_id,tenant_id,user_id,token_hash,expires_at) VALUES (gen_random_uuid(),@keep,@tenant,@rep,'\\x11',now()+interval '1 day'),(gen_random_uuid(),@other,@tenant,@rep,'\\x12',now()+interval '1 day')", connection))
            {
                tokens.Parameters.AddWithValue("keep", keep);
                tokens.Parameters.AddWithValue("other", second);
                tokens.Parameters.AddWithValue("tenant", tenant);
                tokens.Parameters.AddWithValue("rep", rep);
                await tokens.ExecuteNonQueryAsync();
            }
            Assert.Equal(ManageUserResult.WrongPassword, await store.ChangeOwnPasswordAsync(t, new UserId(rep), keep, "not-the-password", "brand-new-password-2", CancellationToken.None));
            Assert.True(PasswordHash.Verify("a-long-password-1", await Text(connection, "SELECT password_hash FROM users WHERE id = @id", rep)));
            Assert.Equal(2L, await Count(connection, "SELECT count(*) FROM refresh_tokens WHERE user_id = @id AND revoked_at IS NULL", rep));
            Assert.Equal(ManageUserResult.Done, await store.ChangeOwnPasswordAsync(t, new UserId(rep), keep, "a-long-password-1", "brand-new-password-2", CancellationToken.None));
            Assert.True(PasswordHash.Verify("brand-new-password-2", await Text(connection, "SELECT password_hash FROM users WHERE id = @id", rep)));
            Assert.Equal(1L, await Count(connection, "SELECT count(*) FROM refresh_tokens WHERE user_id = @id AND revoked_at IS NULL", rep));
            Assert.Equal(keep.ToString(), await Text(connection, "SELECT family_id::text FROM refresh_tokens WHERE user_id = @id AND revoked_at IS NULL", rep));
            Assert.Equal(ManageUserResult.NotFound, await store.ChangeOwnPasswordAsync(t, new UserId(Guid.NewGuid()), keep, "x", "brand-new-password-3", CancellationToken.None));
            Assert.Equal(1L, await Count(connection, "SELECT count(*) FROM refresh_tokens WHERE user_id = @id AND revoked_at IS NULL", otherActor));   // another company's sessions untouched

            // Plan step 5.177: five wrong passwords lock the address, a right one included; an unknown address is locked the same way; a manager's unlock ends it.
            var login = new PostgresLoginStore(dataSource);
            var email = await Text(connection, "SELECT email FROM users WHERE id = @id", rep);
            var right = new LoginRequest("a", email, "brand-new-password-2");
            for (var i = 0; i < LoginLock.MaxFailures; i++) Assert.Null(await login.AuthenticateAsync(right with { Password = "wrong" }, CancellationToken.None));
            await Assert.ThrowsAsync<AccountLockedException>(() => login.AuthenticateAsync(right, CancellationToken.None));
            var stranger = right with { Email = "nobody@example.test" };
            for (var i = 0; i < LoginLock.MaxFailures; i++) Assert.Null(await login.AuthenticateAsync(stranger, CancellationToken.None));
            await Assert.ThrowsAsync<AccountLockedException>(() => login.AuthenticateAsync(stranger, CancellationToken.None));
            Assert.Equal(ManageUserResult.NotFound, await store.UnlockAsync(t, a, new UserId(otherActor), CancellationToken.None));
            Assert.Equal(ManageUserResult.Done, await store.UnlockAsync(t, a, new UserId(rep), CancellationToken.None));
            Assert.NotNull(await login.AuthenticateAsync(right, CancellationToken.None));
            // A successful sign-in starts the count again.
            for (var i = 0; i < LoginLock.MaxFailures - 1; i++) Assert.Null(await login.AuthenticateAsync(right with { Password = "wrong" }, CancellationToken.None));
            Assert.NotNull(await login.AuthenticateAsync(right, CancellationToken.None));

            // One audit row per success and none for refusals.
            Assert.Equal(new[] { "user.activated", "user.city_changed", "user.city_changed", "user.deactivated", "user.email_changed", "user.login_unlocked", "user.password_changed", "user.password_changed_self", "user.phone_changed", "user.phone_changed", "user.role_removed" }, await Actions(connection, rep));
            Assert.Equal(0L, await Count(connection, "SELECT count(*) FROM audit_logs WHERE entity_id = @id::text", otherActor));
        }
        finally
        {
            await using var drop = new NpgsqlCommand($"DROP SCHEMA IF EXISTS {schema} CASCADE", setup);
            await drop.ExecuteNonQueryAsync();
        }
    }

    private static async Task<string> Text(NpgsqlConnection connection, string sql, Guid id) => (string)(await Scalar(connection, sql, id))!;

    private static async Task<long> Count(NpgsqlConnection connection, string sql, Guid id) => (long)(await Scalar(connection, sql, id))!;

    private static async Task<object?> Scalar(NpgsqlConnection connection, string sql, Guid id)
    {
        await using var command = new NpgsqlCommand(sql, connection);
        command.Parameters.AddWithValue("id", id);
        return await command.ExecuteScalarAsync();
    }

    private static async Task<string[]> Actions(NpgsqlConnection connection, Guid id)
    {
        await using var command = new NpgsqlCommand("SELECT action FROM audit_logs WHERE entity_id = @id::text ORDER BY action COLLATE \"C\"", connection);
        command.Parameters.AddWithValue("id", id);
        var list = new List<string>();
        await using var reader = await command.ExecuteReaderAsync();
        while (await reader.ReadAsync()) list.Add(reader.GetString(0));
        return [.. list];
    }
}
