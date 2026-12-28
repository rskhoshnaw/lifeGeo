using LifeDrop.Application.Accounting;
using LifeDrop.Domain.Common;
using Npgsql;
using static LifeDrop.Infrastructure.Accounting.AccountingSql;

namespace LifeDrop.Infrastructure.Accounting;

// Cash boxes, bank accounts and transfers (migration 0105).
public sealed class PostgresTreasuryStore(NpgsqlDataSource dataSource) : ErpStore(dataSource), ITreasuryStore
{
    public Task<IReadOnlyList<MoneyAccountDto>> ListAccountsAsync(TenantId tenantId, CancellationToken cancellationToken) =>
        ReadAsync<IReadOnlyList<MoneyAccountDto>>(tenantId, async (transaction, company) => await RowsAsync(Command(transaction, """
            SELECT m.id, m.kind, m.name, m.institution, m.account_number, m.currency, m.gl_account_id, g.code, m.is_active, coalesce(s.own, 0), coalesce(s.base, 0)
            FROM money_accounts m JOIN gl_accounts g ON g.tenant_id = m.tenant_id AND g.id = m.gl_account_id
            LEFT JOIN LATERAL (SELECT sum(CASE WHEN l.debit > 0 THEN l.amount ELSE -l.amount END) AS own, sum(l.debit - l.credit) AS base FROM journal_lines l WHERE l.tenant_id = m.tenant_id AND l.account_id = m.gl_account_id) s ON true
            WHERE m.tenant_id = @tenant AND m.company_id = @company ORDER BY m.is_active DESC, g.code COLLATE "C"
            """, tenantId, P("company", company)),
            r => new MoneyAccountDto(r.GetGuid(0), r.GetString(1), r.GetString(2), Text(r, 3), Text(r, 4), r.GetString(5), r.GetGuid(6), r.GetString(7), r.GetBoolean(8), r.GetDecimal(9), r.GetDecimal(10)), cancellationToken), cancellationToken);

    public async Task<LedgerResult> CreateAccountAsync(TenantId tenantId, UserId actorId, CreateMoneyAccountRequest account, CancellationToken cancellationToken) =>
        (await WriteAsync<bool>(tenantId, async (transaction, company) =>
        {
            var made = await ScalarAsync(Command(transaction, "SELECT create_money_account(@tenant, @company, @id, @kind, @name, @institution, @number, @currency, @actor)", tenantId, P("company", company), P("id", account.Id), P("kind", account.Kind),
                P("name", account.Name), P("institution", account.Institution), P("number", account.AccountNumber), P("currency", account.Currency), P("actor", actorId.Value)), cancellationToken);
            if (made is true) await AuditAsync(transaction, tenantId, actorId, "accounting.money_account_created", account.Id.ToString(), cancellationToken);
            return (LedgerResult.Success, true);
        }, cancellationToken)).Result;

    public async Task<LedgerResult> UpdateAccountAsync(TenantId tenantId, UserId actorId, Guid accountId, UpdateMoneyAccountRequest account, CancellationToken cancellationToken) =>
        (await WriteAsync<bool>(tenantId, async (transaction, company) =>
        {
            var found = await ScalarAsync(Command(transaction, "UPDATE money_accounts SET name = @name, institution = @institution, account_number = @number, is_active = @active, updated_at = now() WHERE tenant_id = @tenant AND company_id = @company AND id = @id RETURNING id",
                tenantId, P("company", company), P("id", accountId), P("name", account.Name), P("institution", account.Institution), P("number", account.AccountNumber), P("active", account.IsActive)), cancellationToken);
            if (found is null) return (LedgerResult.NotFound, false);
            await AuditAsync(transaction, tenantId, actorId, "accounting.money_account_changed", accountId.ToString(), cancellationToken);
            return (LedgerResult.Success, true);
        }, cancellationToken)).Result;

    public Task<IReadOnlyList<MoneyDefaultDto>> ListDefaultsAsync(TenantId tenantId, CancellationToken cancellationToken) =>
        ReadAsync<IReadOnlyList<MoneyDefaultDto>>(tenantId, async (transaction, company) => await RowsAsync(Command(transaction,
            "SELECT method, currency, account_id FROM money_account_defaults WHERE tenant_id = @tenant AND company_id = @company ORDER BY method, currency", tenantId, P("company", company)),
            r => new MoneyDefaultDto(r.GetString(0), r.GetString(1), r.GetGuid(2)), cancellationToken), cancellationToken);

