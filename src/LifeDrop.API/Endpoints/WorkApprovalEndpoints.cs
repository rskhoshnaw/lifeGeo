using LifeDrop.Application.Accounting;
using static LifeDrop.API.Endpoints.TreasuryEndpoints;

namespace LifeDrop.API.Endpoints;

// Approvals of daily work and who gives them (step 5.170, docs/ERP-DESIGN.md).
public static class WorkApprovalEndpoints
{
    public static void MapWorkApprovalEndpoints(this WebApplication app)
    {
        app.MapGet("/work-approvals", (string? status, string? kind, Guid? orderId, long? before, int? limit, HttpContext context, WorkApprovals approvals, DatabaseSecurityState securityState, CancellationToken cancellationToken) =>
            ValueAsync(context, securityState, (tenant, actor) => approvals.ListAsync(tenant, actor, status, kind, orderId, before, limit, cancellationToken)))
            .WithName("ListWorkApprovals").Describe().Produces<List<WorkRequestDto>>(200).ProducesProblem(400);
        app.MapPost("/work-approvals", (CreateWorkRequest request, HttpContext context, WorkApprovals approvals, DatabaseSecurityState securityState, CancellationToken cancellationToken) =>
            DoneAsync(context, securityState, (tenant, actor) => approvals.CreateAsync(tenant, actor, request, cancellationToken)))
            .WithName("AskWorkApproval").Describe().Produces(204).ProducesProblem(400).ProducesProblem(404).ProducesProblem(409);
        app.MapPost("/work-approvals/{requestId:guid}/decision", (Guid requestId, ApprovalDecisionRequest request, HttpContext context, WorkApprovals approvals, DatabaseSecurityState securityState, CancellationToken cancellationToken) =>
            DoneAsync(context, securityState, (tenant, actor) => approvals.DecideAsync(tenant, actor, requestId, request, cancellationToken)))
            .WithName("DecideWorkApproval").Describe().Produces(204).ProducesProblem(400).ProducesProblem(404).ProducesProblem(409);
        app.MapPost("/work-approvals/{requestId:guid}/cancel", (Guid requestId, HttpContext context, WorkApprovals approvals, DatabaseSecurityState securityState, CancellationToken cancellationToken) =>
            DoneAsync(context, securityState, (tenant, actor) => approvals.CancelAsync(tenant, actor, requestId, cancellationToken)))
            .WithName("CancelWorkApproval").Describe().Produces(204).ProducesProblem(404).ProducesProblem(409);

        app.MapGet("/work-approval-rules", (HttpContext context, WorkApprovals approvals, DatabaseSecurityState securityState, CancellationToken cancellationToken) =>
            ValueAsync(context, securityState, (tenant, actor) => approvals.RulesAsync(tenant, actor, cancellationToken))).WithName("GetWorkApprovalRules").Describe().Produces<WorkRulesDto>(200);
        app.MapPut("/work-approval-rules/{kind}", (string kind, WorkRuleRequest request, HttpContext context, WorkApprovals approvals, DatabaseSecurityState securityState, CancellationToken cancellationToken) =>
            DoneAsync(context, securityState, (tenant, actor) => approvals.SetRuleAsync(tenant, actor, kind, request, cancellationToken))).WithName("SetWorkApprovalRule").Describe().Produces(204).ProducesProblem(400).ProducesProblem(409);
        app.MapPut("/accounting/planned-start", (PlannedStartRequest request, HttpContext context, WorkApprovals approvals, DatabaseSecurityState securityState, CancellationToken cancellationToken) =>
            DoneAsync(context, securityState, (tenant, actor) => approvals.SetPlannedStartAsync(tenant, actor, request, cancellationToken))).WithName("SetPlannedStart").Describe().Produces(204).ProducesProblem(400).ProducesProblem(409);
    }
}
