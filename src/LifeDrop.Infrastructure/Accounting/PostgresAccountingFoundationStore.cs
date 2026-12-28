using LifeDrop.Application.Accounting;
using LifeDrop.Domain.Common;
using Npgsql;
using NpgsqlTypes;

namespace LifeDrop.Infrastructure.Accounting;

// The company, the exchange rates and the financial years (migration 0102). Every write leaves its audit row in the same transaction.
public sealed class PostgresAccountingFoundationStore(NpgsqlDataSource dataSource) : IAccountingFoundationStore
{
    private static NpgsqlCommand Command(NpgsqlTransaction transaction, string sql, TenantId tenantId, params (string Name, NpgsqlDbType Type, object? Value)[] values)
    {
        var command = new NpgsqlCommand(sql, transaction.Connection, transaction);
        command.Parameters.Add(new NpgsqlParameter("tenant", NpgsqlDbType.Uuid) { Value = tenantId.Value });
        foreach (var (name, type, value) in values) command.Parameters.Add(new NpgsqlParameter(name, type) { Value = value ?? DBNull.Value });
        return command;
    }

    private static async Task<(NpgsqlTransaction Transaction, Guid Company)> BeginAsync(NpgsqlConnection connection, TenantId tenantId, CancellationToken cancellationToken)
    {
        var transaction = await connection.BeginTransactionAsync(cancellationToken);
        await using (var set = Command(transaction, "SELECT set_config('app.current_tenant', @tenant::text, true)", tenantId)) await set.ExecuteNonQueryAsync(cancellationToken);
        await using var company = Command(transaction, "SELECT default_company(@tenant)", tenantId);
        return (transaction, (Guid)(await company.ExecuteScalarAsync(cancellationToken))!);
    }

    private static async Task AuditAsync(NpgsqlTransaction transaction, TenantId tenantId, UserId actorId, string action, string entity, CancellationToken cancellationToken)
    {
        await using var audit = Command(transaction, "INSERT INTO audit_logs (id, tenant_id, actor_id, action, entity_id, occurred_at) VALUES (gen_random_uuid(), @tenant, @actor, @action, @entity, now())",
            tenantId, ("actor", NpgsqlDbType.Uuid, actorId.Value), ("action", NpgsqlDbType.Text, action), ("entity", NpgsqlDbType.Text, entity));
        await audit.ExecuteNonQueryAsync(cancellationToken);
    }

    private static string? Text(NpgsqlDataReader reader, int column) => reader.IsDBNull(column) ? null : reader.GetString(column);

    // trim_scale: a rate typed as 1310.5 comes back as 1310.5, not 1310.50000000.
    private const string RateColumns = "r.id, r.rate_date, trim_scale(r.rate), r.note, u.email, r.created_at FROM exchange_rates r LEFT JOIN users u ON u.tenant_id = r.tenant_id AND u.id = r.created_by";
    private static ExchangeRateDto ReadRate(NpgsqlDataReader reader) =>
        new(reader.GetInt64(0), reader.GetFieldValue<DateOnly>(1), reader.GetDecimal(2), Text(reader, 3), Text(reader, 4), reader.GetFieldValue<DateTimeOffset>(5));

