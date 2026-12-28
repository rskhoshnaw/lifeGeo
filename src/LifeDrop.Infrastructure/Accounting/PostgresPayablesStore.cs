using System.Text.Json;
using LifeDrop.Application.Accounting;
using LifeDrop.Domain.Common;
using Npgsql;
using static LifeDrop.Infrastructure.Accounting.AccountingSql;

namespace LifeDrop.Infrastructure.Accounting;

// Bills, payments and returns of suppliers (migrations 0110-0112).
public sealed class PostgresPayablesStore(NpgsqlDataSource dataSource) : ErpStore(dataSource), IPayablesStore
{
    private static string Json<T>(IReadOnlyList<T>? rows) => JsonSerializer.Serialize(rows ?? [], JsonSerializerOptions.Web);

    // One document of the database, with its audit row; null from the function means there is no such thing to write on.
    private async Task<LedgerResult> DocumentAsync(TenantId tenantId, UserId actorId, string audit, Guid id, string call, (string, NpgsqlTypes.NpgsqlDbType, object?)[] values, CancellationToken cancellationToken) =>
        (await WriteAsync<bool>(tenantId, async (transaction, company) =>
        {
            var done = await ScalarAsync(Command(transaction, $"SELECT {call}", tenantId, [.. values, P("company", company), P("actor", actorId.Value)]), cancellationToken);
            if (done is null) return (LedgerResult.NotFound, false);
            // The first of two approvals is not yet the approval of the payment.
            if (audit == "purchasing.payment_approved") audit = $"purchasing.payment_{await ScalarAsync(Command(transaction, "SELECT approval_word(@tenant, @id, 'approved')", tenantId, P("id", id)), cancellationToken)}";
            if (done is not false) await AuditAsync(transaction, tenantId, actorId, audit, id.ToString(), cancellationToken);
            return (LedgerResult.Success, true);
        }, cancellationToken)).Result;

    private Task<LedgerResult> ReverseAsync(TenantId tenantId, UserId actorId, string what, Guid of, ReverseDocumentRequest request, CancellationToken cancellationToken) =>
        DocumentAsync(tenantId, actorId, $"purchasing.{what}_reversed", of, $"reverse_{what}(@tenant, @id, @of, @day, @reason, @actor)", [P("id", request.Id), P("of", of), P("day", request.Date), P("reason", request.Reason)], cancellationToken);

    public Task<IReadOnlyList<PayablesDto>> PayablesAsync(TenantId tenantId, DateOnly today, CancellationToken cancellationToken) =>
        ReadAsync<IReadOnlyList<PayablesDto>>(tenantId, async (transaction, company) => await RowsAsync(Command(transaction, """
            SELECT x.currency, coalesce(o.owed, 0), coalesce(o.owed, 0) - x.balance, coalesce(o.overdue, 0), coalesce(o.week, 0)
            FROM (SELECT currency, sum(amount) AS balance FROM supplier_ledger WHERE tenant_id = @tenant AND company_id = @company GROUP BY currency) x
            LEFT JOIN (SELECT currency, sum(remaining) AS owed, sum(remaining) FILTER (WHERE due_date < @today) AS overdue, sum(remaining) FILTER (WHERE due_date BETWEEN @today AND @today + 6) AS week FROM supplier_open_items(@tenant, @company) GROUP BY currency) o USING (currency)
            ORDER BY x.currency
            """, tenantId, P("company", company), P("today", today)), r => new PayablesDto(r.GetString(0), r.GetDecimal(1), r.GetDecimal(2), r.GetDecimal(3), r.GetDecimal(4)), cancellationToken), cancellationToken);

