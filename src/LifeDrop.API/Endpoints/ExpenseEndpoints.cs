using LifeDrop.Application.Accounting;
using static LifeDrop.API.Endpoints.TreasuryEndpoints;

namespace LifeDrop.API.Endpoints;

// Expenses and the comparison with the statement of the bank (step 5.161, docs/ERP-DESIGN.md).
public static class ExpenseEndpoints
{
    public static void MapExpenseEndpoints(this WebApplication app)
    {
        app.MapGet("/accounting/expenses", (DateOnly? from, DateOnly? to, Guid? accountId, long? before, int? limit, HttpContext context, Expenses expenses, DatabaseSecurityState securityState, CancellationToken cancellationToken) =>
            ValueAsync(context, securityState, (tenant, actor) => expenses.ListAsync(tenant, actor, from, to, accountId, before, limit, cancellationToken)))
            .WithName("ListExpenses").Describe().Produces<List<ExpenseDto>>(200).ProducesProblem(400);

        app.MapPost("/accounting/expenses", (ExpenseRequest request, HttpContext context, Expenses expenses, DatabaseSecurityState securityState, CancellationToken cancellationToken) =>
            DoneAsync(context, securityState, (tenant, actor) => expenses.PostAsync(tenant, actor, request, cancellationToken)))
            .WithName("CreateExpense").Describe().Produces(204).ProducesProblem(400).ProducesProblem(409);

        app.MapPost("/accounting/expenses/{expenseId:guid}/reverse", (Guid expenseId, ReverseTransferRequest request, HttpContext context, Expenses expenses, DatabaseSecurityState securityState, CancellationToken cancellationToken) =>
            DoneAsync(context, securityState, (tenant, actor) => expenses.ReverseAsync(tenant, actor, expenseId, request, cancellationToken)))
            .WithName("ReverseExpense").Describe().Produces(204).ProducesProblem(400).ProducesProblem(404).ProducesProblem(409);

        app.MapGet("/accounting/reconciliations", (HttpContext context, Expenses expenses, DatabaseSecurityState securityState, CancellationToken cancellationToken) =>
            ValueAsync(context, securityState, (tenant, actor) => expenses.ListReconciliationsAsync(tenant, actor, cancellationToken)))
            .WithName("ListReconciliations").Describe().Produces<List<ReconciliationDto>>(200);

        app.MapGet("/accounting/reconciliations/open", (Guid accountId, DateOnly date, HttpContext context, Expenses expenses, DatabaseSecurityState securityState, CancellationToken cancellationToken) =>
            ValueAsync(context, securityState, (tenant, actor) => expenses.OpenLinesAsync(tenant, actor, accountId, date, cancellationToken)))
            .WithName("GetOpenStatementLines").Describe().Produces<OpenStatementDto>(200).ProducesProblem(404);

        app.MapGet("/accounting/reconciliations/{reconciliationId:guid}/lines", (Guid reconciliationId, HttpContext context, Expenses expenses, DatabaseSecurityState securityState, CancellationToken cancellationToken) =>
            ValueAsync(context, securityState, (tenant, actor) => expenses.ReconciledLinesAsync(tenant, actor, reconciliationId, cancellationToken)))
            .WithName("GetReconciledLines").Describe().Produces<List<StatementLineDto>>(200);

        app.MapPost("/accounting/reconciliations", (ReconciliationRequest request, HttpContext context, Expenses expenses, DatabaseSecurityState securityState, CancellationToken cancellationToken) =>
            DoneAsync(context, securityState, (tenant, actor) => expenses.ReconcileAsync(tenant, actor, request, cancellationToken)))
            .WithName("CreateReconciliation").Describe().Produces(204).ProducesProblem(400).ProducesProblem(409);

        app.MapPost("/accounting/reconciliations/{reconciliationId:guid}/cancel", (Guid reconciliationId, CancelReconciliationRequest request, HttpContext context, Expenses expenses, DatabaseSecurityState securityState, CancellationToken cancellationToken) =>
            DoneAsync(context, securityState, (tenant, actor) => expenses.CancelAsync(tenant, actor, reconciliationId, request, cancellationToken)))
            .WithName("CancelReconciliation").Describe().Produces(204).ProducesProblem(400).ProducesProblem(404).ProducesProblem(409);
    }
}
