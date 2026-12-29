using LifeDrop.Application.Accounting;
using LifeDrop.Domain.Common;
using Npgsql;
using NpgsqlTypes;
using static LifeDrop.Infrastructure.Accounting.AccountingSql;

namespace LifeDrop.Infrastructure.Accounting;

// The ledger of an account, the trial balance and the state of the months (migrations 0103 and 0104). Everything is summed in the database with numeric.
public sealed class PostgresLedgerReportStore(NpgsqlDataSource dataSource) : ILedgerReportStore
{
    private async Task<T> InAsync<T>(TenantId tenantId, Func<NpgsqlTransaction, Guid, Task<T>> work, CancellationToken cancellationToken)
    {
        await using var connection = await dataSource.OpenConnectionAsync(cancellationToken);
        var (transaction, company) = await BeginAsync(connection, tenantId, cancellationToken);
        await using var _ = transaction;
        var value = await work(transaction, company);
        await transaction.CommitAsync(cancellationToken);
        return value;
    }

    // The account itself and, for a group, everything below it.
    private const string Below = """
        WITH RECURSIVE below AS (
            SELECT id FROM gl_accounts WHERE tenant_id = @tenant AND company_id = @company AND id = @account
            UNION ALL SELECT c.id FROM gl_accounts c JOIN below b ON c.parent_id = b.id WHERE c.tenant_id = @tenant
        )
        """;

    public Task<AccountLedgerDto?> GetLedgerAsync(TenantId tenantId, LedgerFilter filter, CancellationToken cancellationToken) => InAsync(tenantId, async (transaction, company) =>
    {
        (string, NpgsqlDbType, object?)[] values = [("company", NpgsqlDbType.Uuid, company), ("account", NpgsqlDbType.Uuid, filter.AccountId), ("from", NpgsqlDbType.Date, filter.From), ("to", NpgsqlDbType.Date, filter.To),
            ("after", NpgsqlDbType.Bigint, filter.After), ("limit", NpgsqlDbType.Integer, filter.Limit)];
        AccountLedgerDto ledger;
        await using (var read = Command(transaction, $"""
            {Below}
            SELECT a.id, a.code, a.name, a.system_key, a.type, a.parent_id, a.is_group, a.currency, a.manual_posting, a.is_active, s.opening, s.debit, s.credit, s.opening + s.debit - s.credit
            FROM gl_accounts a CROSS JOIN (
                SELECT coalesce(sum(l.debit - l.credit) FILTER (WHERE e.entry_date < @from), 0) AS opening, coalesce(sum(l.debit) FILTER (WHERE e.entry_date >= @from), 0) AS debit,
                       coalesce(sum(l.credit) FILTER (WHERE e.entry_date >= @from), 0) AS credit
                FROM journal_lines l JOIN journal_entries e ON e.tenant_id = l.tenant_id AND e.id = l.entry_id
                WHERE l.tenant_id = @tenant AND l.account_id IN (SELECT id FROM below) AND e.entry_date <= @to) s
            WHERE a.tenant_id = @tenant AND a.company_id = @company AND a.id = @account
            """, tenantId, values))
        await using (var r = await read.ExecuteReaderAsync(cancellationToken))
        {
            if (!await r.ReadAsync(cancellationToken)) return null;
            ledger = new AccountLedgerDto(new GlAccountDto(r.GetGuid(0), r.GetString(1), Text(r, 2), Text(r, 3), r.GetString(4), r.IsDBNull(5) ? null : r.GetGuid(5), r.GetBoolean(6), Text(r, 7), r.GetBoolean(8), r.GetBoolean(9)),
                r.GetDecimal(10), r.GetDecimal(11), r.GetDecimal(12), r.GetDecimal(13), []);
        }
        // The balance after every line is counted from the very first entry, so a page needs nothing from the page before it.
        var rows = new List<LedgerRowDto>();
        await using (var read = Command(transaction, $"""
            {Below}, x AS (
                SELECT l.id, e.id AS entry_id, e.number, e.kind, e.entry_date, e.description, l.note, l.account_id, l.debit, l.credit, l.currency, l.amount,
                       sum(l.debit - l.credit) OVER o AS balance, row_number() OVER o AS n
                FROM journal_lines l JOIN journal_entries e ON e.tenant_id = l.tenant_id AND e.id = l.entry_id
                WHERE l.tenant_id = @tenant AND l.account_id IN (SELECT id FROM below) AND e.entry_date <= @to
                WINDOW o AS (ORDER BY e.entry_date, e.seq, l.line_no ROWS UNBOUNDED PRECEDING))
            SELECT x.id, x.entry_id, x.number, x.kind, x.entry_date, x.description, x.note, a.code, a.name, a.system_key, x.debit, x.credit, x.currency, x.amount, x.balance
            FROM x JOIN gl_accounts a ON a.tenant_id = @tenant AND a.id = x.account_id
            WHERE x.entry_date >= @from AND (@after IS NULL OR x.n > (SELECT p.n FROM x p WHERE p.id = @after)) ORDER BY x.n LIMIT @limit
            """, tenantId, values))
        await using (var r = await read.ExecuteReaderAsync(cancellationToken))
            while (await r.ReadAsync(cancellationToken))
                rows.Add(new LedgerRowDto(r.GetInt64(0), r.GetGuid(1), r.GetString(2), r.GetString(3), r.GetFieldValue<DateOnly>(4), Text(r, 5), Text(r, 6), r.GetString(7), Text(r, 8), Text(r, 9),
                    r.GetDecimal(10), r.GetDecimal(11), r.GetString(12), r.GetDecimal(13), r.GetDecimal(14)));
        return ledger with { Rows = rows };
    }, cancellationToken);

