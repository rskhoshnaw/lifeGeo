using Npgsql;

namespace LifeDrop.Database.Tests;

// A schema of its own with every migration in it, dropped at the end. Used by the ERP tests (steps 5.147 and after).
internal sealed class MigratedSchema(string url, string name, NpgsqlDataSource source) : IAsyncDisposable
{
    public NpgsqlDataSource Source { get; } = source;

    // upTo: the last migration to run (its number), for a test that looks at what the next one does to the data that is there.
    public static async Task<MigratedSchema> CreateAsync(string upTo = "9999")
    {
        var url = Environment.GetEnvironmentVariable("TEST_DATABASE_URL")
            ?? throw new InvalidOperationException("TEST_DATABASE_URL must name an isolated lifedrop_test_* database.");
        var builder = new NpgsqlConnectionStringBuilder(url);
        if (builder.Database is null || !builder.Database.StartsWith("lifedrop_test_", StringComparison.OrdinalIgnoreCase))
            throw new InvalidOperationException("Refusing to test a database outside lifedrop_test_*.");
        var name = "erp_test_" + Guid.NewGuid().ToString("N");
        await using (var setup = NpgsqlDataSource.Create(url)) await using (var create = setup.CreateCommand($"CREATE SCHEMA {name}")) await create.ExecuteNonQueryAsync();
        builder.SearchPath = $"{name},public";
        var schema = new MigratedSchema(url, name, NpgsqlDataSource.Create(builder.ConnectionString));
        try
        {
            await schema.MigrateAsync("0000", upTo);
            return schema;
        }
        catch
        {
            await schema.DisposeAsync();
            throw;
        }
    }

    public async Task MigrateAsync(string after, string upTo = "9999")
    {
        var sql = string.Concat(Directory.GetFiles(AppContext.BaseDirectory, "0???_*.sql").OrderBy(Path.GetFileName, StringComparer.Ordinal)
            .Where(f => string.CompareOrdinal(Path.GetFileName(f)[..4], after) > 0 && string.CompareOrdinal(Path.GetFileName(f)[..4], upTo) <= 0).Select(File.ReadAllText));
        await using var migrate = Source.CreateCommand(sql);
        await migrate.ExecuteNonQueryAsync();
    }

    // Runs as a company's own session (row-level security); null = no company set. Returns the first value.
    public async Task<object?> SqlAsync(Guid? tenant, string sql)
    {
        await using var connection = await Source.OpenConnectionAsync();
        await using var transaction = await connection.BeginTransactionAsync();
        await using (var set = new NpgsqlCommand("SELECT set_config('app.current_tenant', @t, true)", connection, transaction))
        {
            set.Parameters.AddWithValue("t", tenant?.ToString() ?? "");
            await set.ExecuteNonQueryAsync();
        }
        await using var command = new NpgsqlCommand(sql, connection, transaction);
        var value = await command.ExecuteScalarAsync();
        await transaction.CommitAsync();
        return value;
    }

    private NpgsqlDataSource? _app;

    // The restricted role the API runs with on the server, with the real grants file. The other connections own the tables, so a missing grant would not be noticed with them.
    public async Task<NpgsqlDataSource> AsAppRoleAsync()
    {
        if (_app is not null) return _app;
        var admin = Environment.GetEnvironmentVariable("TEST_SUPERUSER_DATABASE_URL") ?? throw new InvalidOperationException("TEST_SUPERUSER_DATABASE_URL is needed to make the role of the API.");
        await using var super = NpgsqlDataSource.Create(admin);
        await using (var grant = super.CreateCommand($"""
            CREATE ROLE {name}_app WITH LOGIN PASSWORD 'erptestpass' NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE;
            GRANT USAGE ON SCHEMA {name}, public TO {name}_app;
            SET search_path TO {name};
            {(await File.ReadAllTextAsync(Path.Combine(AppContext.BaseDirectory, "lifedrop_app_grants.sql"))).Replace("lifedrop_app", name + "_app")}
            """)) await grant.ExecuteNonQueryAsync();
        return _app = NpgsqlDataSource.Create(new NpgsqlConnectionStringBuilder(admin) { Username = name + "_app", Password = "erptestpass", SearchPath = $"{name},public" }.ConnectionString);
    }

    public async ValueTask DisposeAsync()
    {
        await Source.DisposeAsync();
        if (_app is not null)
        {
            await _app.DisposeAsync();
            await using var super = NpgsqlDataSource.Create(Environment.GetEnvironmentVariable("TEST_SUPERUSER_DATABASE_URL")!);
            await using var dropRole = super.CreateCommand($"DROP OWNED BY {name}_app; DROP ROLE {name}_app");
            await dropRole.ExecuteNonQueryAsync();
        }
        await using var setup = NpgsqlDataSource.Create(url);
        await using var drop = setup.CreateCommand($"DROP SCHEMA IF EXISTS {name} CASCADE");
        await drop.ExecuteNonQueryAsync();
    }
}
