using System.IdentityModel.Tokens.Jwt;
using LifeDrop.Application.Customers;
using LifeDrop.Domain.Common;

namespace LifeDrop.API.Endpoints;

// Customer location and geofence radius (plan step 1.5).
public static class CustomerEndpoints
{
    public static void MapCustomerEndpoints(this WebApplication app)
    {
        app.MapPut("/customers/{customerId:guid}/location", async (Guid customerId, SetCustomerLocationRequest request, HttpContext context,
            CustomerLocationService service, DatabaseSecurityState securityState, CancellationToken cancellationToken) =>
        {
            if (securityState.IsInsecureDbRole)
                return ApiErrors.Problem(StatusCodes.Status503ServiceUnavailable, ApiErrors.ServiceUnavailable);
            if (!TryReadActor(context, out var tenantId, out var actorId)) return Results.Forbid();
            return ToResult(await service.SetLocationAsync(tenantId, actorId, customerId, request, cancellationToken));
        }).RequireAuthorization()
            .WithName("SetCustomerLocation").WithTags("Customers").Produces(204)
            .ProducesProblem(400).ProducesProblem(401).ProducesProblem(403).ProducesProblem(404).ProducesProblem(429).ProducesProblem(503);

        app.MapPut("/customers/{customerId:guid}/geofence", async (Guid customerId, SetGeofenceRadiusRequest request, HttpContext context,
            CustomerLocationService service, DatabaseSecurityState securityState, CancellationToken cancellationToken) =>
        {
            if (securityState.IsInsecureDbRole)
                return ApiErrors.Problem(StatusCodes.Status503ServiceUnavailable, ApiErrors.ServiceUnavailable);
            if (!TryReadActor(context, out var tenantId, out var actorId)) return Results.Forbid();
            return ToResult(await service.SetGeofenceRadiusAsync(tenantId, actorId, customerId, request, cancellationToken));
        }).RequireAuthorization()
            .WithName("SetCustomerGeofenceRadius").WithTags("Customers").Produces(204)
            .ProducesProblem(400).ProducesProblem(401).ProducesProblem(403).ProducesProblem(404).ProducesProblem(429).ProducesProblem(503);

        // Days and hours in which a customer accepts visits (plan step 1.23).
        app.MapGet("/customers/{customerId:guid}/visit-windows", async (Guid customerId, HttpContext context,
            CustomerVisitWindows windows, DatabaseSecurityState securityState, CancellationToken cancellationToken) =>
        {
            if (securityState.IsInsecureDbRole)
                return ApiErrors.Problem(StatusCodes.Status503ServiceUnavailable, ApiErrors.ServiceUnavailable);
            if (!TryReadActor(context, out var tenantId, out var actorId)) return Results.Forbid();
            var (result, items) = await windows.GetAsync(tenantId, actorId, customerId, cancellationToken);
            return result == CustomerUpdateResult.Success ? Results.Ok(items) : ToResult(result);
        }).RequireAuthorization()
            .WithName("GetCustomerVisitWindows").WithTags("Customers").Produces<IReadOnlyList<VisitWindowDto>>(200)
            .ProducesProblem(401).ProducesProblem(403).ProducesProblem(404).ProducesProblem(429).ProducesProblem(503);

        app.MapPut("/customers/{customerId:guid}/visit-windows", async (Guid customerId, SetVisitWindowsRequest request, HttpContext context,
            CustomerVisitWindows windows, DatabaseSecurityState securityState, CancellationToken cancellationToken) =>
        {
            if (securityState.IsInsecureDbRole)
                return ApiErrors.Problem(StatusCodes.Status503ServiceUnavailable, ApiErrors.ServiceUnavailable);
            if (!TryReadActor(context, out var tenantId, out var actorId)) return Results.Forbid();
            return ToResult(await windows.SetAsync(tenantId, actorId, customerId, request, cancellationToken));
        }).RequireAuthorization()
            .WithName("SetCustomerVisitWindows").WithTags("Customers").Produces(204)
            .ProducesProblem(400).ProducesProblem(401).ProducesProblem(403).ProducesProblem(404).ProducesProblem(429).ProducesProblem(503);

        // The visits (with their result) and the orders (with their products) of one customer (plan step 5.4).
        app.MapGet("/customers/{customerId:guid}/history", async (Guid customerId, int? limit, HttpContext context,
            CustomerHistory history, DatabaseSecurityState securityState, CancellationToken cancellationToken) =>
        {
            if (securityState.IsInsecureDbRole)
                return ApiErrors.Problem(StatusCodes.Status503ServiceUnavailable, ApiErrors.ServiceUnavailable);
            if (!TryReadActor(context, out var tenantId, out var actorId)) return Results.Forbid();
            var (result, dto) = await history.GetAsync(tenantId, actorId, customerId, limit, cancellationToken);
            return result == CustomerUpdateResult.Success ? Results.Ok(dto) : ToResult(result);
        }).RequireAuthorization()
            .WithName("GetCustomerHistory").WithTags("Customers").Produces<CustomerHistoryDto>(200)
            .ProducesProblem(400).ProducesProblem(401).ProducesProblem(403).ProducesProblem(404).ProducesProblem(429).ProducesProblem(503);

        // Plan step 5.88: customers who have not ordered for `days` days (default 30), longest first; the reader's own customer scope. Plan step 5.89: what to offer when an order is taken.
        app.MapGet("/customers/lapsed", async (int? days, int? limit, HttpContext context, CustomerInsights insights, DatabaseSecurityState securityState, CancellationToken cancellationToken) =>
        {
            if (securityState.IsInsecureDbRole)
                return ApiErrors.Problem(StatusCodes.Status503ServiceUnavailable, ApiErrors.ServiceUnavailable);
            if (!TryReadActor(context, out var tenantId, out var actorId)) return Results.Forbid();
            var (result, items) = await insights.ListLapsedAsync(tenantId, actorId, days, limit, cancellationToken);
            return result == InsightResult.Success ? Results.Ok(items) : InsightError(result);
        }).RequireAuthorization()
            .WithName("ListLapsedCustomers").WithTags("Customers").Produces<List<LapsedCustomerDto>>(200)
            .ProducesProblem(400).ProducesProblem(401).ProducesProblem(403).ProducesProblem(429).ProducesProblem(503);

        // Plan step 5.91: A / B / C by how often the customers ordered in the last 180 days, with the priority they have and the one that would fit.
        app.MapGet("/customers/segments", async (HttpContext context, CustomerInsights insights, DatabaseSecurityState securityState, CancellationToken cancellationToken) =>
        {
            if (securityState.IsInsecureDbRole)
                return ApiErrors.Problem(StatusCodes.Status503ServiceUnavailable, ApiErrors.ServiceUnavailable);
            if (!TryReadActor(context, out var tenantId, out var actorId)) return Results.Forbid();
            var (result, items) = await insights.ListSegmentsAsync(tenantId, actorId, cancellationToken);
            return result == InsightResult.Success ? Results.Ok(items) : InsightError(result);
        }).RequireAuthorization()
            .WithName("ListCustomerSegments").WithTags("Customers").Produces<List<CustomerSegmentDto>>(200)
            .ProducesProblem(401).ProducesProblem(403).ProducesProblem(429).ProducesProblem(503);

        app.MapGet("/customers/{customerId:guid}/suggested-order", async (Guid customerId, HttpContext context, CustomerInsights insights, DatabaseSecurityState securityState,
            CancellationToken cancellationToken) =>
        {
            if (securityState.IsInsecureDbRole)
                return ApiErrors.Problem(StatusCodes.Status503ServiceUnavailable, ApiErrors.ServiceUnavailable);
            if (!TryReadActor(context, out var tenantId, out var actorId)) return Results.Forbid();
            var (result, suggestion) = await insights.GetSuggestedOrderAsync(tenantId, actorId, customerId, cancellationToken);
            return result == InsightResult.Success ? Results.Ok(suggestion) : InsightError(result);
        }).RequireAuthorization()
            .WithName("GetSuggestedOrder").WithTags("Customers").Produces<SuggestedOrderDto>(200)
            .ProducesProblem(400).ProducesProblem(401).ProducesProblem(403).ProducesProblem(404).ProducesProblem(429).ProducesProblem(503);

        // Plan step 5.94: a product that is out of stock at a customer, noted by the visitor; the stock people see the products missing most often and mark a report as solved.
        app.MapPost("/customers/{customerId:guid}/shortages", async (Guid customerId, ReportShortageRequest request, HttpContext context, StockShortages shortages, DatabaseSecurityState securityState,
            CancellationToken cancellationToken) =>
        {
            if (securityState.IsInsecureDbRole)
                return ApiErrors.Problem(StatusCodes.Status503ServiceUnavailable, ApiErrors.ServiceUnavailable);
            if (!TryReadActor(context, out var tenantId, out var actorId)) return Results.Forbid();
            var result = await shortages.ReportAsync(tenantId, actorId, customerId, request, cancellationToken);
            return result == ShortageResult.Success ? Results.NoContent() : ShortageError(result);
        }).RequireAuthorization()
            .WithName("ReportStockShortage").WithTags("Customers").Produces(204)
            .ProducesProblem(400).ProducesProblem(401).ProducesProblem(403).ProducesProblem(404).ProducesProblem(429).ProducesProblem(503);

        app.MapGet("/shortages", async (int? days, HttpContext context, StockShortages shortages, DatabaseSecurityState securityState, CancellationToken cancellationToken) =>
        {
            if (securityState.IsInsecureDbRole)
                return ApiErrors.Problem(StatusCodes.Status503ServiceUnavailable, ApiErrors.ServiceUnavailable);
            if (!TryReadActor(context, out var tenantId, out var actorId)) return Results.Forbid();
            var (result, summary) = await shortages.SummaryAsync(tenantId, actorId, days, cancellationToken);
            return result == ShortageResult.Success ? Results.Ok(summary) : ShortageError(result);
        }).RequireAuthorization()
            .WithName("GetStockShortages").WithTags("Customers").Produces<ShortageSummaryDto>(200)
            .ProducesProblem(400).ProducesProblem(401).ProducesProblem(403).ProducesProblem(429).ProducesProblem(503);

        app.MapPost("/shortages/{shortageId:guid}/resolve", async (Guid shortageId, HttpContext context, StockShortages shortages, DatabaseSecurityState securityState, CancellationToken cancellationToken) =>
        {
            if (securityState.IsInsecureDbRole)
                return ApiErrors.Problem(StatusCodes.Status503ServiceUnavailable, ApiErrors.ServiceUnavailable);
            if (!TryReadActor(context, out var tenantId, out var actorId)) return Results.Forbid();
            var result = await shortages.ResolveAsync(tenantId, actorId, shortageId, cancellationToken);
            return result == ShortageResult.Success ? Results.NoContent() : ShortageError(result);
        }).RequireAuthorization()
            .WithName("ResolveStockShortage").WithTags("Customers").Produces(204)
            .ProducesProblem(400).ProducesProblem(401).ProducesProblem(403).ProducesProblem(404).ProducesProblem(429).ProducesProblem(503);

        // Customers registered outside the rep's region, waiting for approval (plan step 1.15, decision D11).
        app.MapGet("/customer-approvals", async (HttpContext context, CustomerApprovals approvals, DatabaseSecurityState securityState,
            CancellationToken cancellationToken) =>
        {
            if (securityState.IsInsecureDbRole)
                return ApiErrors.Problem(StatusCodes.Status503ServiceUnavailable, ApiErrors.ServiceUnavailable);
            if (!TryReadActor(context, out var tenantId, out var actorId)) return Results.Forbid();
            var (result, items) = await approvals.ListAsync(tenantId, actorId, cancellationToken);
            return result == CustomerApprovalResult.Success ? Results.Ok(items) : ToResult(result);
        }).RequireAuthorization()
            .WithName("ListPendingCustomers").WithTags("Customers").Produces<List<CustomerDto>>(200)
            .ProducesProblem(401).ProducesProblem(403).ProducesProblem(429).ProducesProblem(503);

        app.MapPost("/customers/{customerId:guid}/approval", async (Guid customerId, DecideCustomerApprovalRequest request, HttpContext context,
            CustomerApprovals approvals, DatabaseSecurityState securityState, CancellationToken cancellationToken) =>
        {
            if (securityState.IsInsecureDbRole)
                return ApiErrors.Problem(StatusCodes.Status503ServiceUnavailable, ApiErrors.ServiceUnavailable);
            if (!TryReadActor(context, out var tenantId, out var actorId)) return Results.Forbid();
            var result = await approvals.DecideAsync(tenantId, actorId, customerId, request, cancellationToken);
            return result == CustomerApprovalResult.Success ? Results.NoContent() : ToResult(result);
        }).RequireAuthorization()
            .WithName("DecideCustomerApproval").WithTags("Customers").Produces(204)
            .ProducesProblem(400).ProducesProblem(401).ProducesProblem(403).ProducesProblem(404).ProducesProblem(409).ProducesProblem(429).ProducesProblem(503);

        // Rename, recode and archive (plan step 4.11).
        app.MapPut("/customers/{customerId:guid}", async (Guid customerId, EditCustomerRequest request, HttpContext context,
            CustomerEditService service, DatabaseSecurityState securityState, CancellationToken cancellationToken) =>
        {
            if (securityState.IsInsecureDbRole)
                return ApiErrors.Problem(StatusCodes.Status503ServiceUnavailable, ApiErrors.ServiceUnavailable);
            if (!TryReadActor(context, out var tenantId, out var actorId)) return Results.Forbid();
            return ToResult(await service.EditAsync(tenantId, actorId, customerId, request, cancellationToken));
        }).RequireAuthorization()
            .WithName("EditCustomer").WithTags("Customers").Produces(204)
            .ProducesProblem(400).ProducesProblem(401).ProducesProblem(403).ProducesProblem(404).ProducesProblem(409).ProducesProblem(429).ProducesProblem(503);

        app.MapPut("/customers/{customerId:guid}/contact", async (Guid customerId, CustomerContactRequest request, HttpContext context,
            CustomerEditService service, DatabaseSecurityState securityState, CancellationToken cancellationToken) =>
        {
            if (securityState.IsInsecureDbRole)
                return ApiErrors.Problem(StatusCodes.Status503ServiceUnavailable, ApiErrors.ServiceUnavailable);
            if (!TryReadActor(context, out var tenantId, out var actorId)) return Results.Forbid();
            return ToResult(await service.SetContactAsync(tenantId, actorId, customerId, request, cancellationToken));
        }).RequireAuthorization()
            .WithName("SetCustomerContact").WithTags("Customers").Produces(204)
            .ProducesProblem(400).ProducesProblem(401).ProducesProblem(403).ProducesProblem(404).ProducesProblem(429).ProducesProblem(503);

        app.MapPut("/customers/{customerId:guid}/doctor", async (Guid customerId, CustomerDoctorRequest request, HttpContext context,
            CustomerEditService service, DatabaseSecurityState securityState, CancellationToken cancellationToken) =>
        {
            if (securityState.IsInsecureDbRole)
                return ApiErrors.Problem(StatusCodes.Status503ServiceUnavailable, ApiErrors.ServiceUnavailable);
            if (!TryReadActor(context, out var tenantId, out var actorId)) return Results.Forbid();
            return ToResult(await service.SetDoctorAsync(tenantId, actorId, customerId, request, cancellationToken));
        }).RequireAuthorization()
            .WithName("SetCustomerDoctor").WithTags("Customers").Produces(204)
            .ProducesProblem(400).ProducesProblem(401).ProducesProblem(403).ProducesProblem(404).ProducesProblem(429).ProducesProblem(503);

        app.MapPost("/customers/{customerId:guid}/archive", async (Guid customerId, HttpContext context,
            CustomerEditService service, DatabaseSecurityState securityState, CancellationToken cancellationToken) =>
        {
            if (securityState.IsInsecureDbRole)
                return ApiErrors.Problem(StatusCodes.Status503ServiceUnavailable, ApiErrors.ServiceUnavailable);
            if (!TryReadActor(context, out var tenantId, out var actorId)) return Results.Forbid();
            return ToResult(await service.SetArchivedAsync(tenantId, actorId, customerId, true, cancellationToken));
        }).RequireAuthorization()
            .WithName("ArchiveCustomer").WithTags("Customers").Produces(204)
            .ProducesProblem(400).ProducesProblem(401).ProducesProblem(403).ProducesProblem(404).ProducesProblem(429).ProducesProblem(503);

        app.MapPost("/customers/{customerId:guid}/restore", async (Guid customerId, HttpContext context,
            CustomerEditService service, DatabaseSecurityState securityState, CancellationToken cancellationToken) =>
        {
            if (securityState.IsInsecureDbRole)
                return ApiErrors.Problem(StatusCodes.Status503ServiceUnavailable, ApiErrors.ServiceUnavailable);
            if (!TryReadActor(context, out var tenantId, out var actorId)) return Results.Forbid();
            return ToResult(await service.SetArchivedAsync(tenantId, actorId, customerId, false, cancellationToken));
        }).RequireAuthorization()
            .WithName("RestoreCustomer").WithTags("Customers").Produces(204)
            .ProducesProblem(400).ProducesProblem(401).ProducesProblem(403).ProducesProblem(404).ProducesProblem(429).ProducesProblem(503);
    }

