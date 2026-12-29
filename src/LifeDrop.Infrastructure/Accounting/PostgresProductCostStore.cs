using System.Text.Json;
using LifeDrop.Application.Accounting;
using LifeDrop.Domain.Common;
using Npgsql;
using static LifeDrop.Infrastructure.Accounting.AccountingSql;

namespace LifeDrop.Infrastructure.Accounting;

// Costs of the goods and the value of the stock (migration 0109).
public sealed class PostgresProductCostStore(NpgsqlDataSource dataSource) : ErpStore(dataSource), IProductCostStore
{
    public Task<IReadOnlyList<ProductCostDto>> ListAsync(TenantId tenantId, bool onlyMissing, CancellationToken cancellationToken) =>
        ReadAsync<IReadOnlyList<ProductCostDto>>(tenantId, async (transaction, company) => await RowsAsync(Command(transaction, """
            SELECT p.id, p.code, p.name, p.unit, coalesce(c.quantity, 0), c.average, CASE WHEN c.average IS NOT NULL THEN c.value END, l.unit_cost, l.receipt_date
            FROM products p LEFT JOIN product_costs c ON c.tenant_id = p.tenant_id AND c.company_id = @company AND c.product_id = p.id
            LEFT JOIN LATERAL (SELECT i.unit_cost, r.receipt_date FROM goods_receipt_items i JOIN goods_receipts r ON r.tenant_id = i.tenant_id AND r.id = i.receipt_id
                               WHERE i.tenant_id = p.tenant_id AND i.product_id = p.id AND r.reverses_id IS NULL ORDER BY r.seq DESC LIMIT 1) l ON true
            WHERE p.tenant_id = @tenant AND (p.status = 'active' OR c.quantity <> 0) AND (NOT @missing OR (c.average IS NULL AND c.quantity > 0)) ORDER BY p.code COLLATE "C"
            """, tenantId, P("company", company), P("missing", onlyMissing)),
            r => new ProductCostDto(r.GetGuid(0), r.GetString(1), r.GetString(2), r.GetString(3), r.GetDecimal(4), Number(r, 5), Number(r, 6), Number(r, 7), Day(r, 8)), cancellationToken), cancellationToken);

    public Task<IReadOnlyList<ProductCostEventDto>> ListEventsAsync(TenantId tenantId, Guid productId, CancellationToken cancellationToken) =>
        ReadAsync<IReadOnlyList<ProductCostEventDto>>(tenantId, async (transaction, _) => await RowsAsync(Command(transaction, """
            SELECT e.seq, e.kind, e.quantity, e.old_average, e.new_average, e.value_change, e.expense_change, e.note, u.email, e.created_at
            FROM product_cost_events e LEFT JOIN users u ON u.tenant_id = e.tenant_id AND u.id = e.actor_id WHERE e.tenant_id = @tenant AND e.product_id = @id ORDER BY e.seq DESC LIMIT 100
            """, tenantId, P("id", productId)),
            r => new ProductCostEventDto(r.GetInt64(0), r.GetString(1), r.GetDecimal(2), Number(r, 3), Number(r, 4), r.GetDecimal(5), r.GetDecimal(6), Text(r, 7), Text(r, 8), r.GetFieldValue<DateTimeOffset>(9)), cancellationToken), cancellationToken);

    public Task<(LedgerResult Result, IReadOnlyList<CostRowDto>? Rows)> SetAsync(TenantId tenantId, UserId actorId, SetCostsRequest request, DateOnly today, CancellationToken cancellationToken) =>
        WriteAsync<IReadOnlyList<CostRowDto>>(tenantId, async (transaction, company) =>
        {
            var rows = await RowsAsync(Command(transaction, "SELECT line, code, product_id, name, state, quantity, old_average, new_average, value_change FROM set_product_costs(@tenant, @company, @rows::jsonb, @currency, @day, @note, @actor, @dry) ORDER BY line", tenantId,
                P("company", company), P("rows", JsonSerializer.Serialize(request.Rows, JsonSerializerOptions.Web)), P("currency", request.Currency), P("day", today), P("note", request.Note), P("actor", actorId.Value), P("dry", request.DryRun)),
                r => new CostRowDto(r.GetInt32(0), r.GetString(1), Id(r, 2), Text(r, 3), r.GetString(4), Number(r, 5), Number(r, 6), Number(r, 7), r.GetDecimal(8)), cancellationToken);
            if (!request.DryRun) await AuditAsync(transaction, tenantId, actorId, "costs.set", $"{rows.Count(r => r.State is "new" or "changed")} products", cancellationToken);
            return (LedgerResult.Success, rows);
        }, cancellationToken);

    public Task<StockValueDto> StockValueAsync(TenantId tenantId, CancellationToken cancellationToken) =>
        ReadAsync(tenantId, async (transaction, company) =>
        {
            var rows = await RowsAsync(Command(transaction, """
                SELECT w.id, w.name, p.id, p.code, p.name, p.unit, sum(b.quantity), c.average, round(sum(b.quantity) * c.average, 3)
                FROM stock_batches b JOIN warehouses w ON w.tenant_id = b.tenant_id AND w.id = b.warehouse_id AND w.kind = 'company' JOIN products p ON p.tenant_id = b.tenant_id AND p.id = b.product_id
                LEFT JOIN product_costs c ON c.tenant_id = b.tenant_id AND c.company_id = @company AND c.product_id = b.product_id
                WHERE b.tenant_id = @tenant AND b.quantity > 0 GROUP BY w.id, w.name, p.id, p.code, p.name, p.unit, c.average ORDER BY w.name, p.code COLLATE "C"
                """, tenantId, P("company", company)),
                r => (Warehouse: r.GetString(1), Row: new ProductValueDto(r.GetGuid(0), r.GetGuid(2), r.GetString(3), r.GetString(4), r.GetString(5), r.GetDecimal(6), Number(r, 7), Number(r, 8))), cancellationToken);
            var warehouses = rows.GroupBy(x => (x.Row.WarehouseId, x.Warehouse)).Select(g => new WarehouseValueDto(g.Key.WarehouseId, g.Key.Warehouse, g.Count(), g.Sum(x => x.Row.Quantity), g.Sum(x => x.Row.Value ?? 0), g.Count(x => x.Row.Value is null))).ToList();
            // The value of the books, not the sum of rounded rows.
            var value = (decimal)(await ScalarAsync(Command(transaction, "SELECT coalesce(sum(value), 0) FROM product_costs WHERE tenant_id = @tenant AND company_id = @company", tenantId, P("company", company)), cancellationToken))!;
            return new StockValueDto(value, rows.Where(x => x.Row.Value is null).Select(x => x.Row.ProductId).Distinct().Count(), warehouses, rows.Select(x => x.Row).ToList());
        }, cancellationToken);
}
