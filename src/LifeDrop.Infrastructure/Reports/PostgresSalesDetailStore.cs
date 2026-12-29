using LifeDrop.Application.Accounting;
using LifeDrop.Application.Reports;
using LifeDrop.Domain.Common;
using LifeDrop.Infrastructure.Accounting;
using Npgsql;
using NpgsqlTypes;
using static LifeDrop.Infrastructure.Accounting.AccountingSql;

namespace LifeDrop.Infrastructure.Reports;

public sealed class PostgresSalesDetailStore(NpgsqlDataSource dataSource) : ErpStore(dataSource), ISalesDetailStore
{
    // The lines of the orders of the range. "part" is what a line is worth in the total of its order, after the discount of the whole order; an order whose lines are worth nothing gives nothing.
    private const string Lines = """
        WITH o AS (
            SELECT o.*, (o.created_at AT TIME ZONE 'Asia/Baghdad')::date AS day, c.code AS customer_code, c.name AS customer_name
            FROM orders o JOIN customers c ON c.tenant_id = o.tenant_id AND c.id = o.customer_id
            WHERE o.tenant_id = @tenant AND o.created_by = ANY (@users) AND o.status <> 'cancelled' AND o.currency = @currency AND (@ctype::text IS NULL OR c.type = @ctype)
              AND (o.created_at AT TIME ZONE 'Asia/Baghdad')::date BETWEEN @from AND @to
              AND (@product::uuid IS NULL OR EXISTS (SELECT 1 FROM order_items x WHERE x.tenant_id = o.tenant_id AND x.order_id = o.id AND x.product_id = @product))),
        part AS (
            SELECT o.id AS order_id, o.day, o.customer_id, o.customer_code, o.customer_name, i.product_id, i.quantity, o.total * i.line_total / nullif(sum(i.line_total) OVER (PARTITION BY o.id), 0) AS amount
            FROM o JOIN order_items i ON i.tenant_id = o.tenant_id AND i.order_id = o.id),
        chosen AS (SELECT * FROM part WHERE @product::uuid IS NULL OR product_id = @product)
        """;

    public Task<SalesDetailDto> DetailAsync(TenantId tenantId, IReadOnlyCollection<Guid> userIds, SalesDetailFilter f, CancellationToken cancellationToken) =>
        ReadAsync(tenantId, async (transaction, _) =>
        {
            NpgsqlCommand Ask(string sql) => Command(transaction, Lines + sql, tenantId, ("users", NpgsqlDbType.Array | NpgsqlDbType.Uuid, userIds.ToArray()), P("currency", f.Currency), P("ctype", f.CustomerType), P("from", f.From), P("to", f.To), P("product", f.ProductId));
            static SalesPartDto Part(NpgsqlDataReader r) => new(r.GetGuid(0), r.GetString(1), r.GetString(2), r.GetDecimal(3), r.GetInt32(4), r.GetDecimal(5));
            var days = await RowsAsync(Ask(" SELECT day, count(DISTINCT order_id)::int, round(coalesce(sum(amount), 0), 3) FROM chosen GROUP BY day ORDER BY day"), r => new SalesDayDto(r.GetFieldValue<DateOnly>(0), r.GetInt32(1), r.GetDecimal(2)), cancellationToken);
            var products = await RowsAsync(Ask("""
                 SELECT p.id, p.code, p.name, sum(h.quantity), count(DISTINCT h.order_id)::int, round(coalesce(sum(h.amount), 0), 3) FROM chosen h JOIN products p ON p.tenant_id = @tenant AND p.id = h.product_id
                 GROUP BY p.id, p.code, p.name ORDER BY 6 DESC, p.code LIMIT 20
                """), Part, cancellationToken);
            var customers = await RowsAsync(Ask(" SELECT customer_id, customer_code, customer_name, sum(quantity), count(DISTINCT order_id)::int, round(coalesce(sum(amount), 0), 3) FROM chosen GROUP BY 1, 2, 3 ORDER BY 6 DESC, 2 LIMIT 20"), Part, cancellationToken);
            var invoices = await RowsAsync(Ask("""
                 SELECT o.id, o.invoice_number || ' / ' || o.invoice_year, 'O-' || lpad(o.number::text, greatest(6, length(o.number::text)), '0'), o.day, o.customer_name, u.email, o.total
                 FROM o LEFT JOIN users u ON u.tenant_id = o.tenant_id AND u.id = o.created_by WHERE o.invoice_number IS NOT NULL ORDER BY o.invoice_year DESC, o.invoice_number DESC LIMIT 200
                """), r => new SalesInvoiceDto(r.GetGuid(0), r.GetString(1), r.GetString(2), r.GetFieldValue<DateOnly>(3), r.GetString(4), Text(r, 5), r.GetDecimal(6)), cancellationToken);
            return new SalesDetailDto(f.From, f.To, f.Currency, days, products, customers, invoices);
        }, cancellationToken);

