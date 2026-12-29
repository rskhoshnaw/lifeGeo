using LifeDrop.Application.Accounting;
using LifeDrop.Application.Roles;
using LifeDrop.Domain.Common;
using LifeDrop.Infrastructure.Customers;
using Npgsql;
using static LifeDrop.Infrastructure.Accounting.AccountingSql;

namespace LifeDrop.Infrastructure.Accounting;

// Age of the debts (customer_open_items of migration 0118) and profit (sale_lines of 0120).
public sealed class PostgresBusinessReportStore(NpgsqlDataSource dataSource) : ErpStore(dataSource), IBusinessReportStore
{
    // The city and the province of every customer.
    private const string Places = """
        up AS (SELECT c.id AS customer_id, p.id, p.parent_id, p.kind, p.name, p.province_id FROM customers c JOIN places p ON p.tenant_id = c.tenant_id AND p.id = c.place_id WHERE c.tenant_id = @tenant
               UNION ALL SELECT up.customer_id, p.id, p.parent_id, p.kind, p.name, p.province_id FROM places p JOIN up ON p.tenant_id = @tenant AND p.id = up.parent_id),
        city AS (SELECT customer_id, id, name, province_id FROM up WHERE kind = 'city')
        """;

    public Task<AgeingDto> AgeingAsync(TenantId tenantId, AccessScope scope, DateOnly day, int limit, CancellationToken cancellationToken) =>
        ReadAsync(tenantId, async (transaction, _) =>
        {
            var items = $"""
                WITH RECURSIVE {Places}, items AS (
                    SELECT i.*, @day - i.item_date AS age FROM customer_open_items(@tenant, NULL, @day) i WHERE i.remaining > 0 AND i.customer_id IN (SELECT id FROM customers WHERE tenant_id = @tenant AND {PostgresCustomerStore.ReadScopeFilter(scope)})
                )
                """;
            const string sums = """
                coalesce(sum(remaining) FILTER (WHERE age <= 30), 0), coalesce(sum(remaining) FILTER (WHERE age BETWEEN 31 AND 60), 0), coalesce(sum(remaining) FILTER (WHERE age > 60), 0), sum(remaining), coalesce(sum(remaining) FILTER (WHERE due_date < @day), 0)
                """;
            NpgsqlCommand Read(string sql, params (string, NpgsqlTypes.NpgsqlDbType, object?)[] more)
            {
                var command = Command(transaction, sql, tenantId, [P("day", day), .. more]);
                PostgresCustomerStore.AddScopeParameters(command, scope);
                return command;
            }
            // The biggest debts first; dollars and dinars are not mixed.
            var rows = await RowsAsync(Read($"""
                {items} SELECT c.id, c.code, c.name, ct.name, x.* FROM (SELECT customer_id, currency, {sums}, min(item_date) FROM items GROUP BY 1, 2) x(customer_id, currency, a, b, c, total, late, oldest)
                JOIN customers c ON c.tenant_id = @tenant AND c.id = x.customer_id LEFT JOIN city ct ON ct.customer_id = c.id ORDER BY x.currency, x.total DESC, c.code LIMIT @limit
                """, P("limit", (long)limit)), r => new AgeingRowDto(r.GetGuid(0), r.GetString(1), r.GetString(2), Text(r, 3), r.GetString(5), r.GetDecimal(6), r.GetDecimal(7), r.GetDecimal(8), r.GetDecimal(9), r.GetDecimal(10), r.GetFieldValue<DateOnly>(11)), cancellationToken);
            var totals = await RowsAsync(Read($"""
                {items} SELECT currency, count(DISTINCT customer_id), {sums}, count(*) FILTER (WHERE age <= 30), count(*) FILTER (WHERE age BETWEEN 31 AND 60), count(*) FILTER (WHERE age > 60) FROM items GROUP BY 1 ORDER BY 1
                """), r => new AgeingTotalDto(r.GetString(0), r.GetInt64(1), r.GetDecimal(2), r.GetDecimal(3), r.GetDecimal(4), r.GetDecimal(5), r.GetDecimal(6), r.GetInt64(7), r.GetInt64(8), r.GetInt64(9)), cancellationToken);
            return new AgeingDto(day, rows, totals);
        }, cancellationToken);