    private static IResult ShortageError(ShortageResult result) => result switch
    {
        ShortageResult.NotFound => ApiErrors.Problem(StatusCodes.Status404NotFound, ApiErrors.NotFound),
        ShortageResult.InvalidData => ApiErrors.Problem(StatusCodes.Status400BadRequest, ApiErrors.InvalidData),
        _ => ApiErrors.Problem(StatusCodes.Status403Forbidden, ApiErrors.Forbidden)
    };

    private static IResult InsightError(InsightResult result) => result switch
    {
        InsightResult.NotFound => ApiErrors.Problem(StatusCodes.Status404NotFound, ApiErrors.NotFound),
        InsightResult.InvalidData => ApiErrors.Problem(StatusCodes.Status400BadRequest, ApiErrors.InvalidData),
        _ => ApiErrors.Problem(StatusCodes.Status403Forbidden, ApiErrors.Forbidden)
    };

    private static IResult ToResult(CustomerApprovalResult result) => result switch
    {
        CustomerApprovalResult.NotFound => ApiErrors.Problem(StatusCodes.Status404NotFound, ApiErrors.NotFound),
        CustomerApprovalResult.InvalidData => ApiErrors.Problem(StatusCodes.Status400BadRequest, ApiErrors.InvalidData),
        CustomerApprovalResult.AlreadyDecided => ApiErrors.Problem(StatusCodes.Status409Conflict, ApiErrors.InvalidState),
        _ => ApiErrors.Problem(StatusCodes.Status403Forbidden, ApiErrors.Forbidden)
    };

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

    private static IResult ToResult(CustomerUpdateResult result) => result switch
    {
        CustomerUpdateResult.Success => Results.NoContent(),
        CustomerUpdateResult.NotFound => ApiErrors.Problem(StatusCodes.Status404NotFound, ApiErrors.NotFound),
        CustomerUpdateResult.InvalidData => ApiErrors.Problem(StatusCodes.Status400BadRequest, ApiErrors.InvalidData),
        CustomerUpdateResult.Conflict => ApiErrors.Problem(StatusCodes.Status409Conflict, ApiErrors.Conflict),
        _ => Results.Forbid()
    };
}