    public Task<IReadOnlyList<TrialBalanceRowDto>> GetTrialBalanceAsync(TenantId tenantId, DateOnly from, DateOnly to, CancellationToken cancellationToken) => InAsync<IReadOnlyList<TrialBalanceRowDto>>(tenantId, async (transaction, company) =>
    {
        await using var read = Command(transaction, """
            SELECT a.id, a.code, a.name, a.system_key, a.type, s.opening, s.debit, s.credit, s.opening + s.debit - s.credit
            FROM (SELECT l.account_id, coalesce(sum(l.debit - l.credit) FILTER (WHERE e.entry_date < @from), 0) AS opening, coalesce(sum(l.debit) FILTER (WHERE e.entry_date >= @from), 0) AS debit,
                         coalesce(sum(l.credit) FILTER (WHERE e.entry_date >= @from), 0) AS credit
                  FROM journal_lines l JOIN journal_entries e ON e.tenant_id = l.tenant_id AND e.id = l.entry_id
                  WHERE l.tenant_id = @tenant AND l.company_id = @company AND e.entry_date <= @to GROUP BY l.account_id) s
            JOIN gl_accounts a ON a.tenant_id = @tenant AND a.id = s.account_id
            WHERE s.opening <> 0 OR s.debit <> 0 OR s.credit <> 0 ORDER BY a.code COLLATE "C"
            """, tenantId, ("company", NpgsqlDbType.Uuid, company), ("from", NpgsqlDbType.Date, from), ("to", NpgsqlDbType.Date, to));
        var rows = new List<TrialBalanceRowDto>();
        await using var r = await read.ExecuteReaderAsync(cancellationToken);
        while (await r.ReadAsync(cancellationToken)) rows.Add(new TrialBalanceRowDto(r.GetGuid(0), r.GetString(1), Text(r, 2), Text(r, 3), r.GetString(4), r.GetDecimal(5), r.GetDecimal(6), r.GetDecimal(7), r.GetDecimal(8)));
        return rows;
    }, cancellationToken);

    public Task<DateOnly?> PeriodEndAsync(TenantId tenantId, Guid periodId, CancellationToken cancellationToken) => InAsync(tenantId, async (transaction, company) =>
    {
        await using var read = Command(transaction, "SELECT ends_on FROM fiscal_periods WHERE tenant_id = @tenant AND company_id = @company AND id = @id", tenantId, ("company", NpgsqlDbType.Uuid, company), ("id", NpgsqlDbType.Uuid, periodId));
        await using var r = await read.ExecuteReaderAsync(cancellationToken);
        return await r.ReadAsync(cancellationToken) ? r.GetFieldValue<DateOnly>(0) : (DateOnly?)null;
    }, cancellationToken);

    public async Task<PeriodResult> SetPeriodAsync(TenantId tenantId, UserId actorId, Guid periodId, bool closed, string reason, CancellationToken cancellationToken)
    {
        try
        {
            return await InAsync(tenantId, async (transaction, _) =>
            {
                await using var set = Command(transaction, "SELECT set_period_status(@tenant, @id, @status, @reason, @actor)", tenantId, ("id", NpgsqlDbType.Uuid, periodId), ("status", NpgsqlDbType.Text, closed ? "closed" : "open"),
                    ("reason", NpgsqlDbType.Text, reason), ("actor", NpgsqlDbType.Uuid, actorId.Value));
                if (await set.ExecuteScalarAsync(cancellationToken) is not bool changed) return PeriodResult.NotFound;
                if (changed) await AuditAsync(transaction, tenantId, actorId, closed ? "accounting.period_closed" : "accounting.period_reopened", periodId.ToString(), cancellationToken);
                return PeriodResult.Success;
            }, cancellationToken);
        }
        catch (PostgresException error) when (error.SqlState == "LD106")
        {
            return PeriodResult.OutOfOrder;
        }
        catch (PostgresException error) when (error.SqlState == "LD104")
        {
            return PeriodResult.NoExchangeRate;   // dollars in the books and no rate to write them at
        }
    }

    public Task<IReadOnlyList<PeriodEventDto>> ListPeriodEventsAsync(TenantId tenantId, int year, CancellationToken cancellationToken) => InAsync<IReadOnlyList<PeriodEventDto>>(tenantId, async (transaction, company) =>
    {
        await using var read = Command(transaction, """
            SELECT v.id, p.year, p.month, v.action, v.reason, u.email, v.created_at
            FROM fiscal_period_events v JOIN fiscal_periods p ON p.tenant_id = v.tenant_id AND p.id = v.period_id LEFT JOIN users u ON u.tenant_id = v.tenant_id AND u.id = v.actor_id
            WHERE v.tenant_id = @tenant AND v.company_id = @company AND p.year = @year ORDER BY v.id DESC LIMIT 200
            """, tenantId, ("company", NpgsqlDbType.Uuid, company), ("year", NpgsqlDbType.Integer, year));
        var rows = new List<PeriodEventDto>();
        await using var r = await read.ExecuteReaderAsync(cancellationToken);
        while (await r.ReadAsync(cancellationToken)) rows.Add(new PeriodEventDto(r.GetInt64(0), r.GetInt32(1), r.GetInt32(2), r.GetString(3), r.GetString(4), Text(r, 5), r.GetFieldValue<DateTimeOffset>(6)));
        return rows;
    }, cancellationToken);
}
