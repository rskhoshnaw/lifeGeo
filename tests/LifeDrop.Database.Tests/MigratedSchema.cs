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

    public async ValueTask DisposeAsync()
    {
        await Source.DisposeAsync();
        await using var setup = NpgsqlDataSource.Create(url);
        await using var drop = setup.CreateCommand($"DROP SCHEMA IF EXISTS {name} CASCADE");
        await drop.ExecuteNonQueryAsync();
    }
}