    // Key, code and name of a group; every text is fixed here, nothing comes from the request.
    private static (string Key, string Code, string Name, string Join) Group(string by) => by switch
    {
        "customer" => ("c.id::text", "c.code", "c.name", ""),
        "seller" => ("s.seller_id::text", "NULL::text", "u.email", "LEFT JOIN users u ON u.tenant_id = @tenant AND u.id = s.seller_id"),
        "city" => ("ct.id::text", "NULL::text", "ct.name", ""),
        "province" => ("pv.id::text", "NULL::text", "pv.name", "LEFT JOIN provinces pv ON pv.tenant_id = @tenant AND pv.id = ct.province_id"),
        "warehouse" => ("w.id::text", "w.code", "w.name", "LEFT JOIN warehouses w ON w.tenant_id = @tenant AND w.id = s.warehouse_id"),
        "manufacturer" => ("p.manufacturer", "NULL::text", "p.manufacturer", ""),
        "specialty" => ("p.specialty", "NULL::text", "p.specialty", ""),
        "month" => ("to_char(s.day, 'YYYY-MM')", "NULL::text", "to_char(s.day, 'YYYY-MM')", ""),
        _ => ("p.id::text", "p.code", "p.name", "")
    };

    public Task<ProfitabilityDto> ProfitabilityAsync(TenantId tenantId, DateOnly from, DateOnly to, string by, int limit, CancellationToken cancellationToken) =>
        ReadAsync(tenantId, async (transaction, company) =>
        {
            var (key, code, name, join) = Group(by);
            var rows = await RowsAsync(Command(transaction, $"""
                WITH RECURSIVE {Places}, lines AS (SELECT * FROM sale_lines(@tenant, @company, @from, @to)), grouped AS (
                    SELECT {key} AS key, {code} AS code, {name} AS name, count(DISTINCT s.order_id) AS orders, sum(s.quantity) AS quantity, sum(s.sales) AS sales, sum(s.cost) AS cost, bool_or(s.missing) AS missing
                    FROM lines s JOIN products p ON p.tenant_id = @tenant AND p.id = s.product_id JOIN customers c ON c.tenant_id = @tenant AND c.id = s.customer_id LEFT JOIN city ct ON ct.customer_id = s.customer_id {join} GROUP BY 1, 2, 3)
                SELECT * FROM (SELECT false AS total, g.* FROM grouped g ORDER BY {(by == "month" ? "g.key" : "g.sales DESC, g.name")} LIMIT @limit) x
                UNION ALL SELECT true, NULL, NULL, NULL, count(DISTINCT order_id), coalesce(sum(quantity), 0), coalesce(sum(sales), 0), coalesce(sum(cost), 0), coalesce(bool_or(missing), false) FROM lines
                """, tenantId, P("company", company), P("from", from), P("to", to), P("limit", (long)limit)),
                r => (IsTotal: r.GetBoolean(0), Row: new ProfitabilityRowDto(Text(r, 1), Text(r, 2), Text(r, 3), r.GetInt64(4), r.GetDecimal(5), r.GetDecimal(6), r.GetDecimal(7), r.GetDecimal(6) - r.GetDecimal(7), r.GetBoolean(8))), cancellationToken);
            var found = rows.Where(r => !r.IsTotal).Select(r => r.Row);
            return new ProfitabilityDto(from, to, by, by == "month" ? [.. found.OrderBy(r => r.Key, StringComparer.Ordinal)] : [.. found.OrderByDescending(r => r.Sales).ThenBy(r => r.Name, StringComparer.Ordinal)], rows.Single(r => r.IsTotal).Row);
        }, cancellationToken);
}
