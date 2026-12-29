using LifeDrop.Application.Accounting;
using static LifeDrop.API.Endpoints.TreasuryEndpoints;

namespace LifeDrop.API.Endpoints;

// Age of the debts of the customers, and profit by product, customer, seller and so on (step 5.166).
public static class BusinessReportEndpoints
{
    public static void MapBusinessReportEndpoints(this WebApplication app)
    {
        app.MapGet("/reports/receivables-ageing", (HttpContext context, BusinessReports reports, DatabaseSecurityState securityState, CancellationToken cancellationToken) =>
            ValueAsync(context, securityState, (tenant, actor) => reports.AgeingAsync(tenant, actor, cancellationToken)))
            .WithName("GetReceivablesAgeing").Describe().Produces<AgeingDto>(200);

        app.MapGet("/reports/profitability", (DateOnly from, DateOnly to, string? by, HttpContext context, BusinessReports reports, DatabaseSecurityState securityState, CancellationToken cancellationToken) =>
            ValueAsync(context, securityState, (tenant, actor) => reports.ProfitabilityAsync(tenant, actor, from, to, by, cancellationToken)))
            .WithName("GetProfitability").Describe().Produces<ProfitabilityDto>(200).ProducesProblem(400);
    }
}
