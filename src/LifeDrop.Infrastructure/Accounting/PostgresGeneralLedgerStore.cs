using System.Text.Json;
using LifeDrop.Application.Accounting;
using LifeDrop.Domain.Common;
using Npgsql;
using NpgsqlTypes;
using static LifeDrop.Infrastructure.Accounting.AccountingSql;

namespace LifeDrop.Infrastructure.Accounting;

// The chart of accounts and the journal (migration 0103). Amounts are converted and compared in the database with numeric; its refusals (LD101 ...) become results here.
public sealed class PostgresGeneralLedgerStore(NpgsqlDataSource dataSource) : IGeneralLedgerStore
{
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);

    private static LedgerResult? Refusal(PostgresException error) => error switch
    {
        { SqlState: "LD101" } => LedgerResult.PeriodNotOpen,
        { SqlState: "LD102" } => LedgerResult.NotBalanced,
        { SqlState: "LD103" } => LedgerResult.AccountNotAllowed,
        { SqlState: "LD104" } => LedgerResult.NoExchangeRate,
        { SqlState: "LD105" } => LedgerResult.InvalidData,
        { SqlState: PostgresErrorCodes.UniqueViolation, ConstraintName: "gl_accounts_code_key" } => LedgerResult.DuplicateCode,
        { SqlState: PostgresErrorCodes.UniqueViolation, ConstraintName: "journal_entries_reverses_key" } => LedgerResult.AlreadyReversed,
        _ => null
    };

    // One write in one transaction; a refusal of the database (also the one at the commit) undoes all of it.
    private async Task<(LedgerResult Result, T? Value)> WriteAsync<T>(TenantId tenantId, Func<NpgsqlTransaction, Guid, Task<(LedgerResult Result, T? Value)>> work, CancellationToken cancellationToken)
    {
        await using var connection = await dataSource.OpenConnectionAsync(cancellationToken);
        var (transaction, company) = await BeginAsync(connection, tenantId, cancellationToken);
        await using var _ = transaction;
        try
        {
            var done = await work(transaction, company);
            if (done.Result == LedgerResult.Success) await transaction.CommitAsync(cancellationToken);
            return done;
        }
        catch (PostgresException error) when (Refusal(error) is not null)
        {
            return (Refusal(error)!.Value, default);
        }
    }

    private async Task<T> ReadAsync<T>(TenantId tenantId, Func<NpgsqlTransaction, Guid, Task<T>> work, CancellationToken cancellationToken)
    {
        await using var connection = await dataSource.OpenConnectionAsync(cancellationToken);
        var (transaction, company) = await BeginAsync(connection, tenantId, cancellationToken);
        await using var _ = transaction;
        var value = await work(transaction, company);
        await transaction.CommitAsync(cancellationToken);   // the company and its chart may have been made just now
        return value;
    }

    private static async Task<List<T>> RowsAsync<T>(NpgsqlCommand command, Func<NpgsqlDataReader, T> read, CancellationToken cancellationToken)
    {
        await using (command)
        {
            var rows = new List<T>();
            await using var reader = await command.ExecuteReaderAsync(cancellationToken);
            while (await reader.ReadAsync(cancellationToken)) rows.Add(read(reader));
            return rows;
        }
    }

    private static Guid? Id(NpgsqlDataReader reader, int column) => reader.IsDBNull(column) ? null : reader.GetGuid(column);

    public Task<IReadOnlyList<GlAccountDto>> ListAccountsAsync(TenantId tenantId, CancellationToken cancellationToken) =>
        ReadAsync<IReadOnlyList<GlAccountDto>>(tenantId, async (transaction, company) => await RowsAsync(Command(transaction, """
            SELECT id, code, name, system_key, type, parent_id, is_group, currency, manual_posting, is_active FROM gl_accounts WHERE tenant_id = @tenant AND company_id = @company ORDER BY code COLLATE "C"
            """, tenantId, ("company", NpgsqlDbType.Uuid, company)),
            r => new GlAccountDto(r.GetGuid(0), r.GetString(1), Text(r, 2), Text(r, 3), r.GetString(4), Id(r, 5), r.GetBoolean(6), Text(r, 7), r.GetBoolean(8), r.GetBoolean(9)), cancellationToken), cancellationToken);

    public Task<(LedgerResult Result, Guid Id)> CreateAccountAsync(TenantId tenantId, UserId actorId, CreateGlAccountRequest account, CancellationToken cancellationToken) =>
        WriteAsync<Guid>(tenantId, async (transaction, company) =>
        {
            // The type comes from the group above; the trigger refuses a parent that is not an active group.
            await using var insert = Command(transaction, """
                INSERT INTO gl_accounts (tenant_id, company_id, code, name, type, parent_id, is_group, currency, updated_by)
                SELECT @tenant, @company, @code, @name, p.type, p.id, @group, @currency, @actor FROM gl_accounts p WHERE p.tenant_id = @tenant AND p.company_id = @company AND p.id = @parent RETURNING id
                """, tenantId, ("company", NpgsqlDbType.Uuid, company), ("code", NpgsqlDbType.Text, account.Code), ("name", NpgsqlDbType.Text, account.Name), ("parent", NpgsqlDbType.Uuid, account.ParentId),
                ("group", NpgsqlDbType.Boolean, account.IsGroup), ("currency", NpgsqlDbType.Text, account.Currency), ("actor", NpgsqlDbType.Uuid, actorId.Value));
            if (await insert.ExecuteScalarAsync(cancellationToken) is not Guid id) return (LedgerResult.NotFound, default);
            await AuditAsync(transaction, tenantId, actorId, "accounting.account_created", account.Code!, cancellationToken);
            return (LedgerResult.Success, id);
        }, cancellationToken);

    public async Task<LedgerResult> UpdateAccountAsync(TenantId tenantId, UserId actorId, Guid accountId, UpdateGlAccountRequest account, CancellationToken cancellationToken) =>
        (await WriteAsync<bool>(tenantId, async (transaction, company) =>
        {
            var system = await RowsAsync(Command(transaction, "SELECT system_key IS NOT NULL FROM gl_accounts WHERE tenant_id = @tenant AND company_id = @company AND id = @id FOR UPDATE",
                tenantId, ("company", NpgsqlDbType.Uuid, company), ("id", NpgsqlDbType.Uuid, accountId)), r => r.GetBoolean(0), cancellationToken);
            if (system.Count == 0) return (LedgerResult.NotFound, false);
            if (system[0] ? !account.IsActive : account.Name is null) return (LedgerResult.InvalidData, false);   // a system account stays in use; any other needs a name
            await using var update = Command(transaction, "UPDATE gl_accounts SET name = @name, is_active = @active, updated_at = now(), updated_by = @actor WHERE tenant_id = @tenant AND id = @id RETURNING code",
                tenantId, ("id", NpgsqlDbType.Uuid, accountId), ("name", NpgsqlDbType.Text, account.Name), ("active", NpgsqlDbType.Boolean, account.IsActive), ("actor", NpgsqlDbType.Uuid, actorId.Value));
            var code = (string)(await update.ExecuteScalarAsync(cancellationToken))!;
            await AuditAsync(transaction, tenantId, actorId, "accounting.account_changed", code, cancellationToken);
            return (LedgerResult.Success, true);
        }, cancellationToken)).Result;

    public Task<decimal?> RateOnAsync(TenantId tenantId, DateOnly date, CancellationToken cancellationToken) =>
        ReadAsync(tenantId, async (transaction, company) =>
        {
            await using var read = Command(transaction, "SELECT trim_scale(exchange_rate_on(@tenant, @company, @day))", tenantId, ("company", NpgsqlDbType.Uuid, company), ("day", NpgsqlDbType.Date, date));
            return await read.ExecuteScalarAsync(cancellationToken) as decimal?;
        }, cancellationToken);

    public Task<IReadOnlyList<JournalDraftDto>> ListDraftsAsync(TenantId tenantId, CancellationToken cancellationToken) =>
        ReadAsync<IReadOnlyList<JournalDraftDto>>(tenantId, async (transaction, company) => await RowsAsync(Command(transaction, """
            SELECT d.id, d.entry_date, d.description, d.reference, d.lines::text, d.version, u.email, d.updated_at FROM journal_drafts d LEFT JOIN users u ON u.tenant_id = d.tenant_id AND u.id = d.created_by
            WHERE d.tenant_id = @tenant AND d.company_id = @company ORDER BY d.entry_date DESC, d.updated_at DESC LIMIT 200
            """, tenantId, ("company", NpgsqlDbType.Uuid, company)),
            r => new JournalDraftDto(r.GetGuid(0), r.GetFieldValue<DateOnly>(1), Text(r, 2), Text(r, 3), JsonSerializer.Deserialize<List<JournalDraftLine>>(r.GetString(4), Json)!, r.GetInt32(5), Text(r, 6), r.GetFieldValue<DateTimeOffset>(7)),
            cancellationToken), cancellationToken);

    // Every line stands on an account that a person may write on.
    private static async Task<bool> AccountsAreGoodAsync(NpgsqlTransaction transaction, TenantId tenantId, Guid company, string lines, CancellationToken cancellationToken)
    {
        await using var check = Command(transaction, """
            SELECT NOT EXISTS (SELECT 1 FROM jsonb_array_elements(@lines) l WHERE NOT EXISTS (
                SELECT 1 FROM gl_accounts a WHERE a.tenant_id = @tenant AND a.company_id = @company AND a.id = (l ->> 'accountId')::uuid
                  AND NOT a.is_group AND a.is_active AND a.manual_posting AND (a.currency IS NULL OR a.currency = l ->> 'currency')))
            """, tenantId, ("company", NpgsqlDbType.Uuid, company), ("lines", NpgsqlDbType.Jsonb, lines));
        return (bool)(await check.ExecuteScalarAsync(cancellationToken))!;
    }

    public Task<(LedgerResult Result, int Version)> SaveDraftAsync(TenantId tenantId, UserId actorId, SaveJournalDraftRequest draft, CancellationToken cancellationToken) =>
        WriteAsync<int>(tenantId, async (transaction, company) =>
        {
            var lines = JsonSerializer.Serialize(draft.Lines, Json);
            if (!await AccountsAreGoodAsync(transaction, tenantId, company, lines, cancellationToken)) return (LedgerResult.AccountNotAllowed, 0);
            (string, NpgsqlDbType, object?)[] values = [("company", NpgsqlDbType.Uuid, company), ("id", NpgsqlDbType.Uuid, draft.Id), ("day", NpgsqlDbType.Date, draft.Date), ("description", NpgsqlDbType.Text, draft.Description),
                ("reference", NpgsqlDbType.Text, draft.Reference), ("lines", NpgsqlDbType.Jsonb, lines), ("actor", NpgsqlDbType.Uuid, actorId.Value), ("version", NpgsqlDbType.Integer, draft.Version)];
            if (draft.Version is null)
            {
                await using var insert = Command(transaction, """
                    INSERT INTO journal_drafts (id, tenant_id, company_id, entry_date, description, reference, lines, created_by)
                    SELECT @id, @tenant, @company, @day, @description, @reference, @lines, @actor WHERE NOT EXISTS (SELECT 1 FROM journal_entries e WHERE e.tenant_id = @tenant AND e.draft_id = @id)
                    ON CONFLICT (id) DO NOTHING RETURNING version
                    """, tenantId, values);
                if (await insert.ExecuteScalarAsync(cancellationToken) is int first) return (LedgerResult.Success, first);
            }
            // The same new draft sent again (its answer was lost) writes over its first version; anything else needs the version that was read.
            await using var update = Command(transaction, """
                UPDATE journal_drafts SET entry_date = @day, description = @description, reference = @reference, lines = @lines, version = version + 1, updated_at = now()
                WHERE tenant_id = @tenant AND id = @id AND (version = @version OR (@version IS NULL AND version = 1 AND created_by = @actor)) RETURNING version
                """, tenantId, values);
            if (await update.ExecuteScalarAsync(cancellationToken) is int version) return (LedgerResult.Success, version);
            var exists = await RowsAsync(Command(transaction, "SELECT 1 FROM journal_drafts WHERE tenant_id = @tenant AND id = @id", tenantId, ("id", NpgsqlDbType.Uuid, draft.Id)), _ => true, cancellationToken);
            return (exists.Count > 0 ? LedgerResult.VersionConflict : LedgerResult.NotFound, 0);
        }, cancellationToken);

    public async Task<bool> DeleteDraftAsync(TenantId tenantId, UserId actorId, Guid draftId, CancellationToken cancellationToken) =>
        (await WriteAsync<bool>(tenantId, async (transaction, _) =>
        {
            await using var delete = Command(transaction, "DELETE FROM journal_drafts WHERE tenant_id = @tenant AND id = @id", tenantId, ("id", NpgsqlDbType.Uuid, draftId));
            if (await delete.ExecuteNonQueryAsync(cancellationToken) == 0) return (LedgerResult.NotFound, false);
            await AuditAsync(transaction, tenantId, actorId, "accounting.draft_deleted", draftId.ToString(), cancellationToken);
            return (LedgerResult.Success, true);
        }, cancellationToken)).Result == LedgerResult.Success;

    private static async Task<PostedJournalDto?> PostedAsync(NpgsqlTransaction transaction, TenantId tenantId, string column, Guid value, CancellationToken cancellationToken) =>
        (await RowsAsync(Command(transaction, $"SELECT id, number FROM journal_entries WHERE tenant_id = @tenant AND {column} = @value", tenantId, ("value", NpgsqlDbType.Uuid, value)),
            r => new PostedJournalDto(r.GetGuid(0), r.GetString(1)), cancellationToken)).SingleOrDefault();

    public Task<(LedgerResult Result, PostedJournalDto? Entry)> PostDraftAsync(TenantId tenantId, UserId actorId, Guid draftId, int version, CancellationToken cancellationToken) =>
        WriteAsync<PostedJournalDto>(tenantId, async (transaction, company) =>
        {
            // A second request waits here for the first one and then finds the draft gone and the entry made.
            var drafts = await RowsAsync(Command(transaction, "SELECT version, lines::text FROM journal_drafts WHERE tenant_id = @tenant AND id = @id FOR UPDATE", tenantId, ("id", NpgsqlDbType.Uuid, draftId)),
                r => (Version: r.GetInt32(0), Lines: r.GetString(1)), cancellationToken);
            if (drafts.Count == 0) return await PostedAsync(transaction, tenantId, "draft_id", draftId, cancellationToken) is { } before ? (LedgerResult.Success, before) : (LedgerResult.NotFound, null);
            if (drafts[0].Version != version) return (LedgerResult.VersionConflict, null);
            if (!await AccountsAreGoodAsync(transaction, tenantId, company, drafts[0].Lines, cancellationToken)) return (LedgerResult.AccountNotAllowed, null);
            await using (var post = Command(transaction, "SELECT post_journal(@tenant, company_id, 'manual', entry_date, description, reference, @actor, id, lines) FROM journal_drafts WHERE tenant_id = @tenant AND id = @id",
                tenantId, ("id", NpgsqlDbType.Uuid, draftId), ("actor", NpgsqlDbType.Uuid, actorId.Value)))
                await post.ExecuteNonQueryAsync(cancellationToken);
            await using (var delete = Command(transaction, "DELETE FROM journal_drafts WHERE tenant_id = @tenant AND id = @id", tenantId, ("id", NpgsqlDbType.Uuid, draftId))) await delete.ExecuteNonQueryAsync(cancellationToken);
            var entry = (await PostedAsync(transaction, tenantId, "draft_id", draftId, cancellationToken))!;
            await AuditAsync(transaction, tenantId, actorId, "accounting.entry_posted", entry.Number, cancellationToken);
            return (LedgerResult.Success, entry);
        }, cancellationToken);

    private const string EntrySelect = """
        SELECT e.id, e.seq, e.number, e.kind, e.entry_date, e.description, e.reference, e.total, u.email, e.created_at, e.reverses_id, o.number, r.id, r.number
        FROM journal_entries e
        LEFT JOIN users u ON u.tenant_id = e.tenant_id AND u.id = e.created_by
        LEFT JOIN journal_entries o ON o.tenant_id = e.tenant_id AND o.id = e.reverses_id
        LEFT JOIN journal_entries r ON r.tenant_id = e.tenant_id AND r.reverses_id = e.id
        """;
    private static JournalEntryDto ReadEntry(NpgsqlDataReader r) => new(r.GetGuid(0), r.GetInt64(1), r.GetString(2), r.GetString(3), r.GetFieldValue<DateOnly>(4), Text(r, 5), Text(r, 6), r.GetDecimal(7),
        Text(r, 8), r.GetFieldValue<DateTimeOffset>(9), Id(r, 10), Text(r, 11), Id(r, 12), Text(r, 13));

    public Task<IReadOnlyList<JournalEntryDto>> ListEntriesAsync(TenantId tenantId, JournalFilter filter, CancellationToken cancellationToken) =>
        ReadAsync<IReadOnlyList<JournalEntryDto>>(tenantId, async (transaction, company) => await RowsAsync(Command(transaction, $"""
            {EntrySelect}
            WHERE e.tenant_id = @tenant AND e.company_id = @company AND (@from IS NULL OR e.entry_date >= @from) AND (@to IS NULL OR e.entry_date <= @to)
              AND (@query IS NULL OR position(lower(@query) IN lower(concat_ws(' ', e.number, e.description, e.reference))) > 0)
              AND (@before IS NULL OR (e.entry_date, e.seq) < (SELECT b.entry_date, b.seq FROM journal_entries b WHERE b.tenant_id = @tenant AND b.seq = @before))
            ORDER BY e.entry_date DESC, e.seq DESC LIMIT @limit
            """, tenantId, ("company", NpgsqlDbType.Uuid, company), ("from", NpgsqlDbType.Date, filter.From), ("to", NpgsqlDbType.Date, filter.To), ("query", NpgsqlDbType.Text, filter.Query),
            ("before", NpgsqlDbType.Bigint, filter.Before), ("limit", NpgsqlDbType.Integer, filter.Limit)), ReadEntry, cancellationToken), cancellationToken);

    public Task<JournalDetailDto?> GetEntryAsync(TenantId tenantId, Guid entryId, CancellationToken cancellationToken) =>
        ReadAsync(tenantId, async (transaction, _) =>
        {
            var entry = (await RowsAsync(Command(transaction, $"{EntrySelect} WHERE e.tenant_id = @tenant AND e.id = @id", tenantId, ("id", NpgsqlDbType.Uuid, entryId)), ReadEntry, cancellationToken)).SingleOrDefault();
            if (entry is null) return null;
            var lines = await RowsAsync(Command(transaction, """
                SELECT l.line_no, l.account_id, a.code, a.name, a.system_key, l.debit, l.credit, l.currency, l.amount, trim_scale(l.rate), l.note
                FROM journal_lines l JOIN gl_accounts a ON a.tenant_id = l.tenant_id AND a.id = l.account_id WHERE l.tenant_id = @tenant AND l.entry_id = @id ORDER BY l.line_no
                """, tenantId, ("id", NpgsqlDbType.Uuid, entryId)),
                r => new JournalLineDto(r.GetInt32(0), r.GetGuid(1), r.GetString(2), Text(r, 3), Text(r, 4), r.GetDecimal(5), r.GetDecimal(6), r.GetString(7), r.GetDecimal(8), r.GetDecimal(9), Text(r, 10)), cancellationToken);
            return new JournalDetailDto(entry, lines);
        }, cancellationToken);

    public Task<(LedgerResult Result, PostedJournalDto? Entry)> ReverseAsync(TenantId tenantId, UserId actorId, Guid entryId, DateOnly date, string reason, CancellationToken cancellationToken) =>
        WriteAsync<PostedJournalDto>(tenantId, async (transaction, _) =>
        {
            var kind = (await RowsAsync(Command(transaction, "SELECT kind FROM journal_entries WHERE tenant_id = @tenant AND id = @id", tenantId, ("id", NpgsqlDbType.Uuid, entryId)), r => r.GetString(0), cancellationToken)).SingleOrDefault();
            if (kind is null) return (LedgerResult.NotFound, null);
            if (kind != "manual") return (LedgerResult.InvalidData, null);   // an entry the program wrote follows its own document
            await using (var reverse = Command(transaction, "SELECT reverse_journal(@tenant, @id, @day, @reason, @actor)", tenantId, ("id", NpgsqlDbType.Uuid, entryId), ("day", NpgsqlDbType.Date, date),
                ("reason", NpgsqlDbType.Text, reason), ("actor", NpgsqlDbType.Uuid, actorId.Value)))
                await reverse.ExecuteNonQueryAsync(cancellationToken);
            var entry = (await PostedAsync(transaction, tenantId, "reverses_id", entryId, cancellationToken))!;
            await AuditAsync(transaction, tenantId, actorId, "accounting.entry_reversed", entry.Number, cancellationToken);
            return (LedgerResult.Success, entry);
        }, cancellationToken);
}
