using LifeDrop.Application.Accounting;

namespace LifeDrop.API.Endpoints;

// Reading the ledger and closing a month (step 5.149, docs/ERP-DESIGN.md).
public static class LedgerReportEndpoints
{
    public static void MapLedgerReportEndpoints(this WebApplication app)
    {
        app.MapGet("/accounting/ledger", async (Guid accountId, DateOnly from, DateOnly to, long? after, int? limit, HttpContext context, LedgerReports reports, DatabaseSecurityState securityState, CancellationToken cancellationToken) =>
        {
            if (AccountingEndpoints.Refused(context, securityState, out var tenantId, out var actorId) is { } refused) return refused;
            var (result, ledger) = await reports.GetLedgerAsync(tenantId, actorId, accountId, from, to, after, limit, cancellationToken);
            return result == LedgerResult.Success ? Results.Ok(ledger) : LedgerEndpoints.ToError(result);
        }).WithName("GetAccountLedger").Describe().Produces<AccountLedgerDto>(200).ProducesProblem(400).ProducesProblem(404);

        app.MapGet("/reports/trial-balance", async (DateOnly from, DateOnly to, HttpContext context, LedgerReports reports, DatabaseSecurityState securityState, CancellationToken cancellationToken) =>
        {
            if (AccountingEndpoints.Refused(context, securityState, out var tenantId, out var actorId) is { } refused) return refused;
            var (result, balance) = await reports.GetTrialBalanceAsync(tenantId, actorId, from, to, cancellationToken);
            return result == LedgerResult.Success ? Results.Ok(balance) : LedgerEndpoints.ToError(result);
        }).WithName("GetTrialBalance").Describe().Produces<TrialBalanceDto>(200).ProducesProblem(400);

        app.MapGet("/accounting/period-events", async (int year, HttpContext context, LedgerReports reports, DatabaseSecurityState securityState, CancellationToken cancellationToken) =>
        {
            if (AccountingEndpoints.Refused(context, securityState, out var tenantId, out var actorId) is { } refused) return refused;
            var (result, rows) = await reports.ListPeriodEventsAsync(tenantId, actorId, year, cancellationToken);
            return result == PeriodResult.Success ? Results.Ok(rows) : ToError(result);
        }).WithName("ListPeriodEvents").Describe().Produces<List<PeriodEventDto>>(200).ProducesProblem(400);

        app.MapPost("/accounting/periods/{periodId:guid}/close", (Guid periodId, PeriodReasonRequest request, HttpContext context, LedgerReports reports, DatabaseSecurityState securityState, CancellationToken cancellationToken) =>
            SetAsync(periodId, true, request, context, reports, securityState, cancellationToken)).WithName("ClosePeriod").Describe().Produces(204).ProducesProblem(400).ProducesProblem(404).ProducesProblem(409);
        app.MapPost("/accounting/periods/{periodId:guid}/reopen", (Guid periodId, PeriodReasonRequest request, HttpContext context, LedgerReports reports, DatabaseSecurityState securityState, CancellationToken cancellationToken) =>
            SetAsync(periodId, false, request, context, reports, securityState, cancellationToken)).WithName("ReopenPeriod").Describe().Produces(204).ProducesProblem(400).ProducesProblem(404).ProducesProblem(409);
    }

    private static async Task<IResult> SetAsync(Guid periodId, bool closed, PeriodReasonRequest request, HttpContext context, LedgerReports reports, DatabaseSecurityState securityState, CancellationToken cancellationToken)
    {
        if (AccountingEndpoints.Refused(context, securityState, out var tenantId, out var actorId) is { } refused) return refused;
        var result = await reports.SetPeriodAsync(tenantId, actorId, periodId, closed, request, cancellationToken);
        return result == PeriodResult.Success ? Results.NoContent() : ToError(result);
    }

    private static IResult ToError(PeriodResult result) => result switch
    {
        PeriodResult.InvalidData => ApiErrors.Problem(StatusCodes.Status400BadRequest, ApiErrors.InvalidData),
        PeriodResult.NotFound => ApiErrors.Problem(StatusCodes.Status404NotFound, ApiErrors.NotFound),
        PeriodResult.NotFinished => ApiErrors.Problem(StatusCodes.Status409Conflict, ApiErrors.PeriodNotFinished),
        PeriodResult.OutOfOrder => ApiErrors.Problem(StatusCodes.Status409Conflict, ApiErrors.PeriodOrder),
        PeriodResult.NoExchangeRate => ApiErrors.Problem(StatusCodes.Status409Conflict, ApiErrors.NoExchangeRate),
        _ => Results.Forbid()
    };
}