    public async Task<LedgerResult> SetOpeningAsync(TenantId tenantId, UserId actorId, Guid supplierId, string currency, decimal amount, CancellationToken cancellationToken) =>
        (await WriteAsync(tenantId, async (transaction, company) =>
        {
            if (await ScalarAsync(Command(transaction, "SELECT set_supplier_opening(@tenant, @company, @id, @currency, @amount, @actor)", tenantId, P("company", company), P("id", supplierId), P("currency", currency), P("amount", amount), P("actor", actorId.Value)), cancellationToken) is null)
                return (LedgerResult.NotFound, false);
            await AuditAsync(transaction, tenantId, actorId, "purchasing.supplier_opening", supplierId.ToString(), cancellationToken);
            return (LedgerResult.Success, true);
        }, cancellationToken)).Result;

    public Task<IReadOnlyList<BillableItemDto>> ListBillableAsync(TenantId tenantId, Guid supplierId, CancellationToken cancellationToken) =>
        ReadAsync<IReadOnlyList<BillableItemDto>>(tenantId, async (transaction, _) => await RowsAsync(Command(transaction, """
            SELECT i.id, r.id, r.number, r.receipt_date, o.number, o.currency, p.id, p.code, p.name, p.unit, i.batch_number, i.quantity + i.damaged_quantity, billable_quantity(i.tenant_id, i.id), oi.unit_price
            FROM goods_receipts r JOIN goods_receipt_items i ON i.tenant_id = r.tenant_id AND i.receipt_id = r.id JOIN purchase_orders o ON o.tenant_id = r.tenant_id AND o.id = r.order_id
            JOIN purchase_order_items oi ON oi.tenant_id = i.tenant_id AND oi.id = i.order_item_id JOIN products p ON p.tenant_id = i.tenant_id AND p.id = i.product_id
            WHERE r.tenant_id = @tenant AND r.supplier_id = @supplier AND r.reverses_id IS NULL AND NOT EXISTS (SELECT 1 FROM goods_receipts b WHERE b.tenant_id = r.tenant_id AND b.reverses_id = r.id) AND billable_quantity(i.tenant_id, i.id) > 0
            ORDER BY r.seq, i.line_no
            """, tenantId, P("supplier", supplierId)),
            r => new BillableItemDto(r.GetGuid(0), r.GetGuid(1), r.GetString(2), r.GetFieldValue<DateOnly>(3), r.GetString(4), r.GetString(5), r.GetGuid(6), r.GetString(7), r.GetString(8), r.GetString(9), Text(r, 10), r.GetDecimal(11), r.GetDecimal(12), r.GetDecimal(13)), cancellationToken), cancellationToken);

    private const string BillColumns = """
        SELECT b.id, b.seq, b.number, b.supplier_id, s.name, b.supplier_number, b.bill_date, b.due_date, b.currency, b.total, o.remaining, b.note, u.email, b.reverses_id, r.id
        FROM supplier_bills b JOIN suppliers s ON s.tenant_id = b.tenant_id AND s.id = b.supplier_id LEFT JOIN users u ON u.tenant_id = b.tenant_id AND u.id = b.created_by LEFT JOIN supplier_bills r ON r.tenant_id = b.tenant_id AND r.reverses_id = b.id
        LEFT JOIN supplier_open_items(@tenant, @company) o ON o.ref_id = b.id
        """;
    private static SupplierBillDto Bill(NpgsqlDataReader r) => new(r.GetGuid(0), r.GetInt64(1), r.GetString(2), r.GetGuid(3), r.GetString(4), r.GetString(5), r.GetFieldValue<DateOnly>(6), r.GetFieldValue<DateOnly>(7), r.GetString(8), r.GetDecimal(9), Number(r, 10), Text(r, 11),
        Text(r, 12), Id(r, 13), Id(r, 14));

