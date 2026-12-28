using LifeDrop.Application.Accounting;
using static LifeDrop.API.Endpoints.TreasuryEndpoints;

namespace LifeDrop.API.Endpoints;

// Starting the accounting and the comparison of the books with the lists of the program (step 5.160, docs/ERP-DESIGN.md).
public static class OpeningEndpoints
{
    public static void MapOpeningEndpoints(this WebApplication app)
    {
        // Reads only; a POST because the counted balances are sent with it.
        app.MapPost("/accounting/opening/preview", (OpeningRequest request, HttpContext context, Opening opening, DatabaseSecurityState securityState, CancellationToken cancellationToken) =>
            ValueAsync(context, securityState, (tenant, actor) => opening.PreviewAsync(tenant, actor, request, cancellationToken))).WithName("PreviewOpening").Describe().Produces<OpeningReportDto>(200).ProducesProblem(400);
        app.MapPost("/accounting/opening/start", (OpeningRequest request, HttpContext context, Opening opening, DatabaseSecurityState securityState, CancellationToken cancellationToken) =>
            DoneAsync(context, securityState, (tenant, actor) => opening.StartAsync(tenant, actor, request, cancellationToken))).WithName("StartAccounting").Describe().Produces(204).ProducesProblem(400).ProducesProblem(409);
        app.MapPost("/accounting/opening/stop", (StopAccountingRequest request, HttpContext context, Opening opening, DatabaseSecurityState securityState, CancellationToken cancellationToken) =>
            DoneAsync(context, securityState, (tenant, actor) => opening.StopAsync(tenant, actor, request, cancellationToken))).WithName("StopAccounting").Describe().Produces(204).ProducesProblem(400).ProducesProblem(409);
        app.MapGet("/accounting/integrity", (HttpContext context, Opening opening, DatabaseSecurityState securityState, CancellationToken cancellationToken) =>
            ValueAsync(context, securityState, (tenant, actor) => opening.IntegrityAsync(tenant, actor, cancellationToken))).WithName("GetAccountingIntegrity").Describe().Produces<IntegrityDto>(200);
        app.MapPut("/suppliers/{supplierId:guid}/opening", (Guid supplierId, SupplierOpeningRequest request, HttpContext context, Payables service, DatabaseSecurityState securityState, CancellationToken cancellationToken) =>
            DoneAsync(context, securityState, (tenant, actor) => service.SetOpeningAsync(tenant, actor, supplierId, request, cancellationToken))).WithName("SetSupplierOpening").Describe().Produces(204).ProducesProblem(400).ProducesProblem(404);
    }
}
