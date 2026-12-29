using System.Text.Json;
using LifeDrop.Application.Accounting;
using LifeDrop.Application.Documents;
using LifeDrop.Domain.Common;
using LifeDrop.Infrastructure.Accounting;
using Npgsql;
using NpgsqlTypes;
using static LifeDrop.Infrastructure.Accounting.AccountingSql;

namespace LifeDrop.Infrastructure.Documents;

// Templates, QR codes and sent papers (migration 0124).
public sealed class PostgresDocumentPaperStore(NpgsqlDataSource dataSource) : ErpStore(dataSource), IDocumentPaperStore
{
    private const string Fields = "kind, title, legal_name, address, phone, email, tax_number, footer, logo, show_logo, show_qr, show_signatures";
    private static bool? Flag(NpgsqlDataReader r, int column) => r.IsDBNull(column) ? null : r.GetBoolean(column);
    private static DocumentTemplateDto ReadTemplate(NpgsqlDataReader r) => new(r.GetString(0), Text(r, 1), Text(r, 2), Text(r, 3), Text(r, 4), Text(r, 5), Text(r, 6), Text(r, 7), Text(r, 8), Flag(r, 9), Flag(r, 10), Flag(r, 11));
    private static Task<List<DocumentTemplateDto>> TemplatesAsync(NpgsqlTransaction transaction, Guid company, TenantId tenantId, CancellationToken cancellationToken) =>
        RowsAsync(Command(transaction, $"SELECT {Fields} FROM document_templates WHERE tenant_id = @tenant AND company_id = @company ORDER BY kind", tenantId, P("company", company)), ReadTemplate, cancellationToken);

    public Task<IReadOnlyList<DocumentTemplateDto>> TemplatesAsync(TenantId tenantId, CancellationToken cancellationToken) =>
        ReadAsync<IReadOnlyList<DocumentTemplateDto>>(tenantId, async (transaction, company) => await TemplatesAsync(transaction, company, tenantId, cancellationToken), cancellationToken);

    public Task SetTemplateAsync(TenantId tenantId, UserId actorId, DocumentTemplateDto t, CancellationToken cancellationToken) =>
        WriteAsync<bool>(tenantId, async (transaction, company) =>
        {
            await ScalarAsync(Command(transaction, $"""
                INSERT INTO document_templates AS d (tenant_id, company_id, {Fields}, updated_by) VALUES (@tenant, @company, @kind, @title, @name, @address, @phone, @email, @tax, @footer, @logo, @showLogo, @showQr, @showSignatures, @actor)
                ON CONFLICT (tenant_id, company_id, kind) DO UPDATE SET title = excluded.title, legal_name = excluded.legal_name, address = excluded.address, phone = excluded.phone, email = excluded.email, tax_number = excluded.tax_number, footer = excluded.footer,
                    logo = excluded.logo, show_logo = excluded.show_logo, show_qr = excluded.show_qr, show_signatures = excluded.show_signatures, updated_by = excluded.updated_by, updated_at = now()
                """, tenantId, P("company", company), P("kind", t.Kind), P("title", t.Title), P("name", t.LegalName), P("address", t.Address), P("phone", t.Phone), P("email", t.Email), P("tax", t.TaxNumber), P("footer", t.Footer), P("logo", t.Logo),
                ("showLogo", NpgsqlDbType.Boolean, t.ShowLogo), ("showQr", NpgsqlDbType.Boolean, t.ShowQr), ("showSignatures", NpgsqlDbType.Boolean, t.ShowSignatures), P("actor", actorId.Value)), cancellationToken);
            await AuditAsync(transaction, tenantId, actorId, "documents.template_changed", t.Kind, cancellationToken);
            return (LedgerResult.Success, true);
        }, cancellationToken);

    public async Task<IReadOnlyDictionary<Guid, string>> ChecksAsync(TenantId tenantId, UserId actorId, string kind, IReadOnlyDictionary<Guid, string> secrets, CancellationToken cancellationToken) =>
        (await WriteAsync<IReadOnlyDictionary<Guid, string>>(tenantId, async (transaction, company) =>
        {
            var ids = ("ids", NpgsqlDbType.Array | NpgsqlDbType.Uuid, (object?)secrets.Keys.ToArray());
            await ScalarAsync(Command(transaction, """
                INSERT INTO document_checks (tenant_id, company_id, kind, record_id, secret, created_by) SELECT @tenant, @company, @kind, x.id, x.secret, @actor FROM unnest(@ids, @secrets) x(id, secret)
                WHERE EXISTS (SELECT 1 FROM document_facts(@tenant, @company, @kind, x.id)) ON CONFLICT (tenant_id, kind, record_id) DO NOTHING
                """, tenantId, P("company", company), P("kind", kind), P("actor", actorId.Value), ids, ("secrets", NpgsqlDbType.Array | NpgsqlDbType.Text, secrets.Values.ToArray())), cancellationToken);
            var rows = await RowsAsync(Command(transaction, "SELECT record_id, secret FROM document_checks WHERE tenant_id = @tenant AND kind = @kind AND record_id = ANY (@ids)", tenantId, P("kind", kind), ids), r => (Id: r.GetGuid(0), Secret: r.GetString(1)), cancellationToken);
            return (LedgerResult.Success, rows.ToDictionary(x => x.Id, x => x.Secret));
        }, cancellationToken)).Value ?? new Dictionary<Guid, string>();