    public Task<IReadOnlyList<SupplierBillDto>> ListBillsAsync(TenantId tenantId, Guid? supplierId, bool onlyOpen, long? before, int limit, CancellationToken cancellationToken) =>
        ReadAsync<IReadOnlyList<SupplierBillDto>>(tenantId, async (transaction, company) => await RowsAsync(Command(transaction, $"""
            {BillColumns} WHERE b.tenant_id = @tenant AND b.company_id = @company AND (@supplier IS NULL OR b.supplier_id = @supplier) AND (NOT @open OR o.remaining > 0) AND (@before IS NULL OR b.seq < @before) ORDER BY b.seq DESC LIMIT @limit
            """, tenantId, P("company", company), P("supplier", supplierId), P("open", onlyOpen), P("before", before), P("limit", (long)limit)), Bill, cancellationToken), cancellationToken);

    public Task<SupplierBillDetailDto?> GetBillAsync(TenantId tenantId, Guid billId, CancellationToken cancellationToken) =>
        ReadAsync(tenantId, async (transaction, company) =>
        {
            if ((await RowsAsync(Command(transaction, $"{BillColumns} WHERE b.tenant_id = @tenant AND b.id = @id", tenantId, P("company", company), P("id", billId)), Bill, cancellationToken)).SingleOrDefault() is not { } bill) return null;
            var items = await RowsAsync(Command(transaction, """
                SELECT p.code, p.name, p.unit, r.number, o.number, i.quantity, i.unit_price, i.amount, oi.unit_price, o.currency
                FROM supplier_bill_items i JOIN products p ON p.tenant_id = i.tenant_id AND p.id = i.product_id JOIN goods_receipt_items g ON g.tenant_id = i.tenant_id AND g.id = i.receipt_item_id JOIN goods_receipts r ON r.tenant_id = g.tenant_id AND r.id = g.receipt_id
                JOIN purchase_order_items oi ON oi.tenant_id = g.tenant_id AND oi.id = g.order_item_id JOIN purchase_orders o ON o.tenant_id = r.tenant_id AND o.id = r.order_id
                WHERE i.tenant_id = @tenant AND i.bill_id = @id ORDER BY i.line_no
                """, tenantId, P("id", billId)),
                r => new SupplierBillItemDto(r.GetString(0), r.GetString(1), r.GetString(2), r.GetString(3), r.GetString(4), r.GetDecimal(5), r.GetDecimal(6), r.GetDecimal(7), r.GetDecimal(8), r.GetString(9)), cancellationToken);
            var costs = await RowsAsync(Command(transaction, "SELECT c.kind, r.number, c.amount, c.note FROM landed_costs c JOIN goods_receipts r ON r.tenant_id = c.tenant_id AND r.id = c.receipt_id WHERE c.tenant_id = @tenant AND c.bill_id = @id ORDER BY c.line_no",
                tenantId, P("id", billId)), r => new LandedCostDto(r.GetString(0), r.GetString(1), r.GetDecimal(2), Text(r, 3)), cancellationToken);
            return new SupplierBillDetailDto(bill, items, costs);
        }, cancellationToken);

    public Task<LedgerResult> PostBillAsync(TenantId tenantId, UserId actorId, SupplierBillRequest bill, CancellationToken cancellationToken) =>
        DocumentAsync(tenantId, actorId, "purchasing.bill_posted", bill.Id, "post_supplier_bill(@tenant, @company, @id, @supplier, @supplier_number, @day, @due, @currency, @note, @items::jsonb, @costs::jsonb, @actor)",
            [P("id", bill.Id), P("supplier", bill.SupplierId), P("supplier_number", bill.SupplierNumber), P("day", bill.Date), P("due", bill.DueDate), P("currency", bill.Currency), P("note", bill.Note), P("items", Json(bill.Items)), P("costs", Json(bill.Costs))], cancellationToken);

    public Task<LedgerResult> ReverseBillAsync(TenantId tenantId, UserId actorId, Guid billId, ReverseDocumentRequest request, CancellationToken cancellationToken) => ReverseAsync(tenantId, actorId, "supplier_bill", billId, request, cancellationToken);

