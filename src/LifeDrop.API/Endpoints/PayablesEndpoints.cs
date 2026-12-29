using LifeDrop.Application.Accounting;
using static LifeDrop.API.Endpoints.TreasuryEndpoints;

namespace LifeDrop.API.Endpoints;

// Costs of the goods, bills, payments and returns of suppliers (steps 5.154-5.157, docs/ERP-DESIGN.md).
public static class PayablesEndpoints
{
    public static void MapPayablesEndpoints(this WebApplication app)
    {
        app.MapGet("/product-costs", (bool? missing, HttpContext context, ProductCosts service, DatabaseSecurityState securityState, CancellationToken cancellationToken) =>
            ValueAsync(context, securityState, (tenant, actor) => service.ListAsync(tenant, actor, missing, cancellationToken))).WithName("ListProductCosts").Describe().Produces<List<ProductCostDto>>(200);
        app.MapGet("/product-costs/{productId:guid}/events", (Guid productId, HttpContext context, ProductCosts service, DatabaseSecurityState securityState, CancellationToken cancellationToken) =>
            ValueAsync(context, securityState, (tenant, actor) => service.ListEventsAsync(tenant, actor, productId, cancellationToken))).WithName("ListProductCostEvents").Describe().Produces<List<ProductCostEventDto>>(200);
        app.MapGet("/reports/stock-value", (HttpContext context, ProductCosts service, DatabaseSecurityState securityState, CancellationToken cancellationToken) =>
            ValueAsync(context, securityState, (tenant, actor) => service.StockValueAsync(tenant, actor, cancellationToken))).WithName("GetStockValue").Describe().Produces<StockValueDto>(200);
        app.MapPost("/product-costs", (SetCostsRequest request, HttpContext context, ProductCosts service, DatabaseSecurityState securityState, CancellationToken cancellationToken) =>
            ValueAsync(context, securityState, (tenant, actor) => service.SetAsync(tenant, actor, request, cancellationToken))).WithName("SetProductCosts").Describe().Produces<List<CostRowDto>>(200).ProducesProblem(400).ProducesProblem(409);

        app.MapGet("/purchasing/payables", (HttpContext context, Payables service, DatabaseSecurityState securityState, CancellationToken cancellationToken) =>
            ValueAsync(context, securityState, (tenant, actor) => service.PayablesAsync(tenant, actor, cancellationToken))).WithName("GetPayables").Describe().Produces<List<PayablesDto>>(200);
        app.MapGet("/supplier-bills/billable", (Guid supplierId, HttpContext context, Payables service, DatabaseSecurityState securityState, CancellationToken cancellationToken) =>
            ValueAsync(context, securityState, (tenant, actor) => service.ListBillableAsync(tenant, actor, supplierId, cancellationToken))).WithName("ListBillableGoods").Describe().Produces<List<BillableItemDto>>(200);
        app.MapGet("/supplier-bills", (Guid? supplierId, bool? open, long? before, int? limit, HttpContext context, Payables service, DatabaseSecurityState securityState, CancellationToken cancellationToken) =>
            ValueAsync(context, securityState, (tenant, actor) => service.ListBillsAsync(tenant, actor, supplierId, open, before, limit, cancellationToken))).WithName("ListSupplierBills").Describe().Produces<List<SupplierBillDto>>(200).ProducesProblem(400);
        app.MapGet("/supplier-bills/{billId:guid}", (Guid billId, HttpContext context, Payables service, DatabaseSecurityState securityState, CancellationToken cancellationToken) =>
            ValueAsync(context, securityState, (tenant, actor) => service.GetBillAsync(tenant, actor, billId, cancellationToken))).WithName("GetSupplierBill").Describe().Produces<SupplierBillDetailDto>(200).ProducesProblem(404);
        app.MapPost("/supplier-bills", (SupplierBillRequest request, HttpContext context, Payables service, DatabaseSecurityState securityState, CancellationToken cancellationToken) =>
            DoneAsync(context, securityState, (tenant, actor) => service.PostBillAsync(tenant, actor, request, cancellationToken))).WithName("CreateSupplierBill").Describe().Produces(204).ProducesProblem(400).ProducesProblem(404).ProducesProblem(409);
        app.MapPost("/supplier-bills/{billId:guid}/reverse", (Guid billId, ReverseDocumentRequest request, HttpContext context, Payables service, DatabaseSecurityState securityState, CancellationToken cancellationToken) =>
            DoneAsync(context, securityState, (tenant, actor) => service.ReverseBillAsync(tenant, actor, billId, request, cancellationToken))).WithName("ReverseSupplierBill").Describe().Produces(204).ProducesProblem(400).ProducesProblem(404).ProducesProblem(409);

        app.MapGet("/supplier-payments", (Guid? supplierId, string? status, long? before, int? limit, HttpContext context, Payables service, DatabaseSecurityState securityState, CancellationToken cancellationToken) =>
            ValueAsync(context, securityState, (tenant, actor) => service.ListPaymentsAsync(tenant, actor, supplierId, status, before, limit, cancellationToken))).WithName("ListSupplierPayments").Describe().Produces<List<SupplierPaymentDto>>(200).ProducesProblem(400);
        app.MapPost("/supplier-payments", (SupplierPaymentRequest request, HttpContext context, Payables service, DatabaseSecurityState securityState, CancellationToken cancellationToken) =>
            DoneAsync(context, securityState, (tenant, actor) => service.AskPaymentAsync(tenant, actor, request, cancellationToken))).WithName("CreateSupplierPayment").Describe().Produces(204).ProducesProblem(400).ProducesProblem(409);
        app.MapPost("/supplier-payments/{paymentId:guid}/decision", (Guid paymentId, PaymentDecisionRequest request, HttpContext context, Payables service, DatabaseSecurityState securityState, CancellationToken cancellationToken) =>
            DoneAsync(context, securityState, (tenant, actor) => service.DecidePaymentAsync(tenant, actor, paymentId, request, cancellationToken))).WithName("DecideSupplierPayment").Describe().Produces(204).ProducesProblem(400).ProducesProblem(404).ProducesProblem(409);
        app.MapPost("/supplier-payments/{paymentId:guid}/reverse", (Guid paymentId, ReverseDocumentRequest request, HttpContext context, Payables service, DatabaseSecurityState securityState, CancellationToken cancellationToken) =>
            DoneAsync(context, securityState, (tenant, actor) => service.ReversePaymentAsync(tenant, actor, paymentId, request, cancellationToken))).WithName("ReverseSupplierPayment").Describe().Produces(204).ProducesProblem(400).ProducesProblem(404).ProducesProblem(409);

        app.MapGet("/goods-receipts/{receiptId:guid}/returnable", (Guid receiptId, HttpContext context, Payables service, DatabaseSecurityState securityState, CancellationToken cancellationToken) =>
            ValueAsync(context, securityState, (tenant, actor) => service.ListReturnableAsync(tenant, actor, receiptId, cancellationToken))).WithName("ListReturnableGoods").Describe().Produces<List<ReturnableItemDto>>(200).ProducesProblem(404);
        app.MapGet("/supplier-returns", (Guid? supplierId, long? before, int? limit, HttpContext context, Payables service, DatabaseSecurityState securityState, CancellationToken cancellationToken) =>
            ValueAsync(context, securityState, (tenant, actor) => service.ListReturnsAsync(tenant, actor, supplierId, before, limit, cancellationToken))).WithName("ListSupplierReturns").Describe().Produces<List<SupplierReturnDto>>(200).ProducesProblem(400);
        app.MapGet("/supplier-returns/{returnId:guid}", (Guid returnId, HttpContext context, Payables service, DatabaseSecurityState securityState, CancellationToken cancellationToken) =>
            ValueAsync(context, securityState, (tenant, actor) => service.GetReturnAsync(tenant, actor, returnId, cancellationToken))).WithName("GetSupplierReturn").Describe().Produces<SupplierReturnDetailDto>(200).ProducesProblem(404);
        app.MapPost("/supplier-returns", (SupplierReturnRequest request, HttpContext context, Payables service, DatabaseSecurityState securityState, CancellationToken cancellationToken) =>
            DoneAsync(context, securityState, (tenant, actor) => service.PostReturnAsync(tenant, actor, request, cancellationToken))).WithName("CreateSupplierReturn").Describe().Produces(204).ProducesProblem(400).ProducesProblem(404).ProducesProblem(409);
        app.MapPost("/supplier-returns/{returnId:guid}/reverse", (Guid returnId, ReverseDocumentRequest request, HttpContext context, Payables service, DatabaseSecurityState securityState, CancellationToken cancellationToken) =>
            DoneAsync(context, securityState, (tenant, actor) => service.ReverseReturnAsync(tenant, actor, returnId, request, cancellationToken))).WithName("ReverseSupplierReturn").Describe().Produces(204).ProducesProblem(400).ProducesProblem(404).ProducesProblem(409);
    }
}
