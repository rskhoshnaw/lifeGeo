using System.Text.Json;
using LifeDrop.Application.Accounting;
using LifeDrop.Application.Personal;
using LifeDrop.Domain.Common;
using LifeDrop.Infrastructure.Accounting;
using Npgsql;
using NpgsqlTypes;
using static LifeDrop.Infrastructure.Accounting.AccountingSql;

namespace LifeDrop.Infrastructure.Personal;

// Drafts, saved views and muted notifications of one user (migration 0125). No audit lines: nobody else is touched by them.
public sealed class PostgresPersonalStore(NpgsqlDataSource dataSource) : ErpStore(dataSource), IPersonalStore
{
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);

    public Task<IReadOnlyList<OrderDraftDto>> DraftsAsync(TenantId tenantId, UserId userId, CancellationToken cancellationToken) =>
        ReadAsync<IReadOnlyList<OrderDraftDto>>(tenantId, async (transaction, _) => await RowsAsync(Command(transaction, """
            SELECT d.id, d.customer_id, c.code, c.name, d.body::text, d.updated_at FROM order_drafts d LEFT JOIN customers c ON c.tenant_id = d.tenant_id AND c.id = d.customer_id
            WHERE d.tenant_id = @tenant AND d.user_id = @user ORDER BY d.updated_at DESC, d.id
            """, tenantId, P("user", userId.Value)), r => new OrderDraftDto(r.GetGuid(0), Id(r, 1), Text(r, 2), Text(r, 3), JsonSerializer.Deserialize<OrderDraftBody>(r.GetString(4), Json)!, r.GetFieldValue<DateTimeOffset>(5)), cancellationToken), cancellationToken);

    public Task<LedgerResult> SaveDraftAsync(TenantId tenantId, UserId userId, Guid id, Guid? customerId, OrderDraftBody body, int most, CancellationToken cancellationToken) =>
        KeepAsync(tenantId, userId, "order_drafts", id, most, """
            INSERT INTO order_drafts AS d (id, tenant_id, user_id, customer_id, body) VALUES (@id, @tenant, @user, @customer, @body)
            ON CONFLICT (id) DO UPDATE SET customer_id = excluded.customer_id, body = excluded.body, updated_at = now() WHERE d.tenant_id = excluded.tenant_id AND d.user_id = excluded.user_id RETURNING id
            """, cancellationToken, P("customer", customerId), ("body", NpgsqlDbType.Jsonb, JsonSerializer.Serialize(body, Json)));

    public Task<LedgerResult> DeleteDraftAsync(TenantId tenantId, UserId userId, Guid id, CancellationToken cancellationToken) => DropAsync(tenantId, userId, "order_drafts", id, cancellationToken);

    public Task<IReadOnlyList<SavedViewDto>> ViewsAsync(TenantId tenantId, UserId userId, string? page, CancellationToken cancellationToken) =>
        ReadAsync<IReadOnlyList<SavedViewDto>>(tenantId, async (transaction, _) => await RowsAsync(Command(transaction,
            "SELECT id, page, name, filters::text FROM saved_views WHERE tenant_id = @tenant AND user_id = @user AND (@page::text IS NULL OR page = @page) ORDER BY page, lower(name), id", tenantId, P("user", userId.Value), P("page", page)),
            r => new SavedViewDto(r.GetGuid(0), r.GetString(1), r.GetString(2), JsonSerializer.Deserialize<JsonElement>(r.GetString(3))), cancellationToken), cancellationToken);

    // The same name on the same page takes the place of the old one.
    public Task<LedgerResult> SaveViewAsync(TenantId tenantId, UserId userId, Guid id, string page, string name, string filters, int most, CancellationToken cancellationToken) =>
        KeepAsync(tenantId, userId, "saved_views", id, most, """
            INSERT INTO saved_views (id, tenant_id, user_id, page, name, filters) VALUES (@id, @tenant, @user, @page, @name, @filters)
            ON CONFLICT ON CONSTRAINT saved_views_name_key DO UPDATE SET filters = excluded.filters RETURNING id
            """, cancellationToken, P("page", page), P("name", name), ("filters", NpgsqlDbType.Jsonb, filters));

    public Task<LedgerResult> DeleteViewAsync(TenantId tenantId, UserId userId, Guid id, CancellationToken cancellationToken) => DropAsync(tenantId, userId, "saved_views", id, cancellationToken);

    public Task<IReadOnlyList<string>> MutedAsync(TenantId tenantId, UserId userId, CancellationToken cancellationToken) =>
        ReadAsync<IReadOnlyList<string>>(tenantId, async (transaction, _) => await RowsAsync(Command(transaction, "SELECT kind FROM notification_mutes WHERE tenant_id = @tenant AND user_id = @user ORDER BY kind", tenantId, P("user", userId.Value)), r => r.GetString(0), cancellationToken), cancellationToken);

    public Task SetMutedAsync(TenantId tenantId, UserId userId, IReadOnlyCollection<string> kinds, CancellationToken cancellationToken) =>
        WriteAsync<bool>(tenantId, async (transaction, _) =>
        {
            var values = new[] { P("user", userId.Value), ("kinds", NpgsqlDbType.Array | NpgsqlDbType.Text, (object?)kinds.ToArray()) };
            await ScalarAsync(Command(transaction, "DELETE FROM notification_mutes WHERE tenant_id = @tenant AND user_id = @user AND kind <> ALL (@kinds)", tenantId, values), cancellationToken);
            await ScalarAsync(Command(transaction, "INSERT INTO notification_mutes (tenant_id, user_id, kind) SELECT @tenant, @user, k FROM unnest(@kinds) k ON CONFLICT DO NOTHING", tenantId, values), cancellationToken);
            return (LedgerResult.Success, true);
        }, cancellationToken);

    private async Task<LedgerResult> KeepAsync(TenantId tenantId, UserId userId, string table, Guid id, int most, string sql, CancellationToken cancellationToken, params (string, NpgsqlDbType, object?)[] values)
    {
        try
        {
            return (await WriteAsync<bool>(tenantId, async (transaction, _) =>
            {
                if (await ScalarAsync(Command(transaction, $"SELECT count(*) FROM {table} WHERE tenant_id = @tenant AND user_id = @user AND id <> @id", tenantId, P("user", userId.Value), P("id", id)), cancellationToken) is long count && count >= most) return (LedgerResult.InUse, false);
                return (await ScalarAsync(Command(transaction, sql, tenantId, [P("id", id), P("user", userId.Value), .. values]), cancellationToken) is null ? LedgerResult.NotFound : LedgerResult.Success, true);
            }, cancellationToken)).Result;
        }
        catch (PostgresException e) when (e.SqlState == PostgresErrorCodes.UniqueViolation) { return LedgerResult.NotFound; }   // the id is somebody else's
    }

    private async Task<LedgerResult> DropAsync(TenantId tenantId, UserId userId, string table, Guid id, CancellationToken cancellationToken) =>
        (await WriteAsync<bool>(tenantId, async (transaction, _) =>
            (await ScalarAsync(Command(transaction, $"DELETE FROM {table} WHERE tenant_id = @tenant AND user_id = @user AND id = @id RETURNING id", tenantId, P("user", userId.Value), P("id", id)), cancellationToken) is null ? LedgerResult.NotFound : LedgerResult.Success, true), cancellationToken)).Result;
}