    private const string CompanyName = "coalesce((SELECT d.legal_name FROM document_templates d WHERE d.tenant_id = @tenant AND d.company_id = @company AND d.kind = 'all'), (SELECT t.name FROM tenants t WHERE t.id = @tenant), '')";
    private static async Task<DocumentFactsDto?> FactsAsync(NpgsqlTransaction transaction, Guid company, TenantId tenantId, string kind, Guid id, CancellationToken cancellationToken) =>
        (await RowsAsync(Command(transaction, $"SELECT {CompanyName}, number, day, currency, amount, state FROM document_facts(@tenant, @company, @kind, @id)", tenantId, P("company", company), P("kind", kind), P("id", id)),
            r => new DocumentFactsDto(r.GetString(0), kind, r.GetString(1), r.GetFieldValue<DateOnly>(2), Text(r, 3), Number(r, 4), r.GetString(5)), cancellationToken)).SingleOrDefault();

    // The company of a token is only believed when it is one that works here: a made-up token must not create a company or a chart of accounts.
    private async Task<T?> PublicAsync<T>(TenantId tenantId, Func<NpgsqlTransaction, Guid, Task<T?>> read, CancellationToken cancellationToken) where T : class
    {
        await using var connection = await Source.OpenConnectionAsync(cancellationToken);
        await using var transaction = await connection.BeginTransactionAsync(cancellationToken);
        await ScalarAsync(Command(transaction, "SELECT set_config('app.current_tenant', @tenant::text, true)", tenantId), cancellationToken);
        if (await ScalarAsync(Command(transaction, "SELECT c.id FROM companies c JOIN tenants t ON t.id = c.tenant_id AND t.is_active WHERE c.tenant_id = @tenant AND c.is_default", tenantId), cancellationToken) is not Guid company) return null;
        var value = await read(transaction, company);
        await transaction.CommitAsync(cancellationToken);
        return value;
    }

    public Task<DocumentFactsDto?> CheckAsync(TenantId tenantId, string secret, CancellationToken cancellationToken) =>
        PublicAsync(tenantId, async (transaction, company) =>
        {
            var found = await RowsAsync(Command(transaction, "SELECT kind, record_id FROM document_checks WHERE tenant_id = @tenant AND secret = @secret", tenantId, P("secret", secret)), r => (Kind: r.GetString(0), Id: r.GetGuid(1)), cancellationToken);
            return found.Count == 0 ? null : await FactsAsync(transaction, company, tenantId, found[0].Kind, found[0].Id, cancellationToken);
        }, cancellationToken);

    public async Task<DateTimeOffset?> ShareAsync(TenantId tenantId, UserId actorId, ShareDocumentRequest share, byte[] secretHash, CancellationToken cancellationToken) =>
        (await WriteAsync<DateTimeOffset?>(tenantId, async (transaction, company) =>
        {
            var made = await RowsAsync(Command(transaction, """
                INSERT INTO document_shares (id, tenant_id, company_id, kind, record_id, title, number, paper, channel, sent_to, secret_hash, expires_at, created_by)
                VALUES (@id, @tenant, @company, @kind, @record, @title, @number, @paper, @channel, @to, @hash, now() + make_interval(days => @days::int), @actor) ON CONFLICT (id) DO NOTHING RETURNING expires_at
                """, tenantId, P("id", share.Id), P("company", company), P("kind", share.Kind), P("record", share.RecordId), P("title", share.Paper!.Title), P("number", share.Paper.Number), ("paper", NpgsqlDbType.Jsonb, JsonSerializer.Serialize(share.Paper)), P("channel", share.Channel),
                P("to", share.SentTo), ("hash", NpgsqlDbType.Bytea, secretHash), P("days", (long)share.Days!), P("actor", actorId.Value)), r => r.GetFieldValue<DateTimeOffset>(0), cancellationToken);
            if (made.Count == 0) return (LedgerResult.WrongState, null);
            await AuditAsync(transaction, tenantId, actorId, "documents.sent", $"{share.Kind} {share.RecordId}", cancellationToken);
            return (LedgerResult.Success, made[0]);
        }, cancellationToken)).Value;

