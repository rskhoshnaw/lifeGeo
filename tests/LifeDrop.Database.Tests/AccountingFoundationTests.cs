using LifeDrop.Application.Accounting;
using LifeDrop.Domain.Common;
using LifeDrop.Infrastructure.Accounting;
using LifeDrop.Infrastructure.Roles;
using Npgsql;
using Xunit;

namespace LifeDrop.Database.Tests;

// Plan step 5.147: the company, the exchange rate, the financial year and who may reach them, against the real schema.
public class AccountingFoundationTests
{
    // 22:30 UTC on 31 December 2026 is already 1 January 2027 in Baghdad.
    private sealed class Clock(DateTimeOffset now) : TimeProvider { public override DateTimeOffset GetUtcNow() => now; }
    private static readonly DateTimeOffset December = new(2026, 12, 28, 9, 0, 0, TimeSpan.Zero);

    private static AccountingFoundation Service(MigratedSchema db, DateTimeOffset now) =>
        new(new PostgresAccountingFoundationStore(db.Source), new PostgresPermissionStore(db.Source), new Clock(now));

    private sealed record Company(TenantId Id, UserId Finance, UserId Manager, UserId Sales);

    private static async Task<Company> AddCompanyAsync(MigratedSchema db, string code)
    {
        Guid tenant = Guid.NewGuid(), finance = Guid.NewGuid(), manager = Guid.NewGuid(), sales = Guid.NewGuid();
        await db.SqlAsync(tenant, $"""
            INSERT INTO tenants (id, name, code) VALUES ('{tenant}', 'Company {code}', '{code}');
            INSERT INTO users (id, tenant_id, email) VALUES ('{finance}', '{tenant}', 'finance@{code}.test'), ('{manager}', '{tenant}', 'manager@{code}.test'), ('{sales}', '{tenant}', 'sales@{code}.test');
            SELECT seed_default_roles('{tenant}');
            INSERT INTO user_roles (tenant_id, user_id, role_id)
            SELECT '{tenant}', u.id, r.id FROM (VALUES ('{finance}'::uuid, 'FinanceManager'), ('{manager}'::uuid, 'CompanyManager'), ('{sales}'::uuid, 'SalesManager')) u(id, role) JOIN roles r ON r.tenant_id = '{tenant}' AND r.name = u.role;
            """);
        return new Company(new TenantId(tenant), new UserId(finance), new UserId(manager), new UserId(sales));
    }

