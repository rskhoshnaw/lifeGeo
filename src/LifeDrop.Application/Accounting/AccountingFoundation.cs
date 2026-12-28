using LifeDrop.Application.Roles;
using LifeDrop.Application.Visits;
using LifeDrop.Domain.Common;

namespace LifeDrop.Application.Accounting;

// The foundation of the accounting (plan step 5.147, docs/ERP-DESIGN.md): the legal company, the exchange rate and the financial year.
public sealed record CompanyDto(string LegalName, string? Phone, string? City, string? Address, string? TaxNumber, string BaseCurrency);
public sealed record SaveCompanyRequest(string? LegalName, string? Phone = null, string? City = null, string? Address = null, string? TaxNumber = null);

// PostingEnabled: whether documents write journal entries by themselves; off until the owner starts the accounting. CurrentRate: null until a rate was typed.
public sealed record AccountingSettingsDto(CompanyDto Company, bool PostingEnabled, DateOnly? StartDate, bool TaxEnabled, ExchangeRateDto? CurrentRate, IReadOnlyList<int> Years);

// Rate = dinars for ONE dollar, valid from Date until the next one.
public sealed record ExchangeRateDto(long Id, DateOnly Date, decimal Rate, string? Note, string? CreatedBy, DateTimeOffset CreatedAt);
public sealed record AddExchangeRateRequest(DateOnly Date, decimal Rate, string? Note = null);

public sealed record FiscalPeriodDto(Guid Id, int Year, int Month, DateOnly StartsOn, DateOnly EndsOn, string Status);
public sealed record CreateFiscalYearRequest(int Year);

public enum AccountingResult { Success, Forbidden, NotFound, InvalidData, Conflict }

public interface IAccountingFoundationStore
{
    Task<AccountingSettingsDto> GetSettingsAsync(TenantId tenantId, DateOnly today, CancellationToken cancellationToken);
    Task SaveCompanyAsync(TenantId tenantId, UserId actorId, SaveCompanyRequest company, CancellationToken cancellationToken);
    // Newest first: by day, then by the order they were typed. before = the id of the last row already read.
    Task<IReadOnlyList<ExchangeRateDto>> ListRatesAsync(TenantId tenantId, long? before, int limit, CancellationToken cancellationToken);
    Task<long> AddRateAsync(TenantId tenantId, UserId actorId, AddExchangeRateRequest rate, CancellationToken cancellationToken);
    Task<IReadOnlyList<FiscalPeriodDto>> ListPeriodsAsync(TenantId tenantId, int year, CancellationToken cancellationToken);
    // The twelve open months of the year; a year that exists is left as it is.
    Task CreateYearAsync(TenantId tenantId, UserId actorId, int year, CancellationToken cancellationToken);
}

public sealed class AccountingFoundation(IAccountingFoundationStore store, IPermissionStore permissions, TimeProvider clock)
{
    // One dollar has never been outside this range since 2004. It catches the usual slip: the market says "100 dollars = 131,000", the program wants the price of one.
    public const decimal MinRate = 100m;
    public const decimal MaxRate = 10_000m;
    public const int FirstYear = 2020;
    public const int MaxLimit = 200;

    // Whoever manages may read too. The books belong to the whole company, so a role that reaches only a region or its own records gets nothing.
    private async Task<bool> MayAsync(TenantId tenantId, UserId actorId, bool manage, CancellationToken cancellationToken)
    {
        if (tenantId.IsEmpty || actorId.IsEmpty) return false;
        if (await permissions.GetAccessScopeAsync(tenantId, actorId, PermissionKeys.FinanceManage, cancellationToken) is { Scope: DataScope.Tenant }) return true;
        return !manage && await permissions.GetAccessScopeAsync(tenantId, actorId, PermissionKeys.FinanceRead, cancellationToken) is { Scope: DataScope.Tenant };
    }

