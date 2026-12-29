using LifeDrop.Application.Accounting;
using static LifeDrop.API.Endpoints.TreasuryEndpoints;

namespace LifeDrop.API.Endpoints;

// Suppliers, purchase orders and goods receipts (steps 5.151-5.153, docs/ERP-DESIGN.md).
public static class PurchasingEndpoints
{
    public static void MapPurchasingEndpoints(this WebApplication app)
    {
        app.MapGet("/purchasing/summary", (HttpContext context, Purchasing purchasing, DatabaseSecurityState securityState, CancellationToken cancellationToken) =>
            ValueAsync(context, securityState, (tenant, actor) => purchasing.SummaryAsync(tenant, actor, cancellationToken))).WithName("GetPurchasingSummary").Describe().Produces<PurchasingSummaryDto>(200);
        app.MapGet("/purchasing/options", (HttpContext context, Purchasing purchasing, DatabaseSecurityState securityState, CancellationToken cancellationToken) =>
            ValueAsync(context, securityState, (tenant, actor) => purchasing.OptionsAsync(tenant, actor, cancellationToken))).WithName("GetPurchasingOptions").Describe().Produces<PurchasingOptionsDto>(200);

        app.MapGet("/suppliers", (HttpContext context, Purchasing purchasing, DatabaseSecurityState securityState, CancellationToken cancellationToken) =>
            ValueAsync(context, securityState, (tenant, actor) => purchasing.ListSuppliersAsync(tenant, actor, cancellationToken))).WithName("ListSuppliers").Describe().Produces<List<SupplierDto>>(200);
        app.MapPost("/suppliers", (SupplierRequest request, HttpContext context, Purchasing purchasing, DatabaseSecurityState securityState, CancellationToken cancellationToken) =>
            DoneAsync(context, securityState, (tenant, actor) => purchasing.SaveSupplierAsync(tenant, actor, request, true, cancellationToken))).WithName("CreateSupplier").Describe().Produces(204).ProducesProblem(400).ProducesProblem(409);
        app.MapPut("/suppliers/{supplierId:guid}", (Guid supplierId, SupplierRequest request, HttpContext context, Purchasing purchasing, DatabaseSecurityState securityState, CancellationToken cancellationToken) =>
            DoneAsync(context, securityState, (tenant, actor) => purchasing.SaveSupplierAsync(tenant, actor, request with { Id = supplierId }, false, cancellationToken))).WithName("UpdateSupplier").Describe().Produces(204).ProducesProblem(400).ProducesProblem(404).ProducesProblem(409);
        app.MapGet("/suppliers/{supplierId:guid}/statement", (Guid supplierId, HttpContext context, Purchasing purchasing, DatabaseSecurityState securityState, CancellationToken cancellationToken) =>
            ValueAsync(context, securityState, (tenant, actor) => purchasing.StatementAsync(tenant, actor, supplierId, cancellationToken))).WithName("GetSupplierStatement").Describe().Produces<List<SupplierStatementLineDto>>(200).ProducesProblem(404);

        app.MapGet("/purchase-orders", (string? status, Guid? supplierId, Guid? warehouseId, string? q, long? before, int? limit, HttpContext context, Purchasing purchasing, DatabaseSecurityState securityState, CancellationToken cancellationToken) =>
            ValueAsync(context, securityState, (tenant, actor) => purchasing.ListOrdersAsync(tenant, actor, status, supplierId, warehouseId, q, before, limit, cancellationToken))).WithName("ListPurchaseOrders").Describe().Produces<List<PurchaseOrderDto>>(200).ProducesProblem(400);
        app.MapGet("/purchase-orders/{orderId:guid}", (Guid orderId, HttpContext context, Purchasing purchasing, DatabaseSecurityState securityState, CancellationToken cancellationToken) =>
            ValueAsync(context, securityState, (tenant, actor) => purchasing.GetOrderAsync(tenant, actor, orderId, cancellationToken))).WithName("GetPurchaseOrder").Describe().Produces<PurchaseOrderDetailDto>(200).ProducesProblem(404);
        app.MapPut("/purchase-orders", (PurchaseOrderRequest request, HttpContext context, Purchasing purchasing, DatabaseSecurityState securityState, CancellationToken cancellationToken) =>
            DoneAsync(context, securityState, (tenant, actor) => purchasing.SaveOrderAsync(tenant, actor, request, cancellationToken))).WithName("SavePurchaseOrder").Describe().Produces(204).ProducesProblem(400).ProducesProblem(404).ProducesProblem(409);
        app.MapPost("/purchase-orders/{orderId:guid}/status", (Guid orderId, PurchaseStatusRequest request, HttpContext context, Purchasing purchasing, DatabaseSecurityState securityState, CancellationToken cancellationToken) =>
            DoneAsync(context, securityState, (tenant, actor) => purchasing.SetOrderStatusAsync(tenant, actor, orderId, request, cancellationToken))).WithName("SetPurchaseOrderStatus").Describe().Produces(204).ProducesProblem(400).ProducesProblem(404).ProducesProblem(409);
        app.MapPost("/purchase-orders/{orderId:guid}/items/{itemId:guid}/quantity", (Guid orderId, Guid itemId, PurchaseQuantityRequest request, HttpContext context, Purchasing purchasing, DatabaseSecurityState securityState, CancellationToken cancellationToken) =>
            DoneAsync(context, securityState, (tenant, actor) => purchasing.ChangeQuantityAsync(tenant, actor, orderId, itemId, request, cancellationToken))).WithName("ChangePurchaseOrderQuantity").Describe().Produces(204).ProducesProblem(400).ProducesProblem(404).ProducesProblem(409);

        app.MapGet("/goods-receipts", (Guid? orderId, Guid? supplierId, Guid? warehouseId, long? before, int? limit, HttpContext context, Purchasing purchasing, DatabaseSecurityState securityState, CancellationToken cancellationToken) =>
            ValueAsync(context, securityState, (tenant, actor) => purchasing.ListReceiptsAsync(tenant, actor, orderId, supplierId, warehouseId, before, limit, cancellationToken))).WithName("ListGoodsReceipts").Describe().Produces<List<GoodsReceiptDto>>(200).ProducesProblem(400);
        app.MapGet("/goods-receipts/{receiptId:guid}", (Guid receiptId, HttpContext context, Purchasing purchasing, DatabaseSecurityState securityState, CancellationToken cancellationToken) =>
            ValueAsync(context, securityState, (tenant, actor) => purchasing.GetReceiptAsync(tenant, actor, receiptId, cancellationToken))).WithName("GetGoodsReceipt").Describe().Produces<GoodsReceiptDetailDto>(200).ProducesProblem(404);
        app.MapPost("/goods-receipts", (GoodsReceiptRequest request, HttpContext context, Purchasing purchasing, DatabaseSecurityState securityState, CancellationToken cancellationToken) =>
            DoneAsync(context, securityState, (tenant, actor) => purchasing.ReceiveAsync(tenant, actor, request, cancellationToken))).WithName("CreateGoodsReceipt").Describe().Produces(204).ProducesProblem(400).ProducesProblem(404).ProducesProblem(409);
        app.MapPost("/goods-receipts/{receiptId:guid}/reverse", (Guid receiptId, ReverseDocumentRequest request, HttpContext context, Purchasing purchasing, DatabaseSecurityState securityState, CancellationToken cancellationToken) =>
            DoneAsync(context, securityState, (tenant, actor) => purchasing.ReverseReceiptAsync(tenant, actor, receiptId, request, cancellationToken))).WithName("ReverseGoodsReceipt").Describe().Produces(204).ProducesProblem(400).ProducesProblem(404).ProducesProblem(409);
    }
}
