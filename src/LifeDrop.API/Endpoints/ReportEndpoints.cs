using System.IdentityModel.Tokens.Jwt;
using LifeDrop.Application.Reports;
using LifeDrop.Domain.Common;

namespace LifeDrop.API.Endpoints;

// Reports and KPIs (plan step 2.12): reports.read, only the users inside the reader's area; definitions in docs/KPI.md.
public static class ReportEndpoints
{
    public static void MapReportEndpoints(this WebApplication app)
    {
        app.MapGet("/reports/kpis", async (DateOnly from, DateOnly to, Guid? regionId, Guid? teamId, string? customerType, HttpContext context, KpiReport report,
            DatabaseSecurityState securityState, CancellationToken cancellationToken) =>
        {
            if (securityState.IsInsecureDbRole) return ApiErrors.Problem(StatusCodes.Status503ServiceUnavailable, ApiErrors.ServiceUnavailable);
            if (!TryReadActor(context, out var tenantId, out var actorId)) return Results.Forbid();
            var (result, kpis) = await report.GetAsync(tenantId, actorId, new KpiFilter(from, to, regionId, teamId, customerType), cancellationToken);
            return result switch
            {
                ReportResult.Success => Results.Ok(kpis),
                ReportResult.InvalidData => ApiErrors.Problem(StatusCodes.Status400BadRequest, ApiErrors.InvalidData),
                _ => Results.Forbid()
            };
        }).RequireAuthorization()
            .WithName("GetKpiReport").WithTags("Reports").Produces<KpiReportDto>(200)
            .ProducesProblem(400).ProducesProblem(401).ProducesProblem(403).ProducesProblem(429).ProducesProblem(503);

        // Plan step 5.74: sales per warehouse or per city of the customer, for the same readers and filters as the KPI report.
        app.MapGet("/reports/sales", async (DateOnly from, DateOnly to, string? by, Guid? regionId, Guid? teamId, string? customerType, HttpContext context, KpiReport report,
            DatabaseSecurityState securityState, CancellationToken cancellationToken) =>
        {
            if (securityState.IsInsecureDbRole) return ApiErrors.Problem(StatusCodes.Status503ServiceUnavailable, ApiErrors.ServiceUnavailable);
            if (!TryReadActor(context, out var tenantId, out var actorId)) return Results.Forbid();
            var (result, sales) = await report.SalesAsync(tenantId, actorId, new KpiFilter(from, to, regionId, teamId, customerType), by, cancellationToken);
            return result switch
            {
                ReportResult.Success => Results.Ok(sales),
                ReportResult.InvalidData => ApiErrors.Problem(StatusCodes.Status400BadRequest, ApiErrors.InvalidData),
                _ => Results.Forbid()
            };
        }).RequireAuthorization()
            .WithName("GetSalesReport").WithTags("Reports").Produces<SalesReportDto>(200)
            .ProducesProblem(400).ProducesProblem(401).ProducesProblem(403).ProducesProblem(429).ProducesProblem(503);

        // Plan step 5.95: the customers each visitor added, per month, for the same readers and region/team filters as the KPI report; the months are the ones of `from` and `to` (any day of them).
        app.MapGet("/reports/new-customers", async (DateOnly from, DateOnly to, Guid? userId, Guid? regionId, Guid? teamId, HttpContext context, KpiReport report,
            DatabaseSecurityState securityState, CancellationToken cancellationToken) =>
        {
            if (securityState.IsInsecureDbRole) return ApiErrors.Problem(StatusCodes.Status503ServiceUnavailable, ApiErrors.ServiceUnavailable);
            if (!TryReadActor(context, out var tenantId, out var actorId)) return Results.Forbid();
            var (result, dto) = await report.NewCustomersAsync(tenantId, actorId, from, to, userId, regionId, teamId, cancellationToken);
            return result switch
            {
                ReportResult.Success => Results.Ok(dto),
                ReportResult.InvalidData => ApiErrors.Problem(StatusCodes.Status400BadRequest, ApiErrors.InvalidData),
                _ => Results.Forbid()
            };
        }).RequireAuthorization()
            .WithName("GetNewCustomersReport").WithTags("Reports").Produces<NewCustomersReportDto>(200)
            .ProducesProblem(400).ProducesProblem(401).ProducesProblem(403).ProducesProblem(429).ProducesProblem(503);

        // Plan step 5.114: how many times each customer was visited in the range, for the same readers and filters as the KPI report.
        app.MapGet("/reports/visit-counts", async (DateOnly from, DateOnly to, Guid? regionId, Guid? teamId, string? customerType, HttpContext context, KpiReport report,
            DatabaseSecurityState securityState, CancellationToken cancellationToken) =>
        {
            if (securityState.IsInsecureDbRole) return ApiErrors.Problem(StatusCodes.Status503ServiceUnavailable, ApiErrors.ServiceUnavailable);
            if (!TryReadActor(context, out var tenantId, out var actorId)) return Results.Forbid();
            var (result, dto) = await report.VisitCountsAsync(tenantId, actorId, new KpiFilter(from, to, regionId, teamId, customerType), cancellationToken);
            return result switch
            {
                ReportResult.Success => Results.Ok(dto),
                ReportResult.InvalidData => ApiErrors.Problem(StatusCodes.Status400BadRequest, ApiErrors.InvalidData),
                _ => Results.Forbid()
            };
        }).RequireAuthorization()
            .WithName("GetVisitCountsReport").WithTags("Reports").Produces<VisitCountsDto>(200)
            .ProducesProblem(400).ProducesProblem(401).ProducesProblem(403).ProducesProblem(429).ProducesProblem(503);

        // Plan step 5.119: the visits themselves with their reports, for the same readers and filters as the KPI report, plus visitor, city, province, status and outcome.
        app.MapGet("/reports/visits", async (DateOnly from, DateOnly to, Guid? regionId, Guid? teamId, string? customerType, Guid? userId, Guid? cityId, Guid? provinceId, string? status,
            string? outcome, HttpContext context, KpiReport report, DatabaseSecurityState securityState, CancellationToken cancellationToken) =>
        {
            if (securityState.IsInsecureDbRole) return ApiErrors.Problem(StatusCodes.Status503ServiceUnavailable, ApiErrors.ServiceUnavailable);
            if (!TryReadActor(context, out var tenantId, out var actorId)) return Results.Forbid();
            var list = new VisitListFilter(userId, cityId, provinceId, string.IsNullOrEmpty(status) ? null : status, string.IsNullOrEmpty(outcome) ? null : outcome);
            var (result, dto) = await report.VisitListAsync(tenantId, actorId, new KpiFilter(from, to, regionId, teamId, customerType), list, cancellationToken);
            return result switch
            {
                ReportResult.Success => Results.Ok(dto),
                ReportResult.InvalidData => ApiErrors.Problem(StatusCodes.Status400BadRequest, ApiErrors.InvalidData),
                _ => Results.Forbid()
            };
        }).RequireAuthorization()
            .WithName("GetVisitListReport").WithTags("Reports").Produces<VisitListDto>(200)
            .ProducesProblem(400).ProducesProblem(401).ProducesProblem(403).ProducesProblem(429).ProducesProblem(503);

        // Plan step 5.98: do visits lead to orders? Per visitor: completed visits, the ones whose window of `days` days is over, and the share after which the customer ordered.
        app.MapGet("/reports/visit-impact", async (DateOnly from, DateOnly to, int? days, Guid? regionId, Guid? teamId, string? customerType, HttpContext context, KpiReport report,
            DatabaseSecurityState securityState, CancellationToken cancellationToken) =>
        {
            if (securityState.IsInsecureDbRole) return ApiErrors.Problem(StatusCodes.Status503ServiceUnavailable, ApiErrors.ServiceUnavailable);
            if (!TryReadActor(context, out var tenantId, out var actorId)) return Results.Forbid();
            var (result, dto) = await report.VisitImpactAsync(tenantId, actorId, new KpiFilter(from, to, regionId, teamId, customerType), days, cancellationToken);
            return result switch
            {
                ReportResult.Success => Results.Ok(dto),
                ReportResult.InvalidData => ApiErrors.Problem(StatusCodes.Status400BadRequest, ApiErrors.InvalidData),
                _ => Results.Forbid()
            };
        }).RequireAuthorization()
            .WithName("GetVisitImpactReport").WithTags("Reports").Produces<VisitImpactDto>(200)
            .ProducesProblem(400).ProducesProblem(401).ProducesProblem(403).ProducesProblem(429).ProducesProblem(503);

        // A user's own KPIs for a month with the month before, the same month last year and 12 months of trend (plan step 5.29). Own numbers need no permission; another user's need reports.read.
        app.MapGet("/reports/kpi-compare", async (DateOnly month, Guid? userId, HttpContext context, KpiCompare compare,
            DatabaseSecurityState securityState, CancellationToken cancellationToken) =>
        {
            if (securityState.IsInsecureDbRole) return ApiErrors.Problem(StatusCodes.Status503ServiceUnavailable, ApiErrors.ServiceUnavailable);
            if (!TryReadActor(context, out var tenantId, out var actorId)) return Results.Forbid();
            var (result, data) = await compare.GetAsync(tenantId, actorId, userId, month, cancellationToken);
            return result switch
            {
                ReportResult.Success => Results.Ok(data),
                ReportResult.InvalidData => ApiErrors.Problem(StatusCodes.Status400BadRequest, ApiErrors.InvalidData),
                ReportResult.NotFound => ApiErrors.Problem(StatusCodes.Status404NotFound, ApiErrors.UserNotFound),
                _ => Results.Forbid()
            };
        }).RequireAuthorization()
            .WithName("GetKpiCompare").WithTags("Reports").Produces<KpiCompareDto>(200)
            .ProducesProblem(400).ProducesProblem(401).ProducesProblem(403).ProducesProblem(404).ProducesProblem(429).ProducesProblem(503);
    }

    private static bool TryReadActor(HttpContext context, out TenantId tenantId, out UserId actorId)
    {
        var subject = context.User.FindFirst(JwtRegisteredClaimNames.Sub)?.Value;
        var tenant = context.User.FindFirst("tenant_id")?.Value;
        var valid = Guid.TryParse(subject, out var actor) && actor != Guid.Empty &&
                    Guid.TryParse(tenant, out var tenantGuid) && tenantGuid != Guid.Empty;
        tenantId = valid ? new TenantId(Guid.Parse(tenant!)) : default;
        actorId = valid ? new UserId(actor) : default;
        return valid;
    }
}