    public async Task<(AccountingResult Result, AccountingSettingsDto? Settings)> GetSettingsAsync(TenantId tenantId, UserId actorId, CancellationToken cancellationToken) =>
        await MayAsync(tenantId, actorId, manage: false, cancellationToken)
            ? (AccountingResult.Success, await store.GetSettingsAsync(tenantId, IraqCalendar.Today(clock), cancellationToken))
            : (AccountingResult.Forbidden, null);

    public async Task<AccountingResult> SaveCompanyAsync(TenantId tenantId, UserId actorId, SaveCompanyRequest? request, CancellationToken cancellationToken)
    {
        if (!await MayAsync(tenantId, actorId, manage: true, cancellationToken)) return AccountingResult.Forbidden;
        if (request is null) return AccountingResult.InvalidData;
        var clean = new SaveCompanyRequest(Clean(request.LegalName), Clean(request.Phone), Clean(request.City), Clean(request.Address), Clean(request.TaxNumber));
        if (clean.LegalName is null || clean.LegalName.Length > 200 || clean.Phone?.Length > 60 || clean.City?.Length > 80 || clean.Address?.Length > 200 || clean.TaxNumber?.Length > 60)
            return AccountingResult.InvalidData;
        await store.SaveCompanyAsync(tenantId, actorId, clean, cancellationToken);
        return AccountingResult.Success;
    }

    public async Task<(AccountingResult Result, IReadOnlyList<ExchangeRateDto> Rows)> ListRatesAsync(TenantId tenantId, UserId actorId, long? before, int? limit, CancellationToken cancellationToken)
    {
        if (!await MayAsync(tenantId, actorId, manage: false, cancellationToken)) return (AccountingResult.Forbidden, []);
        if (limit is < 1 or > MaxLimit || before is < 1) return (AccountingResult.InvalidData, []);
        return (AccountingResult.Success, await store.ListRatesAsync(tenantId, before, limit ?? 50, cancellationToken));
    }

    public async Task<(AccountingResult Result, long Id)> AddRateAsync(TenantId tenantId, UserId actorId, AddExchangeRateRequest? request, CancellationToken cancellationToken)
    {
        if (!await MayAsync(tenantId, actorId, manage: true, cancellationToken)) return (AccountingResult.Forbidden, 0);
        if (request is null || request.Rate is < MinRate or > MaxRate || decimal.Round(request.Rate, 4) != request.Rate ||
            request.Date > IraqCalendar.Today(clock) || request.Date.Year < FirstYear || Clean(request.Note)?.Length > 200)
            return (AccountingResult.InvalidData, 0);
        return (AccountingResult.Success, await store.AddRateAsync(tenantId, actorId, request with { Note = Clean(request.Note) }, cancellationToken));
    }

    public async Task<(AccountingResult Result, IReadOnlyList<FiscalPeriodDto> Rows)> ListPeriodsAsync(TenantId tenantId, UserId actorId, int year, CancellationToken cancellationToken)
    {
        if (!await MayAsync(tenantId, actorId, manage: false, cancellationToken)) return (AccountingResult.Forbidden, []);
        if (year is < FirstYear or > 2200) return (AccountingResult.InvalidData, []);
        return (AccountingResult.Success, await store.ListPeriodsAsync(tenantId, year, cancellationToken));
    }

    // From the first year the system can hold up to next year.
    public async Task<AccountingResult> CreateYearAsync(TenantId tenantId, UserId actorId, CreateFiscalYearRequest? request, CancellationToken cancellationToken)
    {
        if (!await MayAsync(tenantId, actorId, manage: true, cancellationToken)) return AccountingResult.Forbidden;
        if (request is null || request.Year < FirstYear || request.Year > IraqCalendar.Today(clock).Year + 1) return AccountingResult.InvalidData;
        await store.CreateYearAsync(tenantId, actorId, request.Year, cancellationToken);
        return AccountingResult.Success;
    }

    private static string? Clean(string? text) => string.IsNullOrWhiteSpace(text) ? null : text.Trim();
}