    public Task<IReadOnlyList<SupplierPaymentDto>> ListPaymentsAsync(TenantId tenantId, Guid? supplierId, string? status, long? before, int limit, CancellationToken cancellationToken) =>
        ReadAsync<IReadOnlyList<SupplierPaymentDto>>(tenantId, async (transaction, company) => await RowsAsync(Command(transaction, """
            SELECT p.id, p.seq, p.number, p.supplier_id, s.name, b.number, a.name, p.currency, p.amount, p.settled_currency, p.settled_amount, p.payment_date, p.reference, p.note, p.status, d.email, p.decided_at, p.decision_note, c.email, p.reverses_id, r.id,
              (SELECT f.email FROM approval_requests q JOIN approval_decisions d ON d.tenant_id = q.tenant_id AND d.request_id = q.id JOIN users f ON f.tenant_id = d.tenant_id AND f.id = d.decided_by WHERE q.tenant_id = p.tenant_id AND coalesce(q.order_id, q.payment_id) = p.id AND q.status = 'submitted' AND d.level = 1)
            FROM supplier_payments p JOIN suppliers s ON s.tenant_id = p.tenant_id AND s.id = p.supplier_id JOIN money_accounts a ON a.tenant_id = p.tenant_id AND a.id = p.account_id LEFT JOIN supplier_bills b ON b.tenant_id = p.tenant_id AND b.id = p.bill_id
            LEFT JOIN users c ON c.tenant_id = p.tenant_id AND c.id = p.created_by LEFT JOIN users d ON d.tenant_id = p.tenant_id AND d.id = p.decided_by LEFT JOIN supplier_payments r ON r.tenant_id = p.tenant_id AND r.reverses_id = p.id
            WHERE p.tenant_id = @tenant AND p.company_id = @company AND (@supplier IS NULL OR p.supplier_id = @supplier) AND (@status IS NULL OR p.status = @status) AND (@before IS NULL OR p.seq < @before) ORDER BY p.seq DESC LIMIT @limit
            """, tenantId, P("company", company), P("supplier", supplierId), P("status", status), P("before", before), P("limit", (long)limit)),
            r => new SupplierPaymentDto(r.GetGuid(0), r.GetInt64(1), r.GetString(2), r.GetGuid(3), r.GetString(4), Text(r, 5), r.GetString(6), r.GetString(7), r.GetDecimal(8), r.GetString(9), r.GetDecimal(10), r.GetFieldValue<DateOnly>(11), Text(r, 12), Text(r, 13),
                r.GetString(14), Text(r, 15), r.IsDBNull(16) ? null : r.GetFieldValue<DateTimeOffset>(16), Text(r, 17), Text(r, 18), Id(r, 19), Id(r, 20), Text(r, 21)), cancellationToken), cancellationToken);

    public Task<LedgerResult> AskPaymentAsync(TenantId tenantId, UserId actorId, SupplierPaymentRequest payment, CancellationToken cancellationToken) =>
        DocumentAsync(tenantId, actorId, "purchasing.payment_asked", payment.Id, "ask_supplier_payment(@tenant, @company, @id, @supplier, @bill, @account, @amount, @settled_currency, @settled, @day, @reference, @note, @actor)",
            [P("id", payment.Id), P("supplier", payment.SupplierId), P("bill", payment.BillId), P("account", payment.AccountId), P("amount", payment.Amount), P("settled_currency", payment.SettledCurrency), P("settled", payment.SettledAmount), P("day", payment.Date),
             P("reference", payment.Reference), P("note", payment.Note)], cancellationToken);

    public Task<LedgerResult> DecidePaymentAsync(TenantId tenantId, UserId actorId, Guid paymentId, string status, string? note, CancellationToken cancellationToken) =>
        DocumentAsync(tenantId, actorId, $"purchasing.payment_{status}", paymentId, "decide_supplier_payment(@tenant, @id, @status, @note, @actor)", [P("id", paymentId), P("status", status), P("note", note)], cancellationToken);