    public async Task<LedgerResult> SetDefaultAsync(TenantId tenantId, UserId actorId, SetMoneyDefaultRequest request, CancellationToken cancellationToken) =>
        (await WriteAsync<bool>(tenantId, async (transaction, company) =>
        {
            // FOR SHARE: the account cannot be put out of use at the same moment.
            if (request.AccountId is not null && await ScalarAsync(Command(transaction, "SELECT id FROM money_accounts WHERE tenant_id = @tenant AND company_id = @company AND id = @id AND currency = @currency AND is_active FOR SHARE",
                tenantId, P("company", company), P("id", request.AccountId), P("currency", request.Currency)), cancellationToken) is null) return (LedgerResult.InvalidData, false);
            await ScalarAsync(Command(transaction, request.AccountId is null
                ? "DELETE FROM money_account_defaults WHERE tenant_id = @tenant AND company_id = @company AND method = @method AND currency = @currency AND @id::uuid IS NULL"
                : "INSERT INTO money_account_defaults (tenant_id, company_id, method, currency, account_id) VALUES (@tenant, @company, @method, @currency, @id) ON CONFLICT (tenant_id, company_id, method, currency) DO UPDATE SET account_id = excluded.account_id",
                tenantId, P("company", company), P("method", request.Method), P("currency", request.Currency), P("id", request.AccountId)), cancellationToken);
            await AuditAsync(transaction, tenantId, actorId, "accounting.money_default_set", $"{request.Method}:{request.Currency}:{request.AccountId}", cancellationToken);
            return (LedgerResult.Success, true);
        }, cancellationToken)).Result;

    public Task<IReadOnlyList<MoneyTransferDto>> ListTransfersAsync(TenantId tenantId, long? before, int limit, CancellationToken cancellationToken) =>
        ReadAsync<IReadOnlyList<MoneyTransferDto>>(tenantId, async (transaction, company) => await RowsAsync(Command(transaction, """
            SELECT t.id, t.seq, t.number, t.transfer_date, f.name, f.currency, t.amount_out, o.name, o.currency, t.amount_in, t.note, t.entry_id, e.number, u.email, t.reverses_id, b.id
            FROM money_transfers t JOIN money_accounts f ON f.tenant_id = t.tenant_id AND f.id = t.from_account_id JOIN money_accounts o ON o.tenant_id = t.tenant_id AND o.id = t.to_account_id
            JOIN journal_entries e ON e.tenant_id = t.tenant_id AND e.id = t.entry_id LEFT JOIN users u ON u.tenant_id = t.tenant_id AND u.id = t.created_by
            LEFT JOIN money_transfers b ON b.tenant_id = t.tenant_id AND b.reverses_id = t.id
            WHERE t.tenant_id = @tenant AND t.company_id = @company AND (@before IS NULL OR t.seq < @before) ORDER BY t.seq DESC LIMIT @limit
            """, tenantId, P("company", company), P("before", before), P("limit", (long)limit)),
            r => new MoneyTransferDto(r.GetGuid(0), r.GetInt64(1), r.GetString(2), r.GetFieldValue<DateOnly>(3), r.GetString(4), r.GetString(5), r.GetDecimal(6), r.GetString(7), r.GetString(8), r.GetDecimal(9), Text(r, 10), r.GetGuid(11), r.GetString(12),
                Text(r, 13), Id(r, 14), Id(r, 15)), cancellationToken), cancellationToken);

    public async Task<LedgerResult> TransferAsync(TenantId tenantId, UserId actorId, MoneyTransferRequest transfer, CancellationToken cancellationToken) =>
        (await WriteAsync<bool>(tenantId, async (transaction, company) =>
        {
            await ScalarAsync(Command(transaction, "SELECT post_money_transfer(@tenant, @company, @id, @day, @from, @to, @out, @in, @note, @actor)", tenantId, P("company", company), P("id", transfer.Id), P("day", transfer.Date),
                P("from", transfer.FromAccountId), P("to", transfer.ToAccountId), P("out", transfer.AmountOut), P("in", transfer.AmountIn), P("note", transfer.Note), P("actor", actorId.Value)), cancellationToken);
            await AuditAsync(transaction, tenantId, actorId, "accounting.money_moved", transfer.Id.ToString(), cancellationToken);
            return (LedgerResult.Success, true);
        }, cancellationToken)).Result;

    public async Task<LedgerResult> ReverseTransferAsync(TenantId tenantId, UserId actorId, Guid transferId, ReverseTransferRequest request, CancellationToken cancellationToken) =>
        (await WriteAsync<bool>(tenantId, async (transaction, _) =>
        {
            var done = await ScalarAsync(Command(transaction, "SELECT reverse_money_transfer(@tenant, @id, @transfer, @day, @reason, @actor)", tenantId, P("id", request.Id), P("transfer", transferId), P("day", request.Date), P("reason", request.Reason),
                P("actor", actorId.Value)), cancellationToken);
            if (done is null) return (LedgerResult.NotFound, false);
            await AuditAsync(transaction, tenantId, actorId, "accounting.money_moved_back", transferId.ToString(), cancellationToken);
            return (LedgerResult.Success, true);
        }, cancellationToken)).Result;
}
