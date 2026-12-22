using System.Text.Json;
using LifeDrop.Application.Platform;
using LifeDrop.Domain.Common;
using Npgsql;

namespace LifeDrop.Infrastructure.Platform;

public sealed class PostgresWordingStore(NpgsqlDataSource dataSource) : IWordingStore
{
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);

    public async Task<IReadOnlyDictionary<string, IReadOnlyDictionary<string, string>>> ReadAsync(TenantId tenantId, CancellationToken cancellationToken)
    {
        await using var command = dataSource.CreateCommand("SELECT text_overrides::text FROM tenants WHERE id = @tenant");
        command.Parameters.AddWithValue("tenant", tenantId.Value);
        return Parse(await command.ExecuteScalarAsync(cancellationToken) as string)
            .ToDictionary(x => x.Key, x => (IReadOnlyDictionary<string, string>)x.Value, StringComparer.Ordinal);
    }

    public async Task<bool> SetAsync(TenantId tenantId, UserId actorId, string key, IReadOnlyDictionary<string, string> byLanguage, CancellationToken cancellationToken)
    {
        await using var connection = await dataSource.OpenConnectionAsync(cancellationToken);
        await using var transaction = await connection.BeginTransactionAsync(cancellationToken);
        await using (var tenant = new NpgsqlCommand("SELECT set_config('app.current_tenant', @tenant, true)", connection, transaction))
        {
            tenant.Parameters.AddWithValue("tenant", tenantId.Value.ToString());
            await tenant.ExecuteNonQueryAsync(cancellationToken);
        }

        Dictionary<string, Dictionary<string, string>> texts;
        // locked: two people saving at once must not lose each other's text
        await using (var read = new NpgsqlCommand("SELECT text_overrides::text FROM tenants WHERE id = @tenant FOR UPDATE", connection, transaction))
        {
            read.Parameters.AddWithValue("tenant", tenantId.Value);
            texts = Parse(await read.ExecuteScalarAsync(cancellationToken) as string);
        }
        if (byLanguage.Count == 0) texts.Remove(key);
        else texts[key] = byLanguage.ToDictionary(x => x.Key, x => x.Value, StringComparer.Ordinal);
        if (byLanguage.Count > 0 && texts.Sum(x => x.Value.Count) > CompanyModules.MaxOverrides) return false;

        await using (var update = new NpgsqlCommand("UPDATE tenants SET text_overrides = @texts::jsonb WHERE id = @tenant", connection, transaction))
        {
            update.Parameters.AddWithValue("texts", JsonSerializer.Serialize(texts, Json));
            update.Parameters.AddWithValue("tenant", tenantId.Value);
            await update.ExecuteNonQueryAsync(cancellationToken);
        }
        await using (var audit = new NpgsqlCommand("INSERT INTO audit_logs (id, tenant_id, actor_id, action, entity_id, occurred_at) VALUES (gen_random_uuid(), @tenant, @actor, 'company.wording_changed', @key, now())", connection, transaction))
        {
            audit.Parameters.AddWithValue("tenant", tenantId.Value);
            audit.Parameters.AddWithValue("actor", actorId.Value);
            audit.Parameters.AddWithValue("key", key);
            await audit.ExecuteNonQueryAsync(cancellationToken);
        }
        await transaction.CommitAsync(cancellationToken);
        return true;
    }

    private static Dictionary<string, Dictionary<string, string>> Parse(string? json) =>
        string.IsNullOrWhiteSpace(json) ? [] : JsonSerializer.Deserialize<Dictionary<string, Dictionary<string, string>>>(json, Json) ?? [];
}
