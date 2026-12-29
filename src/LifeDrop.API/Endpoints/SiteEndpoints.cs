using LifeDrop.Application.Accounting;
using LifeDrop.Application.Catalog;
using LifeDrop.Application.Customers;
using LifeDrop.Application.Personal;
using LifeDrop.Application.Reports;
using static LifeDrop.API.Endpoints.TreasuryEndpoints;

namespace LifeDrop.API.Endpoints;

// The rest of the site (plan steps 5.172-5.176): imports, the figures beside a customer, drafts, saved views, notification choices, sales in detail and commissions.
public static class SiteEndpoints
{
    public static void MapSiteEndpoints(this WebApplication app)
    {
        app.MapPost("/customers/figures", (CustomerFiguresRequest request, HttpContext context, CustomerFigures figures, DatabaseSecurityState securityState, CancellationToken cancellationToken) =>
            ValueAsync(context, securityState, (tenant, actor) => figures.FiguresAsync(tenant, actor, request, cancellationToken))).WithName("GetCustomerFigures").Describe().WithTags("Customers").Produces<List<CustomerFiguresDto>>(200).ProducesProblem(400);
        app.MapGet("/customers/phone-owners", (string phone, Guid? except, HttpContext context, CustomerFigures figures, DatabaseSecurityState securityState, CancellationToken cancellationToken) =>
            ValueAsync(context, securityState, (tenant, actor) => figures.PhoneOwnersAsync(tenant, actor, phone, except, cancellationToken))).WithName("FindPhoneOwners").Describe().WithTags("Customers").Produces<PhoneOwnersDto>(200).ProducesProblem(400);
        app.MapPost("/customers/import", (ImportDoctorsRequest request, HttpContext context, DoctorImport import, DatabaseSecurityState securityState, CancellationToken cancellationToken) =>
            ValueAsync(context, securityState, async (tenant, actor) =>
            {
                var (outcome, result) = await import.ImportAsync(tenant, actor, request, cancellationToken, anyType: true);
                return (outcome switch { DoctorImportOutcome.Success => LedgerResult.Success, DoctorImportOutcome.InvalidData => LedgerResult.InvalidData, _ => LedgerResult.Forbidden }, result);
            })).RequireRateLimiting("upload").WithName("ImportCustomers").Describe().WithTags("Customers").Produces<ImportDoctorsResult>(200).ProducesProblem(400);
        app.MapPost("/products/import", (ImportProductsRequest request, HttpContext context, ProductImport import, DatabaseSecurityState securityState, CancellationToken cancellationToken) =>
            ValueAsync(context, securityState, (tenant, actor) => import.ImportAsync(tenant, actor, request, cancellationToken))).RequireRateLimiting("upload").WithName("ImportProducts").Describe().WithTags("Catalog").Produces<ImportProductsResult>(200).ProducesProblem(400);

        app.MapGet("/order-drafts", (HttpContext context, PersonalDesk desk, DatabaseSecurityState securityState, CancellationToken cancellationToken) =>
            ValueAsync(context, securityState, (tenant, actor) => desk.DraftsAsync(tenant, actor, cancellationToken))).WithName("ListOrderDrafts").Describe().WithTags("Orders").Produces<List<OrderDraftDto>>(200);
        app.MapPut("/order-drafts/{draftId:guid}", (Guid draftId, SaveOrderDraftRequest request, HttpContext context, PersonalDesk desk, DatabaseSecurityState securityState, CancellationToken cancellationToken) =>
            DoneAsync(context, securityState, (tenant, actor) => desk.SaveDraftAsync(tenant, actor, draftId, request, cancellationToken))).WithName("SaveOrderDraft").Describe().WithTags("Orders").Produces(204).ProducesProblem(400).ProducesProblem(404).ProducesProblem(409);
        app.MapDelete("/order-drafts/{draftId:guid}", (Guid draftId, HttpContext context, PersonalDesk desk, DatabaseSecurityState securityState, CancellationToken cancellationToken) =>
            DoneAsync(context, securityState, (tenant, actor) => desk.DeleteDraftAsync(tenant, actor, draftId, cancellationToken))).WithName("DeleteOrderDraft").Describe().WithTags("Orders").Produces(204).ProducesProblem(404);

        app.MapGet("/saved-views", (string? page, HttpContext context, PersonalDesk desk, DatabaseSecurityState securityState, CancellationToken cancellationToken) =>
            ValueAsync(context, securityState, (tenant, actor) => desk.ViewsAsync(tenant, actor, page, cancellationToken))).WithName("ListSavedViews").Describe().WithTags("Personal").Produces<List<SavedViewDto>>(200);
        app.MapPut("/saved-views/{viewId:guid}", (Guid viewId, SaveViewRequest request, HttpContext context, PersonalDesk desk, DatabaseSecurityState securityState, CancellationToken cancellationToken) =>
            DoneAsync(context, securityState, (tenant, actor) => desk.SaveViewAsync(tenant, actor, viewId, request, cancellationToken))).WithName("SaveView").Describe().WithTags("Personal").Produces(204).ProducesProblem(400).ProducesProblem(409);
        app.MapDelete("/saved-views/{viewId:guid}", (Guid viewId, HttpContext context, PersonalDesk desk, DatabaseSecurityState securityState, CancellationToken cancellationToken) =>
            DoneAsync(context, securityState, (tenant, actor) => desk.DeleteViewAsync(tenant, actor, viewId, cancellationToken))).WithName("DeleteView").Describe().WithTags("Personal").Produces(204).ProducesProblem(404);
        app.MapGet("/notifications/choices", (HttpContext context, PersonalDesk desk, DatabaseSecurityState securityState, CancellationToken cancellationToken) =>
            ValueAsync(context, securityState, (tenant, actor) => desk.ChoicesAsync(tenant, actor, cancellationToken))).WithName("GetNotificationChoices").Describe().WithTags("Notifications").Produces<NotificationChoicesDto>(200);
        app.MapPut("/notifications/choices", (NotificationChoicesRequest request, HttpContext context, PersonalDesk desk, DatabaseSecurityState securityState, CancellationToken cancellationToken) =>
            DoneAsync(context, securityState, (tenant, actor) => desk.SetChoicesAsync(tenant, actor, request, cancellationToken))).WithName("SetNotificationChoices").Describe().WithTags("Notifications").Produces(204).ProducesProblem(400);

        app.MapGet("/reports/sales-detail", (DateOnly from, DateOnly to, string currency, Guid? productId, Guid? regionId, Guid? teamId, string? customerType, HttpContext context, SalesDetail sales, DatabaseSecurityState securityState, CancellationToken cancellationToken) =>
            ValueAsync(context, securityState, (tenant, actor) => sales.DetailAsync(tenant, actor, new SalesDetailFilter(from, to, currency, productId, customerType), regionId, teamId, cancellationToken)))
            .WithName("GetSalesDetail").Describe().WithTags("Reports").Produces<SalesDetailDto>(200).ProducesProblem(400);
        app.MapGet("/commission-rates", (HttpContext context, SalesDetail sales, DatabaseSecurityState securityState, CancellationToken cancellationToken) =>
            ValueAsync(context, securityState, (tenant, actor) => sales.RatesAsync(tenant, actor, cancellationToken))).WithName("ListCommissionRates").Describe().WithTags("Reports").Produces<List<CommissionRateDto>>(200);
        app.MapPut("/commission-rates", (CommissionRateRequest request, HttpContext context, SalesDetail sales, DatabaseSecurityState securityState, CancellationToken cancellationToken) =>
            DoneAsync(context, securityState, (tenant, actor) => sales.SetRateAsync(tenant, actor, request, cancellationToken))).WithName("SetCommissionRate").Describe().WithTags("Reports").Produces(204).ProducesProblem(400).ProducesProblem(404);
        app.MapGet("/reports/commissions", (DateOnly month, HttpContext context, SalesDetail sales, DatabaseSecurityState securityState, CancellationToken cancellationToken) =>
            ValueAsync(context, securityState, (tenant, actor) => sales.CommissionsAsync(tenant, actor, month, cancellationToken))).WithName("GetCommissions").Describe().WithTags("Reports").Produces<CommissionReportDto>(200).ProducesProblem(400);
    }
}