    public async Task<AccountingSettingsDto> GetSettingsAsync(TenantId tenantId, DateOnly today, CancellationToken cancellationToken)
    {
        await using var connection = await dataSource.OpenConnectionAsync(cancellationToken);
        var (transaction, company) = await BeginAsync(connection, tenantId, cancellationToken);
        await using var _ = transaction;
        CompanyDto dto;
        bool posting, tax;
        DateOnly? start;
        await using (var read = Command(transaction, """
            SELECT c.legal_name, c.phone, c.city, c.address, c.tax_number, c.base_currency, s.posting_enabled, s.start_date, s.tax_enabled
            FROM companies c JOIN accounting_settings s ON s.tenant_id = c.tenant_id AND s.company_id = c.id WHERE c.tenant_id = @tenant AND c.id = @company
            """, tenantId, ("company", NpgsqlDbType.Uuid, company)))
        await using (var reader = await read.ExecuteReaderAsync(cancellationToken))
        {
            await reader.ReadAsync(cancellationToken);
            dto = new CompanyDto(reader.GetString(0), Text(reader, 1), Text(reader, 2), Text(reader, 3), Text(reader, 4), reader.GetString(5));
            (posting, start, tax) = (reader.GetBoolean(6), reader.IsDBNull(7) ? null : reader.GetFieldValue<DateOnly>(7), reader.GetBoolean(8));
        }
        ExchangeRateDto? rate;
        await using (var read = Command(transaction, $"SELECT {RateColumns} WHERE r.tenant_id = @tenant AND r.company_id = @company AND r.rate_date <= @today ORDER BY r.rate_date DESC, r.id DESC LIMIT 1",
            tenantId, ("company", NpgsqlDbType.Uuid, company), ("today", NpgsqlDbType.Date, today)))
        await using (var reader = await read.ExecuteReaderAsync(cancellationToken))
            rate = await reader.ReadAsync(cancellationToken) ? ReadRate(reader) : null;
        var years = new List<int>();
        await using (var read = Command(transaction, "SELECT DISTINCT year FROM fiscal_periods WHERE tenant_id = @tenant AND company_id = @company ORDER BY year DESC", tenantId, ("company", NpgsqlDbType.Uuid, company)))
        await using (var reader = await read.ExecuteReaderAsync(cancellationToken))
            while (await reader.ReadAsync(cancellationToken)) years.Add(reader.GetInt32(0));
        await transaction.CommitAsync(cancellationToken);   // the company row may have been made just now
        return new AccountingSettingsDto(dto, posting, start, tax, rate, years);
    }

    public async Task SaveCompanyAsync(TenantId tenantId, UserId actorId, SaveCompanyRequest company, CancellationToken cancellationToken)
    {
        await using var connection = await dataSource.OpenConnectionAsync(cancellationToken);
        var (transaction, id) = await BeginAsync(connection, tenantId, cancellationToken);
        await using var _ = transaction;
        await using (var update = Command(transaction, """
            UPDATE companies SET legal_name = @name, phone = @phone, city = @city, address = @address, tax_number = @tax, updated_at = now(), updated_by = @actor WHERE tenant_id = @tenant AND id = @id
            """, tenantId, ("id", NpgsqlDbType.Uuid, id), ("actor", NpgsqlDbType.Uuid, actorId.Value), ("name", NpgsqlDbType.Text, company.LegalName), ("phone", NpgsqlDbType.Text, company.Phone),
            ("city", NpgsqlDbType.Text, company.City), ("address", NpgsqlDbType.Text, company.Address), ("tax", NpgsqlDbType.Text, company.TaxNumber)))
            await update.ExecuteNonQueryAsync(cancellationToken);
        await AuditAsync(transaction, tenantId, actorId, "accounting.company_changed", id.ToString(), cancellationToken);
        await transaction.CommitAsync(cancellationToken);
    }

    public async Task<IReadOnlyList<ExchangeRateDto>> ListRatesAsync(TenantId tenantId, long? before, int limit, CancellationToken cancellationToken)
    {
        await using var connection = await dataSource.OpenConnectionAsync(cancellationToken);
        var (transaction, company) = await BeginAsync(connection, tenantId, cancellationToken);
        await using var _ = transaction;
        var rows = new List<ExchangeRateDto>();
        await using (var read = Command(transaction, $"""
            SELECT {RateColumns} WHERE r.tenant_id = @tenant AND r.company_id = @company
              AND (@before IS NULL OR (r.rate_date, r.id) < (SELECT b.rate_date, b.id FROM exchange_rates b WHERE b.tenant_id = @tenant AND b.id = @before))
            ORDER BY r.rate_date DESC, r.id DESC LIMIT @limit
            """, tenantId, ("company", NpgsqlDbType.Uuid, company), ("before", NpgsqlDbType.Bigint, before), ("limit", NpgsqlDbType.Integer, limit)))
        await using (var reader = await read.ExecuteReaderAsync(cancellationToken))
            while (await reader.ReadAsync(cancellationToken)) rows.Add(ReadRate(reader));
        await transaction.CommitAsync(cancellationToken);
        return rows;
    }

