using LifeDrop.Application.Accounting;
using static LifeDrop.API.Endpoints.TreasuryEndpoints;

namespace LifeDrop.API.Endpoints;

// Profit and loss, balance sheet, cash flow, and what closing a month will write (step 5.165).
public static class StatementEndpoints
{
    public static void MapStatementEndpoints(this WebApplication app)
    {
        app.MapGet("/reports/profit-loss", (DateOnly from, DateOnly to, HttpContext context, Statements statements, DatabaseSecurityState securityState, CancellationToken cancellationToken) =>
            ValueAsync(context, securityState, (tenant, actor) => statements.ProfitAsync(tenant, actor, from, to, cancellationToken)))
            .WithName("GetProfitLoss").Describe().Produces<ProfitLossDto>(200).ProducesProblem(400);

        app.MapGet("/reports/balance-sheet", (DateOnly day, HttpContext context, Statements statements, DatabaseSecurityState securityState, CancellationToken cancellationToken) =>
            ValueAsync(context, securityState, (tenant, actor) => statements.BalanceSheetAsync(tenant, actor, day, cancellationToken)))
            .WithName("GetBalanceSheet").Describe().Produces<BalanceSheetDto>(200).ProducesProblem(400);

        app.MapGet("/reports/cash-flow", (DateOnly from, DateOnly to, HttpContext context, Statements statements, DatabaseSecurityState securityState, CancellationToken cancellationToken) =>
            ValueAsync(context, securityState, (tenant, actor) => statements.CashFlowAsync(tenant, actor, from, to, cancellationToken)))
            .WithName("GetCashFlow").Describe().Produces<CashFlowDto>(200).ProducesProblem(400);

        app.MapGet("/accounting/periods/{periodId:guid}/closing", (Guid periodId, HttpContext context, Statements statements, DatabaseSecurityState securityState, CancellationToken cancellationToken) =>
            ValueAsync(context, securityState, (tenant, actor) => statements.ClosingAsync(tenant, actor, periodId, cancellationToken)))
            .WithName("PreviewPeriodClosing").Describe().Produces<ClosingPreviewDto>(200).ProducesProblem(404);
    }
}