    public Task<OpenedPaperDto?> OpenAsync(TenantId tenantId, byte[] secretHash, CancellationToken cancellationToken) =>
        PublicAsync(tenantId, async (transaction, company) =>
        {
            var found = await RowsAsync(Command(transaction, $"UPDATE document_shares SET opened = opened + 1, last_opened_at = now() WHERE tenant_id = @tenant AND secret_hash = @hash AND revoked_at IS NULL AND expires_at > now() RETURNING kind, record_id, paper::text, created_at, {CompanyName}",
                tenantId, P("company", company), ("hash", NpgsqlDbType.Bytea, secretHash)), r => (Kind: r.GetString(0), Record: r.GetGuid(1), Paper: r.GetString(2), At: r.GetFieldValue<DateTimeOffset>(3), Company: r.GetString(4)), cancellationToken);
            if (found.Count == 0) return null;
            var share = found[0];
            var templates = await TemplatesAsync(transaction, company, tenantId, cancellationToken);
            var (all, own) = (templates.FirstOrDefault(t => t.Kind == DocumentPapers.All), templates.FirstOrDefault(t => t.Kind == share.Kind));
            var head = new DocumentTemplateDto(share.Kind, own?.Title, own?.LegalName ?? all?.LegalName, own?.Address ?? all?.Address, own?.Phone ?? all?.Phone, own?.Email ?? all?.Email, own?.TaxNumber ?? all?.TaxNumber, own?.Footer ?? all?.Footer, own?.Logo ?? all?.Logo,
                own?.ShowLogo ?? all?.ShowLogo, own?.ShowQr ?? all?.ShowQr, own?.ShowSignatures ?? all?.ShowSignatures);
            return new OpenedPaperDto(share.Company, share.Kind, JsonSerializer.Deserialize<PaperDto>(share.Paper)!, head, share.At, await FactsAsync(transaction, company, tenantId, share.Kind, share.Record, cancellationToken));
        }, cancellationToken);

    public Task<IReadOnlyList<DocumentShareDto>> SharesAsync(TenantId tenantId, UserId actorId, bool all, Guid? recordId, long? before, int limit, CancellationToken cancellationToken) =>
        ReadAsync<IReadOnlyList<DocumentShareDto>>(tenantId, async (transaction, company) => await RowsAsync(Command(transaction, """
            SELECT s.id, s.seq, s.kind, s.title, s.number, s.channel, s.sent_to, u.email, s.created_at, s.expires_at, s.opened, s.last_opened_at, s.revoked_at, s.created_by = @actor FROM document_shares s LEFT JOIN users u ON u.tenant_id = s.tenant_id AND u.id = s.created_by
            WHERE s.tenant_id = @tenant AND s.company_id = @company AND (@all OR s.created_by = @actor) AND (@record IS NULL OR s.record_id = @record) AND (@before IS NULL OR s.seq < @before) ORDER BY s.seq DESC LIMIT @limit
            """, tenantId, P("company", company), P("actor", actorId.Value), ("all", NpgsqlDbType.Boolean, all), P("record", recordId), P("before", before), P("limit", (long)limit)),
            r => new DocumentShareDto(r.GetGuid(0), r.GetInt64(1), r.GetString(2), r.GetString(3), r.GetString(4), r.GetString(5), Text(r, 6), Text(r, 7), r.GetFieldValue<DateTimeOffset>(8), r.GetFieldValue<DateTimeOffset>(9), r.GetInt32(10),
                r.IsDBNull(11) ? null : r.GetFieldValue<DateTimeOffset>(11), r.IsDBNull(12) ? null : r.GetFieldValue<DateTimeOffset>(12), r.GetBoolean(13)), cancellationToken), cancellationToken);

    public async Task<bool> RevokeAsync(TenantId tenantId, UserId actorId, bool any, Guid shareId, CancellationToken cancellationToken) =>
        (await WriteAsync<bool>(tenantId, async (transaction, company) =>
        {
            var found = await ScalarAsync(Command(transaction, "SELECT revoked_at IS NULL FROM document_shares WHERE tenant_id = @tenant AND company_id = @company AND id = @id AND (@any OR created_by = @actor) FOR UPDATE", tenantId,
                P("company", company), P("id", shareId), ("any", NpgsqlDbType.Boolean, any), P("actor", actorId.Value)), cancellationToken);
            if (found is not bool open) return (LedgerResult.NotFound, false);
            if (!open) return (LedgerResult.Success, true);
            await ScalarAsync(Command(transaction, "UPDATE document_shares SET revoked_at = now(), revoked_by = @actor WHERE tenant_id = @tenant AND id = @id", tenantId, P("id", shareId), P("actor", actorId.Value)), cancellationToken);
            await AuditAsync(transaction, tenantId, actorId, "documents.link_closed", shareId.ToString(), cancellationToken);
            return (LedgerResult.Success, true);
        }, cancellationToken)).Value;
}