    [Fact]
    public async Task Foundation_FinanceManagerSetsCompanyRateAndYear_OthersReadOrAreRefused()
    {
        await using var db = await MigratedSchema.CreateAsync();
        var a = await AddCompanyAsync(db, "a");
        var b = await AddCompanyAsync(db, "b");
        var service = Service(db, December);
        var none = CancellationToken.None;

        // A company made after the migration starts with its own name, dinars, everything off and no rate made up.
        var (ok, start) = await service.GetSettingsAsync(a.Id, a.Finance, none);
        Assert.Equal(AccountingResult.Success, ok);
        Assert.Equal(new CompanyDto("Company a", null, null, null, null, "IQD"), start!.Company);
        Assert.False(start.PostingEnabled);
        Assert.False(start.TaxEnabled);
        Assert.Null(start.CurrentRate);
        Assert.Empty(start.Years);

        // The company manager reads and changes nothing; the sales manager sees nothing at all.
        Assert.Equal(AccountingResult.Success, (await service.GetSettingsAsync(a.Id, a.Manager, none)).Result);
        Assert.Equal(AccountingResult.Forbidden, await service.SaveCompanyAsync(a.Id, a.Manager, new SaveCompanyRequest("X"), none));
        Assert.Equal(AccountingResult.Forbidden, (await service.AddRateAsync(a.Id, a.Manager, new AddExchangeRateRequest(new DateOnly(2026, 12, 28), 1500), none)).Result);
        Assert.Equal(AccountingResult.Forbidden, await service.CreateYearAsync(a.Id, a.Manager, new CreateFiscalYearRequest(2027), none));
        Assert.Equal(AccountingResult.Forbidden, (await service.GetSettingsAsync(a.Id, a.Sales, none)).Result);
        Assert.Equal(AccountingResult.Forbidden, (await service.ListRatesAsync(a.Id, a.Sales, null, null, none)).Result);
        Assert.Equal(AccountingResult.Forbidden, (await service.ListPeriodsAsync(a.Id, a.Sales, 2027, none)).Result);
        // A user of one company with the token of another gets nothing.
        Assert.Equal(AccountingResult.Forbidden, (await service.GetSettingsAsync(b.Id, a.Finance, none)).Result);

        Assert.Equal(AccountingResult.InvalidData, await service.SaveCompanyAsync(a.Id, a.Finance, new SaveCompanyRequest("  "), none));
        Assert.Equal(AccountingResult.Success, await service.SaveCompanyAsync(a.Id, a.Finance, new SaveCompanyRequest(" Sample Pharma Ltd ", "0750 000 0000", "Erbil", "", "T-1"), none));

        async Task<AccountingResult> Rate(int year, int month, int day, decimal rate) => (await service.AddRateAsync(a.Id, a.Finance, new AddExchangeRateRequest(new DateOnly(year, month, day), rate), none)).Result;
        Assert.Equal(AccountingResult.Success, await Rate(2026, 12, 20, 1500));
        Assert.Equal(AccountingResult.Success, await Rate(2026, 12, 28, 1510.5m));
        Assert.Equal(AccountingResult.Success, await Rate(2026, 12, 28, 1512));       // a correction of the same day: the last one counts, the first one stays
        Assert.Equal(AccountingResult.Success, await Rate(2026, 12, 1, 1490));        // typed later for an earlier day: today's rate does not move
        Assert.Equal(AccountingResult.InvalidData, await Rate(2026, 12, 29, 1500));   // not a day to come
        Assert.Equal(AccountingResult.InvalidData, await Rate(2026, 12, 28, 151200)); // the price of 100 dollars
        Assert.Equal(AccountingResult.InvalidData, await Rate(2026, 12, 28, 0));

        var (_, settings) = await service.GetSettingsAsync(a.Id, a.Manager, none);
        Assert.Equal(new CompanyDto("Sample Pharma Ltd", "0750 000 0000", "Erbil", null, "T-1", "IQD"), settings!.Company);
        Assert.Equal((new DateOnly(2026, 12, 28), 1512m, "finance@a.test"), (settings.CurrentRate!.Date, settings.CurrentRate.Rate, settings.CurrentRate.CreatedBy));
        var (_, first) = await service.ListRatesAsync(a.Id, a.Finance, null, 2, none);
        var (_, rest) = await service.ListRatesAsync(a.Id, a.Finance, first[^1].Id, 2, none);
        Assert.Equal([1512m, 1510.5m, 1500m, 1490m], first.Concat(rest).Select(r => r.Rate));
        var company = await db.SqlAsync(a.Id.Value, "SELECT id FROM companies");
        async Task<object?> On(string day) => await db.SqlAsync(a.Id.Value, $"SELECT exchange_rate_on('{a.Id.Value}', '{company}', '{day}')");
        Assert.Equal(1500m, await On("2026-12-27"));
        Assert.Equal(DBNull.Value, await On("2026-11-30"));

        // Two people make the same year at once: twelve months, one audit row.
        var made = await Task.WhenAll(service.CreateYearAsync(a.Id, a.Finance, new CreateFiscalYearRequest(2027), none), service.CreateYearAsync(a.Id, a.Finance, new CreateFiscalYearRequest(2027), none));
        Assert.All(made, r => Assert.Equal(AccountingResult.Success, r));
        var (_, months) = await service.ListPeriodsAsync(a.Id, a.Manager, 2027, none);
        Assert.Equal(Enumerable.Range(1, 12), months.Select(m => m.Month));
        Assert.Equal((new DateOnly(2027, 2, 1), new DateOnly(2027, 2, 28), "open"), (months[1].StartsOn, months[1].EndsOn, months[1].Status));
        Assert.Equal(1L, await db.SqlAsync(a.Id.Value, "SELECT count(*) FROM audit_logs WHERE action = 'accounting.year_created'"));
        Assert.Equal(4L, await db.SqlAsync(a.Id.Value, "SELECT count(*) FROM audit_logs WHERE action = 'accounting.rate_added'"));
        Assert.Equal(AccountingResult.InvalidData, await service.CreateYearAsync(a.Id, a.Finance, new CreateFiscalYearRequest(2028), none));
        // On New Year's night Baghdad is already in 2027, so 2028 is "next year".
        Assert.Equal(AccountingResult.Success, await Service(db, new DateTimeOffset(2026, 12, 31, 22, 30, 0, TimeSpan.Zero)).CreateYearAsync(a.Id, a.Finance, new CreateFiscalYearRequest(2028), none));

        // The other company sees none of it, and row-level security hides every table from it.
        var (_, other) = await service.GetSettingsAsync(b.Id, b.Finance, none);
        Assert.Equal("Company b", other!.Company.LegalName);
        Assert.Null(other.CurrentRate);
        Assert.Empty(other.Years);
        foreach (var table in new[] { "companies", "accounting_settings", "exchange_rates", "fiscal_periods" })
        {
            Assert.NotEqual(0L, await db.SqlAsync(a.Id.Value, $"SELECT count(*) FROM {table}"));
            Assert.Equal(0L, await db.SqlAsync(b.Id.Value, $"SELECT count(*) FROM {table} WHERE tenant_id = '{a.Id.Value}'"));
            Assert.Equal(0L, await db.SqlAsync(null, $"SELECT count(*) FROM {table}"));
        }
        // A row of one company cannot point at the company of another.
        var foreign = await Assert.ThrowsAsync<PostgresException>(() => db.SqlAsync(b.Id.Value, $"INSERT INTO exchange_rates (tenant_id, company_id, rate_date, rate, created_by) VALUES ('{b.Id.Value}', '{company}', '2026-12-01', 1500, '{b.Finance.Value}')"));
        Assert.Equal(PostgresErrorCodes.ForeignKeyViolation, foreign.SqlState);

        // A rate is history: the database itself refuses to change or remove it. The postings cannot be on without a first day.
        foreach (var sql in new[] { "UPDATE exchange_rates SET rate = 1", "DELETE FROM exchange_rates" })
            Assert.Equal(PostgresErrorCodes.RestrictViolation, (await Assert.ThrowsAsync<PostgresException>(() => db.SqlAsync(a.Id.Value, sql))).SqlState);
        Assert.Equal(PostgresErrorCodes.CheckViolation, (await Assert.ThrowsAsync<PostgresException>(() => db.SqlAsync(a.Id.Value, "UPDATE accounting_settings SET posting_enabled = true"))).SqlState);
    }

