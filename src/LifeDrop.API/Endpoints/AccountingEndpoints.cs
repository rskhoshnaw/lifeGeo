using System.IdentityModel.Tokens.Jwt;
using LifeDrop.Application.Accounting;
using LifeDrop.Domain.Common;

namespace LifeDrop.API.Endpoints;

public sealed record AddedRateDto(long Id);

// The accounting (docs/ERP-DESIGN.md). Step 5.147: the company, the exchange rate and the financial year.
public static class AccountingEndpoints
{
    public static void MapAccountingEndpoints(this WebApplication app)
    {
        app.MapGet("/accounting/settings", async (HttpContext context, AccountingFoundation accounting, DatabaseSecurityState securityState, CancellationToken cancellationToken) =>
        {
            if (Refused(context, securityState, out var tenantId, out var actorId) is { } refused) return refused;
            var (result, settings) = await accounting.GetSettingsAsync(tenantId, actorId, cancellationToken);
            return result == AccountingResult.Success ? Results.Ok(settings) : ToError(result);
        }).WithName("GetAccountingSettings").Describe().Produces<AccountingSettingsDto>(200);

        app.MapPut("/accounting/company", async (SaveCompanyRequest request, HttpContext context, AccountingFoundation accounting, DatabaseSecurityState securityState, CancellationToken cancellationToken) =>
        {
            if (Refused(context, securityState, out var tenantId, out var actorId) is { } refused) return refused;
            var result = await accounting.SaveCompanyAsync(tenantId, actorId, request, cancellationToken);
            return result == AccountingResult.Success ? Results.NoContent() : ToError(result);
        }).WithName("SaveAccountingCompany").Describe().Produces(204).ProducesProblem(400);

        app.MapGet("/accounting/exchange-rates", async (long? before, int? limit, HttpContext context, AccountingFoundation accounting, DatabaseSecurityState securityState, CancellationToken cancellationToken) =>
        {
            if (Refused(context, securityState, out var tenantId, out var actorId) is { } refused) return refused;
            var (result, rows) = await accounting.ListRatesAsync(tenantId, actorId, before, limit, cancellationToken);
            return result == AccountingResult.Success ? Results.Ok(rows) : ToError(result);
        }).WithName("ListExchangeRates").Describe().Produces<List<ExchangeRateDto>>(200).ProducesProblem(400);

        app.MapPost("/accounting/exchange-rates", async (AddExchangeRateRequest request, HttpContext context, AccountingFoundation accounting, DatabaseSecurityState securityState, CancellationToken cancellationToken) =>
        {
            if (Refused(context, securityState, out var tenantId, out var actorId) is { } refused) return refused;
            var (result, id) = await accounting.AddRateAsync(tenantId, actorId, request, cancellationToken);
            return result == AccountingResult.Success ? Results.Created($"/accounting/exchange-rates/{id}", new AddedRateDto(id)) : ToError(result);
        }).WithName("AddExchangeRate").Describe().Produces<AddedRateDto>(201).ProducesProblem(400);

        app.MapGet("/accounting/periods", async (int year, HttpContext context, AccountingFoundation accounting, DatabaseSecurityState securityState, CancellationToken cancellationToken) =>
        {
            if (Refused(context, securityState, out var tenantId, out var actorId) is { } refused) return refused;
            var (result, rows) = await accounting.ListPeriodsAsync(tenantId, actorId, year, cancellationToken);
            return result == AccountingResult.Success ? Results.Ok(rows) : ToError(result);
        }).WithName("ListFiscalPeriods").Describe().Produces<List<FiscalPeriodDto>>(200).ProducesProblem(400);

        app.MapPost("/accounting/fiscal-years", async (CreateFiscalYearRequest request, HttpContext context, AccountingFoundation accounting, DatabaseSecurityState securityState, CancellationToken cancellationToken) =>
        {
            if (Refused(context, securityState, out var tenantId, out var actorId) is { } refused) return refused;
            var result = await accounting.CreateYearAsync(tenantId, actorId, request, cancellationToken);
            return result == AccountingResult.Success ? Results.NoContent() : ToError(result);
        }).WithName("CreateFiscalYear").Describe().Produces(204).ProducesProblem(400).ProducesProblem(409);
    }

    // What every accounting route has: a signed-in user, its group in the contract and the answers that do not depend on the route.
    internal static RouteHandlerBuilder Describe(this RouteHandlerBuilder route) =>
        route.RequireAuthorization().WithTags("Accounting").ProducesProblem(401).ProducesProblem(403).ProducesProblem(429).ProducesProblem(503);

    internal static IResult? Refused(HttpContext context, DatabaseSecurityState securityState, out TenantId tenantId, out UserId actorId)
    {
        (tenantId, actorId) = (default, default);
        if (securityState.IsInsecureDbRole) return ApiErrors.Problem(StatusCodes.Status503ServiceUnavailable, ApiErrors.ServiceUnavailable);
        if (!Guid.TryParse(context.User.FindFirst(JwtRegisteredClaimNames.Sub)?.Value, out var actor) || actor == Guid.Empty ||
            !Guid.TryParse(context.User.FindFirst("tenant_id")?.Value, out var tenant) || tenant == Guid.Empty) return Results.Forbid();
        (tenantId, actorId) = (new TenantId(tenant), new UserId(actor));
        return null;
    }

    private static IResult ToError(AccountingResult result) => result switch
    {
        AccountingResult.InvalidData => ApiErrors.Problem(StatusCodes.Status400BadRequest, ApiErrors.InvalidData),
        AccountingResult.NotFound => ApiErrors.Problem(StatusCodes.Status404NotFound, ApiErrors.NotFound),
        AccountingResult.PeriodOrder => ApiErrors.Problem(StatusCodes.Status409Conflict, ApiErrors.PeriodOrder),
        AccountingResult.Conflict => ApiErrors.Problem(StatusCodes.Status409Conflict, ApiErrors.Conflict),
        _ => Results.Forbid()
    };
}