    public async Task<long> AddRateAsync(TenantId tenantId, UserId actorId, AddExchangeRateRequest rate, CancellationToken cancellationToken)
    {
        await using var connection = await dataSource.OpenConnectionAsync(cancellationToken);
        var (transaction, company) = await BeginAsync(connection, tenantId, cancellationToken);
        await using var _ = transaction;
        long id;
        await using (var insert = Command(transaction, "INSERT INTO exchange_rates (tenant_id, company_id, rate_date, rate, note, created_by) VALUES (@tenant, @company, @day, @rate, @note, @actor) RETURNING id",
            tenantId, ("company", NpgsqlDbType.Uuid, company), ("day", NpgsqlDbType.Date, rate.Date), ("rate", NpgsqlDbType.Numeric, rate.Rate), ("note", NpgsqlDbType.Text, rate.Note), ("actor", NpgsqlDbType.Uuid, actorId.Value)))
            id = (long)(await insert.ExecuteScalarAsync(cancellationToken))!;
        await AuditAsync(transaction, tenantId, actorId, "accounting.rate_added", $"{rate.Date:yyyy-MM-dd}:{rate.Rate.ToString(System.Globalization.CultureInfo.InvariantCulture)}", cancellationToken);
        await transaction.CommitAsync(cancellationToken);
        return id;
    }

    public async Task<IReadOnlyList<FiscalPeriodDto>> ListPeriodsAsync(TenantId tenantId, int year, CancellationToken cancellationToken)
    {
        await using var connection = await dataSource.OpenConnectionAsync(cancellationToken);
        var (transaction, company) = await BeginAsync(connection, tenantId, cancellationToken);
        await using var _ = transaction;
        var rows = new List<FiscalPeriodDto>();
        await using (var read = Command(transaction, "SELECT id, year, month, starts_on, ends_on, status FROM fiscal_periods WHERE tenant_id = @tenant AND company_id = @company AND year = @year ORDER BY month",
            tenantId, ("company", NpgsqlDbType.Uuid, company), ("year", NpgsqlDbType.Integer, year)))
        await using (var reader = await read.ExecuteReaderAsync(cancellationToken))
            while (await reader.ReadAsync(cancellationToken))
                rows.Add(new FiscalPeriodDto(reader.GetGuid(0), reader.GetInt32(1), reader.GetInt32(2), reader.GetFieldValue<DateOnly>(3), reader.GetFieldValue<DateOnly>(4), reader.GetString(5)));
        await transaction.CommitAsync(cancellationToken);
        return rows;
    }

    public async Task CreateYearAsync(TenantId tenantId, UserId actorId, int year, CancellationToken cancellationToken)
    {
        await using var connection = await dataSource.OpenConnectionAsync(cancellationToken);
        var (transaction, company) = await BeginAsync(connection, tenantId, cancellationToken);
        await using var _ = transaction;
        int made;
        await using (var insert = Command(transaction, """
            INSERT INTO fiscal_periods (tenant_id, company_id, year, month, starts_on, ends_on)
            SELECT @tenant, @company, @year, m, make_date(@year, m, 1), (make_date(@year, m, 1) + interval '1 month' - interval '1 day')::date FROM generate_series(1, 12) m
            ON CONFLICT (tenant_id, company_id, year, month) DO NOTHING
            """, tenantId, ("company", NpgsqlDbType.Uuid, company), ("year", NpgsqlDbType.Integer, year)))
            made = await insert.ExecuteNonQueryAsync(cancellationToken);
        if (made > 0) await AuditAsync(transaction, tenantId, actorId, "accounting.year_created", year.ToString(System.Globalization.CultureInfo.InvariantCulture), cancellationToken);
        await transaction.CommitAsync(cancellationToken);
    }
}