    [Fact]
    public async Task Foundation_MigrationGivesExistingCompaniesTheirRowAndOnlyTheNewPermissions()
    {
        await using var db = await MigratedSchema.CreateAsync("0101");
        var a = await AddCompanyAsync(db, "a");
        // The owner had taken one permission away and made a role of his own: neither is touched.
        await db.SqlAsync(a.Id.Value, $"""
            DELETE FROM role_permissions WHERE permission_key = 'orders.finalize';
            INSERT INTO roles (id, tenant_id, name) VALUES (gen_random_uuid(), '{a.Id.Value}', 'Helper');
            """);
        const string Keys = "SELECT string_agg(r.name || ':' || p.permission_key, ',' ORDER BY r.name COLLATE \"C\", p.permission_key COLLATE \"C\") FROM role_permissions p JOIN roles r ON r.id = p.role_id";
        var before = ((string)(await db.SqlAsync(a.Id.Value, Keys))!).Split(',');

        await db.MigrateAsync("0101");

        var after = ((string)(await db.SqlAsync(a.Id.Value, Keys))!).Split(',');
        Assert.Equal(["CompanyManager:finance.read", "FinanceManager:finance.manage", "FinanceManager:finance.read"], after.Except(before));
        Assert.Empty(before.Except(after));
        Assert.Equal("Company a", await db.SqlAsync(a.Id.Value, "SELECT legal_name FROM companies WHERE is_default"));
        Assert.Equal(false, await db.SqlAsync(a.Id.Value, "SELECT posting_enabled FROM accounting_settings"));
    }
}