    public Task<LedgerResult> ReversePaymentAsync(TenantId tenantId, UserId actorId, Guid paymentId, ReverseDocumentRequest request, CancellationToken cancellationToken) => ReverseAsync(tenantId, actorId, "supplier_payment", paymentId, request, cancellationToken);

    public Task<IReadOnlyList<ReturnableItemDto>?> ListReturnableAsync(TenantId tenantId, Guid receiptId, CancellationToken cancellationToken) =>
        ReadAsync<IReadOnlyList<ReturnableItemDto>?>(tenantId, async (transaction, _) =>
        {
            if (await ScalarAsync(Command(transaction, "SELECT id FROM goods_receipts r WHERE tenant_id = @tenant AND id = @id AND reverses_id IS NULL AND NOT EXISTS (SELECT 1 FROM goods_receipts b WHERE b.tenant_id = r.tenant_id AND b.reverses_id = r.id)", tenantId,
                P("id", receiptId)), cancellationToken) is null) return null;
            return await RowsAsync(Command(transaction, """
                SELECT i.id, p.code, p.name, p.unit, i.batch_number, i.expiry_date, i.quantity - coalesce(back.good, 0), i.damaged_quantity - coalesce(back.damaged, 0), billable_quantity(i.tenant_id, i.id), coalesce(s.quantity, 0), coalesce(bill.unit_price, oi.unit_price), o.currency
                FROM goods_receipt_items i JOIN goods_receipts r ON r.tenant_id = i.tenant_id AND r.id = i.receipt_id JOIN purchase_orders o ON o.tenant_id = r.tenant_id AND o.id = r.order_id JOIN purchase_order_items oi ON oi.tenant_id = i.tenant_id AND oi.id = i.order_item_id
                JOIN products p ON p.tenant_id = i.tenant_id AND p.id = i.product_id
                LEFT JOIN LATERAL (SELECT sum(x.quantity) AS good, sum(x.damaged_quantity) AS damaged FROM supplier_return_items x WHERE x.tenant_id = i.tenant_id AND x.receipt_item_id = i.id) back ON true
                LEFT JOIN LATERAL (SELECT x.unit_price FROM supplier_bill_items x JOIN supplier_bills b ON b.tenant_id = x.tenant_id AND b.id = x.bill_id AND b.currency = o.currency WHERE x.tenant_id = i.tenant_id AND x.receipt_item_id = i.id AND x.quantity > 0
                                   ORDER BY b.seq DESC LIMIT 1) bill ON true
                LEFT JOIN stock_batches s ON s.tenant_id = i.tenant_id AND s.warehouse_id = r.warehouse_id AND s.product_id = i.product_id AND s.batch_number = coalesce(i.batch_number, 'NOBATCH') AND s.expiry_date = coalesce(i.expiry_date, DATE '9999-12-31')
                WHERE i.tenant_id = @tenant AND i.receipt_id = @id ORDER BY i.line_no
                """, tenantId, P("id", receiptId)),
                r => new ReturnableItemDto(r.GetGuid(0), r.GetString(1), r.GetString(2), r.GetString(3), Text(r, 4), Day(r, 5), r.GetDecimal(6), r.GetDecimal(7), r.GetDecimal(8), r.GetDecimal(9), r.GetDecimal(10), r.GetString(11)), cancellationToken);
        }, cancellationToken);

