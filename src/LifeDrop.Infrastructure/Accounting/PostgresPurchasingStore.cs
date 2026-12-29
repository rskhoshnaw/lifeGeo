using System.Text.Json;
using LifeDrop.Application.Accounting;
using LifeDrop.Domain.Common;
using Npgsql;
using static LifeDrop.Infrastructure.Accounting.AccountingSql;

namespace LifeDrop.Infrastructure.Accounting;

// Suppliers, purchase orders and goods receipts (migrations 0106-0108).
public sealed class PostgresPurchasingStore(NpgsqlDataSource dataSource) : ErpStore(dataSource), IPurchasingStore
{
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);
    private static (string, NpgsqlTypes.NpgsqlDbType, object?)[] Reach(PurchaseReach reach) => [P("me", reach.Actor), P("staff", reach.Staff), P("prices", reach.Prices)];
    // A warehouse this person may look at.
    private const string InReach = "(@staff IS NULL OR EXISTS (SELECT 1 FROM warehouse_staff ws WHERE ws.tenant_id = o.tenant_id AND ws.warehouse_id = o.warehouse_id AND ws.user_id = @staff))";
    private const string SomeMissing = "EXISTS (SELECT 1 FROM purchase_order_items i WHERE i.tenant_id = o.tenant_id AND i.order_id = o.id AND received_quantity(i.tenant_id, i.id) < i.quantity)";

    public Task<PurchasingSummaryDto> SummaryAsync(TenantId tenantId, PurchaseReach reach, CancellationToken cancellationToken) =>
        ReadAsync(tenantId, async (transaction, company) => (await RowsAsync(Command(transaction, $"""
            SELECT (SELECT count(*)::int FROM suppliers WHERE tenant_id = @tenant AND company_id = @company AND is_active), count(*) FILTER (WHERE o.status = 'submitted' OR (o.status = 'approved' AND {SomeMissing}))::int,
                   count(*) FILTER (WHERE o.status = 'submitted')::int, count(*) FILTER (WHERE o.status = 'approved' AND {SomeMissing})::int
            FROM purchase_orders o WHERE o.tenant_id = @tenant AND o.company_id = @company AND o.status IN ('submitted', 'approved') AND {InReach}
            """, tenantId, [P("company", company), .. Reach(reach)]), r => new PurchasingSummaryDto(r.GetInt32(0), r.GetInt32(1), r.GetInt32(2), r.GetInt32(3)), cancellationToken)).Single(), cancellationToken);

    public Task<PurchasingOptionsDto> OptionsAsync(TenantId tenantId, PurchaseReach reach, Guid? receiver, bool mayReceive, CancellationToken cancellationToken) =>
        ReadAsync(tenantId, async (transaction, _) => new PurchasingOptionsDto(
            await RowsAsync(Command(transaction, """
                SELECT w.id, w.name, @receive AND (@receiver IS NULL OR EXISTS (SELECT 1 FROM warehouse_staff ws WHERE ws.tenant_id = w.tenant_id AND ws.warehouse_id = w.id AND ws.user_id = @receiver))
                FROM warehouses w WHERE w.tenant_id = @tenant AND w.status = 'active' AND w.kind = 'company' AND (@staff IS NULL OR EXISTS (SELECT 1 FROM warehouse_staff s WHERE s.tenant_id = w.tenant_id AND s.warehouse_id = w.id AND s.user_id = @staff))
                ORDER BY w.name
                """, tenantId, P("receive", mayReceive), P("receiver", receiver), P("staff", reach.Staff)), r => new PurchasingWarehouseDto(r.GetGuid(0), r.GetString(1), r.GetBoolean(2)), cancellationToken),
            await RowsAsync(Command(transaction, "SELECT id, code, name, unit, tracks_expiry FROM products WHERE tenant_id = @tenant AND status = 'active' ORDER BY code COLLATE \"C\"", tenantId),
                r => new PurchasingProductDto(r.GetGuid(0), r.GetString(1), r.GetString(2), r.GetString(3), r.GetBoolean(4)), cancellationToken)), cancellationToken);

    public Task<IReadOnlyList<SupplierDto>> ListSuppliersAsync(TenantId tenantId, PurchaseReach reach, CancellationToken cancellationToken) =>
        ReadAsync<IReadOnlyList<SupplierDto>>(tenantId, async (transaction, company) => await RowsAsync(Command(transaction, """
            SELECT s.id, s.name, s.phone, s.city, s.address, s.tax_number, s.payment_days, s.currency, s.note, s.is_active,
                   CASE WHEN @prices THEN coalesce(l.iqd, 0) END, CASE WHEN @prices THEN coalesce(l.usd, 0) END
            FROM suppliers s LEFT JOIN LATERAL (SELECT sum(amount) FILTER (WHERE currency = 'IQD') AS iqd, sum(amount) FILTER (WHERE currency = 'USD') AS usd FROM supplier_ledger x WHERE x.tenant_id = s.tenant_id AND x.supplier_id = s.id) l ON true
            WHERE s.tenant_id = @tenant AND s.company_id = @company ORDER BY s.is_active DESC, lower(s.name)
            """, tenantId, P("company", company), P("prices", reach.Prices)),
            r => new SupplierDto(r.GetGuid(0), r.GetString(1), Text(r, 2), Text(r, 3), Text(r, 4), Text(r, 5), r.IsDBNull(6) ? null : r.GetInt32(6), r.GetString(7), Text(r, 8), r.GetBoolean(9), Number(r, 10), Number(r, 11)), cancellationToken), cancellationToken);

    public async Task<LedgerResult> SaveSupplierAsync(TenantId tenantId, UserId actorId, SupplierRequest supplier, bool isNew, CancellationToken cancellationToken) =>
        (await WriteAsync<bool>(tenantId, async (transaction, company) =>
        {
            // The same new supplier again changes nothing.
            var done = await ScalarAsync(Command(transaction, isNew ? """
                INSERT INTO suppliers (id, tenant_id, company_id, name, phone, city, address, tax_number, payment_days, currency, note, is_active, created_by)
                VALUES (@id, @tenant, @company, @name, @phone, @city, @address, @tax, @days, @currency, @note, @active, @actor) ON CONFLICT (id) DO NOTHING RETURNING id
                """ : """
                UPDATE suppliers SET name = @name, phone = @phone, city = @city, address = @address, tax_number = @tax, payment_days = @days, currency = @currency, note = @note, is_active = @active, updated_at = now(), updated_by = @actor
                WHERE tenant_id = @tenant AND company_id = @company AND id = @id RETURNING id
                """, tenantId, P("company", company), P("id", supplier.Id), P("name", supplier.Name), P("phone", supplier.Phone), P("city", supplier.City), P("address", supplier.Address), P("tax", supplier.TaxNumber), P("days", (long?)supplier.PaymentDays),
                P("currency", supplier.Currency), P("note", supplier.Note), P("active", supplier.IsActive), P("actor", actorId.Value)), cancellationToken);
            if (done is null) return (isNew ? LedgerResult.Success : LedgerResult.NotFound, false);
            await AuditAsync(transaction, tenantId, actorId, isNew ? "purchasing.supplier_created" : "purchasing.supplier_changed", supplier.Id.ToString(), cancellationToken);
            return (LedgerResult.Success, true);
        }, cancellationToken)).Result;

    public Task<IReadOnlyList<SupplierStatementLineDto>?> StatementAsync(TenantId tenantId, Guid supplierId, CancellationToken cancellationToken) =>
        ReadAsync<IReadOnlyList<SupplierStatementLineDto>?>(tenantId, async (transaction, _) =>
        {
            if (await ScalarAsync(Command(transaction, "SELECT id FROM suppliers WHERE tenant_id = @tenant AND id = @id", tenantId, P("id", supplierId)), cancellationToken) is null) return null;
            return await RowsAsync(Command(transaction, """
                SELECT seq, entry_date, entry_kind, currency, amount, sum(amount) OVER (PARTITION BY currency ORDER BY seq), note, ref_id FROM supplier_ledger WHERE tenant_id = @tenant AND supplier_id = @id ORDER BY seq
                """, tenantId, P("id", supplierId)), r => new SupplierStatementLineDto(r.GetInt64(0), r.GetFieldValue<DateOnly>(1), r.GetString(2), r.GetString(3), r.GetDecimal(4), r.GetDecimal(5), Text(r, 6), r.GetGuid(7)), cancellationToken);
        }, cancellationToken);

    private const string OrderColumns = """
        SELECT o.id, o.seq, o.number, o.supplier_id, s.name, o.warehouse_id, w.name, o.currency, o.order_date, o.expected_date, o.status, CASE WHEN @prices OR o.created_by = @me THEN o.total END,
               (SELECT sum(i.quantity) FROM purchase_order_items i WHERE i.tenant_id = o.tenant_id AND i.order_id = o.id), (SELECT sum(received_quantity(i.tenant_id, i.id)) FROM purchase_order_items i WHERE i.tenant_id = o.tenant_id AND i.order_id = o.id),
               o.note, o.version, c.email, a.email, o.approved_at, (SELECT f.email FROM approval_requests q JOIN approval_decisions d ON d.tenant_id = q.tenant_id AND d.request_id = q.id JOIN users f ON f.tenant_id = d.tenant_id AND f.id = d.decided_by WHERE q.tenant_id = o.tenant_id AND coalesce(q.order_id, q.payment_id) = o.id AND q.status = 'submitted' AND d.level = 1)
        FROM purchase_orders o JOIN suppliers s ON s.tenant_id = o.tenant_id AND s.id = o.supplier_id JOIN warehouses w ON w.tenant_id = o.tenant_id AND w.id = o.warehouse_id
        LEFT JOIN users c ON c.tenant_id = o.tenant_id AND c.id = o.created_by LEFT JOIN users a ON a.tenant_id = o.tenant_id AND a.id = o.approved_by
        """;
    private static PurchaseOrderDto Order(NpgsqlDataReader r) => new(r.GetGuid(0), r.GetInt64(1), r.GetString(2), r.GetGuid(3), r.GetString(4), r.GetGuid(5), r.GetString(6), r.GetString(7), r.GetFieldValue<DateOnly>(8), Day(r, 9), r.GetString(10), Number(r, 11),
        r.GetDecimal(12), r.GetDecimal(13), Text(r, 14), r.GetInt32(15), Text(r, 16), Text(r, 17), r.IsDBNull(18) ? null : r.GetFieldValue<DateTimeOffset>(18), Text(r, 19));

    public Task<IReadOnlyList<PurchaseOrderDto>> ListOrdersAsync(TenantId tenantId, PurchaseReach reach, PurchaseFilter filter, CancellationToken cancellationToken) =>
        ReadAsync<IReadOnlyList<PurchaseOrderDto>>(tenantId, async (transaction, company) => await RowsAsync(Command(transaction, $"""
            {OrderColumns} WHERE o.tenant_id = @tenant AND o.company_id = @company AND {InReach} AND (@before IS NULL OR o.seq < @before) AND (@supplier IS NULL OR o.supplier_id = @supplier) AND (@warehouse IS NULL OR o.warehouse_id = @warehouse)
              AND (@status IS NULL OR o.status = @status OR (@status = 'receivable' AND o.status = 'approved' AND {SomeMissing})) AND (@q IS NULL OR position(lower(@q) IN lower(o.number || ' ' || s.name)) > 0)
            ORDER BY o.seq DESC LIMIT @limit
            """, tenantId, [P("company", company), .. Reach(reach), P("before", filter.Before), P("supplier", filter.SupplierId), P("warehouse", filter.WarehouseId), P("status", filter.Status), P("q", filter.Query), P("limit", (long)filter.Limit)]),
            Order, cancellationToken), cancellationToken);

    public Task<PurchaseOrderDetailDto?> GetOrderAsync(TenantId tenantId, PurchaseReach reach, Guid orderId, CancellationToken cancellationToken) =>
        ReadAsync(tenantId, async (transaction, _) =>
        {
            if ((await RowsAsync(Command(transaction, $"{OrderColumns} WHERE o.tenant_id = @tenant AND o.id = @id AND {InReach}", tenantId, [P("id", orderId), .. Reach(reach)]), Order, cancellationToken)).SingleOrDefault() is not { } order) return null;
            var items = await RowsAsync(Command(transaction, """
                SELECT i.id, i.product_id, p.code, p.name, p.unit, p.tracks_expiry, i.quantity, received_quantity(i.tenant_id, i.id), CASE WHEN @prices THEN i.unit_price END
                FROM purchase_order_items i JOIN products p ON p.tenant_id = i.tenant_id AND p.id = i.product_id WHERE i.tenant_id = @tenant AND i.order_id = @id ORDER BY i.line_no
                """, tenantId, P("id", orderId), P("prices", order.Total is not null)),
                r => new PurchaseOrderItemDto(r.GetGuid(0), r.GetGuid(1), r.GetString(2), r.GetString(3), r.GetString(4), r.GetBoolean(5), r.GetDecimal(6), r.GetDecimal(7), Number(r, 8)), cancellationToken);
            var events = await RowsAsync(Command(transaction, "SELECT e.action, e.note, u.email, e.created_at FROM purchase_order_events e LEFT JOIN users u ON u.tenant_id = e.tenant_id AND u.id = e.actor_id WHERE e.tenant_id = @tenant AND e.order_id = @id ORDER BY e.id",
                tenantId, P("id", orderId)), r => new PurchaseOrderEventDto(r.GetString(0), Text(r, 1), Text(r, 2), r.GetFieldValue<DateTimeOffset>(3)), cancellationToken);
            return new PurchaseOrderDetailDto(order, items, events);
        }, cancellationToken);

    public async Task<LedgerResult> SaveOrderAsync(TenantId tenantId, UserId actorId, PurchaseOrderRequest order, CancellationToken cancellationToken) =>
        (await WriteAsync<bool>(tenantId, async (transaction, company) =>
        {
            var version = await ScalarAsync(Command(transaction, "SELECT save_purchase_order(@tenant, @company, @id, @version::int, @supplier, @warehouse, @currency, @day, @expected, @note, @items::jsonb, @actor)", tenantId, P("company", company), P("id", order.Id),
                P("version", (long?)order.Version), P("supplier", order.SupplierId), P("warehouse", order.WarehouseId), P("currency", order.Currency), P("day", order.Date), P("expected", order.ExpectedDate), P("note", order.Note),
                P("items", JsonSerializer.Serialize(order.Items, Json)), P("actor", actorId.Value)), cancellationToken);
            if (version is null) return (LedgerResult.NotFound, false);
            await AuditAsync(transaction, tenantId, actorId, "purchasing.order_saved", order.Id.ToString(), cancellationToken);
            return (LedgerResult.Success, true);
        }, cancellationToken)).Result;

    public async Task<LedgerResult> SetOrderStatusAsync(TenantId tenantId, UserId actorId, Guid orderId, string status, string? note, int version, CancellationToken cancellationToken) =>
        (await WriteAsync<bool>(tenantId, async (transaction, _) =>
        {
            var done = await ScalarAsync(Command(transaction, "SELECT set_purchase_order_status(@tenant, @id, @version::int, @status, @note, @actor)", tenantId, P("id", orderId), P("version", (long?)version), P("status", status), P("note", note), P("actor", actorId.Value)), cancellationToken);
            if (done is null) return (LedgerResult.NotFound, false);
            if (done is true) await AuditAsync(transaction, tenantId, actorId, $"purchasing.order_{await ScalarAsync(Command(transaction, "SELECT approval_word(@tenant, @id, @status)", tenantId, P("id", orderId), P("status", status)), cancellationToken)}", orderId.ToString(), cancellationToken);
            return (LedgerResult.Success, true);
        }, cancellationToken)).Result;

    public async Task<LedgerResult> ChangeQuantityAsync(TenantId tenantId, UserId actorId, Guid orderId, Guid itemId, decimal quantity, string reason, CancellationToken cancellationToken) =>
        (await WriteAsync<bool>(tenantId, async (transaction, _) =>
        {
            var done = await ScalarAsync(Command(transaction, "SELECT change_purchase_order_quantity(@tenant, @id, @item, @quantity, @reason, @actor)", tenantId, P("id", orderId), P("item", itemId), P("quantity", quantity), P("reason", reason), P("actor", actorId.Value)), cancellationToken);
            if (done is null) return (LedgerResult.NotFound, false);
            if (done is true) await AuditAsync(transaction, tenantId, actorId, "purchasing.order_quantity_changed", orderId.ToString(), cancellationToken);
            return (LedgerResult.Success, true);
        }, cancellationToken)).Result;

    // "o" is the receipt here, so the same rule about the warehouse fits.
    private const string ReceiptColumns = """
        SELECT o.id, o.seq, o.number, o.order_id, po.number, s.name, o.warehouse_id, w.name, o.receipt_date, o.delivery_note, o.note, q.good, q.damaged, u.email, o.reverses_id, b.id
        FROM goods_receipts o JOIN purchase_orders po ON po.tenant_id = o.tenant_id AND po.id = o.order_id JOIN suppliers s ON s.tenant_id = o.tenant_id AND s.id = o.supplier_id JOIN warehouses w ON w.tenant_id = o.tenant_id AND w.id = o.warehouse_id
        JOIN LATERAL (SELECT sum(i.quantity) AS good, sum(i.damaged_quantity) AS damaged FROM goods_receipt_items i WHERE i.tenant_id = o.tenant_id AND i.receipt_id = o.id) q ON true
        LEFT JOIN users u ON u.tenant_id = o.tenant_id AND u.id = o.created_by LEFT JOIN goods_receipts b ON b.tenant_id = o.tenant_id AND b.reverses_id = o.id
        """;
    private static GoodsReceiptDto Receipt(NpgsqlDataReader r) => new(r.GetGuid(0), r.GetInt64(1), r.GetString(2), r.GetGuid(3), r.GetString(4), r.GetString(5), r.GetGuid(6), r.GetString(7), r.GetFieldValue<DateOnly>(8), Text(r, 9), Text(r, 10), r.GetDecimal(11),
        r.GetDecimal(12), Text(r, 13), Id(r, 14), Id(r, 15));

    public Task<IReadOnlyList<GoodsReceiptDto>> ListReceiptsAsync(TenantId tenantId, PurchaseReach reach, Guid? orderId, Guid? supplierId, Guid? warehouseId, long? before, int limit, CancellationToken cancellationToken) =>
        ReadAsync<IReadOnlyList<GoodsReceiptDto>>(tenantId, async (transaction, company) => await RowsAsync(Command(transaction, $"""
            {ReceiptColumns} WHERE o.tenant_id = @tenant AND o.company_id = @company AND {InReach} AND (@before IS NULL OR o.seq < @before) AND (@order IS NULL OR o.order_id = @order) AND (@supplier IS NULL OR o.supplier_id = @supplier)
              AND (@warehouse IS NULL OR o.warehouse_id = @warehouse) ORDER BY o.seq DESC LIMIT @limit
            """, tenantId, P("company", company), P("staff", reach.Staff), P("before", before), P("order", orderId), P("supplier", supplierId), P("warehouse", warehouseId), P("limit", (long)limit)), Receipt, cancellationToken), cancellationToken);

    public Task<GoodsReceiptDetailDto?> GetReceiptAsync(TenantId tenantId, PurchaseReach reach, Guid receiptId, CancellationToken cancellationToken) =>
        ReadAsync(tenantId, async (transaction, _) =>
        {
            if ((await RowsAsync(Command(transaction, $"{ReceiptColumns} WHERE o.tenant_id = @tenant AND o.id = @id AND {InReach}", tenantId, P("id", receiptId), P("staff", reach.Staff)), Receipt, cancellationToken)).SingleOrDefault() is not { } receipt) return null;
            return new GoodsReceiptDetailDto(receipt, await RowsAsync(Command(transaction, """
                SELECT i.id, i.product_id, p.code, p.name, p.unit, i.batch_number, i.expiry_date, i.quantity, i.damaged_quantity FROM goods_receipt_items i JOIN products p ON p.tenant_id = i.tenant_id AND p.id = i.product_id
                WHERE i.tenant_id = @tenant AND i.receipt_id = @id ORDER BY i.line_no
                """, tenantId, P("id", receiptId)), r => new GoodsReceiptItemDto(r.GetGuid(0), r.GetGuid(1), r.GetString(2), r.GetString(3), r.GetString(4), Text(r, 5), Day(r, 6), r.GetDecimal(7), r.GetDecimal(8)), cancellationToken));
        }, cancellationToken);

    // NotFound when the document does not exist or stands in a warehouse where this user does not work.
    private static async Task<bool> MayReceiveAsync(NpgsqlTransaction transaction, TenantId tenantId, string table, Guid id, Guid? receiver, CancellationToken cancellationToken) =>
        await ScalarAsync(Command(transaction, $"SELECT id FROM {table} o WHERE o.tenant_id = @tenant AND o.id = @id AND {InReach}", tenantId, P("id", id), P("staff", receiver)), cancellationToken) is not null;

    public async Task<LedgerResult> ReceiveAsync(TenantId tenantId, UserId actorId, Guid? receiver, GoodsReceiptRequest receipt, CancellationToken cancellationToken) =>
        (await WriteAsync<bool>(tenantId, async (transaction, _) =>
        {
            if (!await MayReceiveAsync(transaction, tenantId, "purchase_orders", receipt.OrderId, receiver, cancellationToken)) return (LedgerResult.NotFound, false);
            await ScalarAsync(Command(transaction, "SELECT post_goods_receipt(@tenant, @id, @order, @day, @delivery, @note, @items::jsonb, @actor)", tenantId, P("id", receipt.Id), P("order", receipt.OrderId), P("day", receipt.Date),
                P("delivery", receipt.DeliveryNote), P("note", receipt.Note), P("items", JsonSerializer.Serialize(receipt.Items, Json)), P("actor", actorId.Value)), cancellationToken);
            await AuditAsync(transaction, tenantId, actorId, "purchasing.goods_received", receipt.Id.ToString(), cancellationToken);
            return (LedgerResult.Success, true);
        }, cancellationToken)).Result;

    public async Task<LedgerResult> ReverseReceiptAsync(TenantId tenantId, UserId actorId, Guid? receiver, Guid receiptId, ReverseDocumentRequest request, CancellationToken cancellationToken) =>
        (await WriteAsync<bool>(tenantId, async (transaction, _) =>
        {
            if (!await MayReceiveAsync(transaction, tenantId, "goods_receipts", receiptId, receiver, cancellationToken)) return (LedgerResult.NotFound, false);
            await ScalarAsync(Command(transaction, "SELECT reverse_goods_receipt(@tenant, @id, @receipt, @day, @reason, @actor)", tenantId, P("id", request.Id), P("receipt", receiptId), P("day", request.Date), P("reason", request.Reason), P("actor", actorId.Value)), cancellationToken);
            await AuditAsync(transaction, tenantId, actorId, "purchasing.goods_receipt_reversed", receiptId.ToString(), cancellationToken);
            return (LedgerResult.Success, true);
        }, cancellationToken)).Result;
}
