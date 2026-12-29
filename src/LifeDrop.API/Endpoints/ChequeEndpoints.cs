using LifeDrop.Application.Accounting;
using static LifeDrop.API.Endpoints.TreasuryEndpoints;

namespace LifeDrop.API.Endpoints;

// Cheques of customers and for suppliers (step 5.162, docs/ERP-DESIGN.md).
public static class ChequeEndpoints
{
    public static void MapChequeEndpoints(this WebApplication app)
    {
        app.MapGet("/accounting/cheques", (string? direction, string? status, string? q, long? before, int? limit, HttpContext context, Cheques cheques, DatabaseSecurityState securityState, CancellationToken cancellationToken) =>
            ValueAsync(context, securityState, (tenant, actor) => cheques.ListAsync(tenant, actor, direction, status, q, before, limit, cancellationToken)))
            .WithName("ListCheques").Describe().Produces<List<ChequeDto>>(200).ProducesProblem(400);
        app.MapGet("/accounting/cheques/sums", (HttpContext context, Cheques cheques, DatabaseSecurityState securityState, CancellationToken cancellationToken) =>
            ValueAsync(context, securityState, (tenant, actor) => cheques.SumsAsync(tenant, actor, cancellationToken))).WithName("SumCheques").Describe().Produces<List<ChequeSumDto>>(200);
        app.MapGet("/accounting/cheques/{chequeId:guid}", (Guid chequeId, HttpContext context, Cheques cheques, DatabaseSecurityState securityState, CancellationToken cancellationToken) =>
            ValueAsync(context, securityState, (tenant, actor) => cheques.GetAsync(tenant, actor, chequeId, cancellationToken))).WithName("GetCheque").Describe().Produces<ChequeDetailDto>(200).ProducesProblem(404);
        app.MapPost("/accounting/cheques", (NewChequeRequest request, HttpContext context, Cheques cheques, DatabaseSecurityState securityState, CancellationToken cancellationToken) =>
            DoneAsync(context, securityState, (tenant, actor) => cheques.AddAsync(tenant, actor, request, cancellationToken)))
            .WithName("AddCheque").Describe().Produces(204).ProducesProblem(400).ProducesProblem(404).ProducesProblem(409);
        app.MapPost("/accounting/cheques/{chequeId:guid}/steps", (Guid chequeId, ChequeStepRequest request, HttpContext context, Cheques cheques, DatabaseSecurityState securityState, CancellationToken cancellationToken) =>
            DoneAsync(context, securityState, (tenant, actor) => cheques.MoveAsync(tenant, actor, chequeId, request, cancellationToken)))
            .WithName("MoveCheque").Describe().Produces(204).ProducesProblem(400).ProducesProblem(404).ProducesProblem(409);
    }
}