    private const string ReturnColumns = """
        SELECT t.id, t.seq, t.number, t.supplier_id, s.name, r.number, w.name, t.return_date, t.reason, t.note, t.currency, (SELECT sum(i.quantity + i.damaged_quantity) FROM supplier_return_items i WHERE i.tenant_id = t.tenant_id AND i.return_id = t.id), t.total,
               u.email, t.reverses_id, b.id
        FROM supplier_returns t JOIN suppliers s ON s.tenant_id = t.tenant_id AND s.id = t.supplier_id JOIN goods_receipts r ON r.tenant_id = t.tenant_id AND r.id = t.receipt_id JOIN warehouses w ON w.tenant_id = t.tenant_id AND w.id = t.warehouse_id
        LEFT JOIN users u ON u.tenant_id = t.tenant_id AND u.id = t.created_by LEFT JOIN supplier_returns b ON b.tenant_id = t.tenant_id AND b.reverses_id = t.id
        """;
    private static SupplierReturnDto Return(NpgsqlDataReader r) => new(r.GetGuid(0), r.GetInt64(1), r.GetString(2), r.GetGuid(3), r.GetString(4), r.GetString(5), r.GetString(6), r.GetFieldValue<DateOnly>(7), r.GetString(8), Text(r, 9), r.GetString(10), r.GetDecimal(11),
        r.GetDecimal(12), Text(r, 13), Id(r, 14), Id(r, 15));

    public Task<IReadOnlyList<SupplierReturnDto>> ListReturnsAsync(TenantId tenantId, Guid? supplierId, long? before, int limit, CancellationToken cancellationToken) =>
        ReadAsync<IReadOnlyList<SupplierReturnDto>>(tenantId, async (transaction, company) => await RowsAsync(Command(transaction, $"""
            {ReturnColumns} WHERE t.tenant_id = @tenant AND t.company_id = @company AND (@supplier IS NULL OR t.supplier_id = @supplier) AND (@before IS NULL OR t.seq < @before) ORDER BY t.seq DESC LIMIT @limit
            """, tenantId, P("company", company), P("supplier", supplierId), P("before", before), P("limit", (long)limit)), Return, cancellationToken), cancellationToken);

    public Task<SupplierReturnDetailDto?> GetReturnAsync(TenantId tenantId, Guid returnId, CancellationToken cancellationToken) =>
        ReadAsync(tenantId, async (transaction, _) =>
        {
            if ((await RowsAsync(Command(transaction, $"{ReturnColumns} WHERE t.tenant_id = @tenant AND t.id = @id", tenantId, P("id", returnId)), Return, cancellationToken)).SingleOrDefault() is not { } found) return null;
            return new SupplierReturnDetailDto(found, await RowsAsync(Command(transaction, """
                SELECT p.code, p.name, p.unit, g.batch_number, g.expiry_date, i.quantity, i.damaged_quantity, i.billed_quantity, i.unit_price, i.amount
                FROM supplier_return_items i JOIN goods_receipt_items g ON g.tenant_id = i.tenant_id AND g.id = i.receipt_item_id JOIN products p ON p.tenant_id = i.tenant_id AND p.id = i.product_id WHERE i.tenant_id = @tenant AND i.return_id = @id ORDER BY i.line_no
                """, tenantId, P("id", returnId)),
                r => new SupplierReturnItemDto(r.GetString(0), r.GetString(1), r.GetString(2), Text(r, 3), Day(r, 4), r.GetDecimal(5), r.GetDecimal(6), r.GetDecimal(7), r.GetDecimal(8), r.GetDecimal(9)), cancellationToken));
        }, cancellationToken);

    public Task<LedgerResult> PostReturnAsync(TenantId tenantId, UserId actorId, SupplierReturnRequest request, CancellationToken cancellationToken) =>
        DocumentAsync(tenantId, actorId, "purchasing.goods_returned", request.Id, "post_supplier_return(@tenant, @id, @receipt, @day, @reason, @note, @items::jsonb, @actor)",
            [P("id", request.Id), P("receipt", request.ReceiptId), P("day", request.Date), P("reason", request.Reason), P("note", request.Note), P("items", Json(request.Items))], cancellationToken);

    public Task<LedgerResult> ReverseReturnAsync(TenantId tenantId, UserId actorId, Guid returnId, ReverseDocumentRequest request, CancellationToken cancellationToken) => ReverseAsync(tenantId, actorId, "supplier_return", returnId, request, cancellationToken);
}
