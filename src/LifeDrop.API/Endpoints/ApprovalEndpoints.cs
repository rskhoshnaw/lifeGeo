using LifeDrop.Application.Accounting;
using static LifeDrop.API.Endpoints.TreasuryEndpoints;

namespace LifeDrop.API.Endpoints;

// The queue of approvals and its rules (step 5.163, docs/ERP-DESIGN.md).
public static class ApprovalEndpoints
{
    public static void MapApprovalEndpoints(this WebApplication app)
    {
        app.MapGet("/approvals", (string? status, string? kind, long? before, int? limit, HttpContext context, Approvals approvals, DatabaseSecurityState securityState, CancellationToken cancellationToken) =>
            ValueAsync(context, securityState, (tenant, actor) => approvals.ListAsync(tenant, actor, status, kind, before, limit, cancellationToken)))
            .WithName("ListApprovals").Describe().Produces<List<ApprovalDto>>(200).ProducesProblem(400);

        app.MapGet("/approvals/summary", (HttpContext context, Approvals approvals, DatabaseSecurityState securityState, CancellationToken cancellationToken) =>
            ValueAsync(context, securityState, (tenant, actor) => approvals.SummaryAsync(tenant, actor, cancellationToken)))
            .WithName("GetApprovalSummary").Describe().Produces<ApprovalSummaryDto>(200);

        app.MapPost("/approvals/{approvalId:guid}/decision", (Guid approvalId, ApprovalDecisionRequest request, HttpContext context, Approvals approvals, DatabaseSecurityState securityState, CancellationToken cancellationToken) =>
            DoneAsync(context, securityState, (tenant, actor) => approvals.DecideAsync(tenant, actor, approvalId, request, cancellationToken)))
            .WithName("DecideApproval").Describe().Produces(204).ProducesProblem(400).ProducesProblem(404).ProducesProblem(409);

        app.MapGet("/approval-rules", (HttpContext context, Approvals approvals, DatabaseSecurityState securityState, CancellationToken cancellationToken) =>
            ValueAsync(context, securityState, (tenant, actor) => approvals.RulesAsync(tenant, actor, cancellationToken)))
            .WithName("GetApprovalRules").Describe().Produces<ApprovalRulesDto>(200);

        app.MapPut("/approval-rules/{kind}", (string kind, ApprovalRuleRequest request, HttpContext context, Approvals approvals, DatabaseSecurityState securityState, CancellationToken cancellationToken) =>
            DoneAsync(context, securityState, (tenant, actor) => approvals.SetRuleAsync(tenant, actor, kind, request, cancellationToken)))
            .WithName("SetApprovalRule").Describe().Produces(204).ProducesProblem(400).ProducesProblem(409);
    }
}