    public Task<IReadOnlyList<CommissionRateDto>> RatesAsync(TenantId tenantId, CancellationToken cancellationToken) =>
        ReadAsync<IReadOnlyList<CommissionRateDto>>(tenantId, async (transaction, company) => await RowsAsync(Command(transaction, """
            SELECT r.id, r.user_id, u.email, r.basis, r.percent, r.valid_from, s.email, r.set_at FROM commission_rates r
            LEFT JOIN users u ON u.tenant_id = r.tenant_id AND u.id = r.user_id LEFT JOIN users s ON s.tenant_id = r.tenant_id AND s.id = r.set_by
            WHERE r.tenant_id = @tenant AND r.company_id = @company ORDER BY r.user_id IS NOT NULL, u.email, r.valid_from DESC
            """, tenantId, P("company", company)), r => new CommissionRateDto(r.GetGuid(0), Id(r, 1), Text(r, 2), r.GetString(3), r.GetDecimal(4), r.GetFieldValue<DateOnly>(5), Text(r, 6), r.GetFieldValue<DateTimeOffset>(7)), cancellationToken), cancellationToken);

    public async Task<LedgerResult> SetRateAsync(TenantId tenantId, UserId actorId, Guid? userId, string basis, decimal percent, DateOnly validFrom, CancellationToken cancellationToken) =>
        (await WriteAsync<bool>(tenantId, async (transaction, company) =>
        {
            var id = await ScalarAsync(Command(transaction, """
                INSERT INTO commission_rates (tenant_id, company_id, user_id, basis, percent, valid_from, set_by)
                SELECT @tenant, @company, @user, @basis, @percent, @from, @actor WHERE @user::uuid IS NULL OR EXISTS (SELECT 1 FROM users WHERE tenant_id = @tenant AND id = @user)
                ON CONFLICT ON CONSTRAINT commission_rates_key DO UPDATE SET basis = excluded.basis, percent = excluded.percent, set_by = excluded.set_by, set_at = now() RETURNING id
                """, tenantId, P("company", company), P("user", userId), P("basis", basis), P("percent", percent), P("from", validFrom), P("actor", actorId.Value)), cancellationToken);
            if (id is null) return (LedgerResult.NotFound, false);
            await AuditAsync(transaction, tenantId, actorId, "commission.rate_changed", $"{userId?.ToString() ?? "all"} {basis} {percent:0.##}% {validFrom:yyyy-MM}", cancellationToken);
            return (LedgerResult.Success, true);
        }, cancellationToken)).Result;

    // The orders of wholesalers are not our sale (decision 14), so they give no commission.
    public Task<IReadOnlyList<CommissionRowDto>> CommissionsAsync(TenantId tenantId, DateOnly month, Guid? onlyUser, CancellationToken cancellationToken) =>
        ReadAsync<IReadOnlyList<CommissionRowDto>>(tenantId, async (transaction, company) => await RowsAsync(Command(transaction, """
            WITH rate AS (
                SELECT u.id AS user_id, u.email, r.basis, r.percent FROM users u CROSS JOIN LATERAL (
                    SELECT c.basis, c.percent FROM commission_rates c WHERE c.tenant_id = @tenant AND c.company_id = @company AND c.valid_from <= @month AND (c.user_id = u.id OR c.user_id IS NULL)
                    ORDER BY c.user_id IS NULL, c.valid_from DESC LIMIT 1) r
                WHERE u.tenant_id = @tenant AND (@only::uuid IS NULL OR u.id = @only)),
            earned AS (
                SELECT o.created_by AS user_id, 'sales' AS basis, l.currency, l.amount FROM customer_ledger l
                JOIN orders o ON o.tenant_id = l.tenant_id AND o.id = l.order_id JOIN warehouses w ON w.tenant_id = o.tenant_id AND w.id = o.warehouse_id AND w.kind = 'company'
                WHERE l.tenant_id = @tenant AND l.payment_id IS NULL AND l.entry_kind IN ('invoice', 'adjustment') AND date_trunc('month', l.created_at AT TIME ZONE 'Asia/Baghdad') = @month::timestamp
                UNION ALL
                SELECT coalesce(o.created_by, r.created_by), 'sales', r.currency, -r.total FROM returns r LEFT JOIN orders o ON o.tenant_id = r.tenant_id AND o.id = r.order_id LEFT JOIN warehouses w ON w.tenant_id = o.tenant_id AND w.id = o.warehouse_id
                WHERE r.tenant_id = @tenant AND r.status = 'approved' AND coalesce(w.kind, 'company') = 'company' AND date_trunc('month', r.decided_at AT TIME ZONE 'Asia/Baghdad') = @month::timestamp
                UNION ALL
                SELECT p.received_by, 'collected', p.currency, CASE WHEN p.direction = 'in' THEN p.amount ELSE -p.amount END FROM payments p
                WHERE p.tenant_id = @tenant AND p.status = 'confirmed' AND date_trunc('month', p.confirmed_at AT TIME ZONE 'Asia/Baghdad') = @month::timestamp)
            SELECT r.user_id, r.email, r.basis, r.percent, e.currency, sum(e.amount), round(sum(e.amount) * r.percent / 100, CASE e.currency WHEN 'USD' THEN 2 ELSE 0 END)
            FROM rate r JOIN earned e ON e.user_id = r.user_id AND e.basis = r.basis GROUP BY 1, 2, 3, 4, 5 HAVING sum(e.amount) <> 0 ORDER BY r.email, e.currency
            """, tenantId, P("company", company), P("month", month), P("only", onlyUser)), r => new CommissionRowDto(r.GetGuid(0), Text(r, 1), r.GetString(2), r.GetDecimal(3), r.GetString(4), r.GetDecimal(5), r.GetDecimal(6)), cancellationToken), cancellationToken);
}
