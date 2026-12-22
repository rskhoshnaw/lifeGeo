using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using LifeDrop.Application.Reports;
using LifeDrop.Application.Roles;
using LifeDrop.Application.Alerts;
using LifeDrop.Domain.Common;
using Npgsql;
using NpgsqlTypes;

namespace LifeDrop.Infrastructure.Reports;

public sealed class PostgresReportStore(NpgsqlDataSource dataSource) : IReportStore
{
    private static NpgsqlParameter P(string name, NpgsqlDbType type, object? value) => new(name, type) { Value = value ?? DBNull.Value };

    private static async Task<NpgsqlTransaction> BeginAsync(NpgsqlConnection connection, TenantId tenantId, CancellationToken cancellationToken)
    {
        var transaction = await connection.BeginTransactionAsync(cancellationToken);
        await using var set = new NpgsqlCommand("SELECT set_config('app.current_tenant', @tenant, true)", connection, transaction);
        set.Parameters.AddWithValue("tenant", tenantId.Value.ToString());
        await set.ExecuteNonQueryAsync(cancellationToken);
        return transaction;
    }

    private static void AddFilter(NpgsqlCommand command, TenantId tenantId, KpiFilter filter, Guid[] users)
    {
        command.Parameters.AddWithValue("tenant", tenantId.Value);
        command.Parameters.Add(P("from", NpgsqlDbType.Date, filter.From));
        command.Parameters.Add(P("to", NpgsqlDbType.Date, filter.To));
        command.Parameters.Add(P("ctype", NpgsqlDbType.Text, filter.CustomerType));
        command.Parameters.Add(P("users", NpgsqlDbType.Array | NpgsqlDbType.Uuid, users));
    }

    public async Task<IReadOnlyDictionary<Guid, VisitImpactCounts>> VisitImpactAsync(TenantId tenantId, IReadOnlyList<Guid> userIds, KpiFilter filter, int days, DateOnly today, CancellationToken cancellationToken)
    {
        await using var connection = await dataSource.OpenConnectionAsync(cancellationToken);
        await using var transaction = await BeginAsync(connection, tenantId, cancellationToken);
        await using var command = new NpgsqlCommand("""
            SELECT v.user_id, count(*)::int,
                   count(*) FILTER (WHERE v.schedule_date + @days <= @today)::int,
                   count(*) FILTER (WHERE v.schedule_date + @days <= @today AND EXISTS (
                       SELECT 1 FROM orders o WHERE o.tenant_id = v.tenant_id AND o.customer_id = v.customer_id AND o.status <> 'cancelled'
                         AND (o.created_at AT TIME ZONE 'Asia/Baghdad')::date BETWEEN v.schedule_date AND v.schedule_date + @days))::int
            FROM visits v JOIN customers c ON c.tenant_id = v.tenant_id AND c.id = v.customer_id
            WHERE v.tenant_id = @tenant AND v.user_id = ANY(@users) AND v.status = 'Completed' AND v.schedule_date BETWEEN @from AND @to AND (@ctype::text IS NULL OR c.type = @ctype)
            GROUP BY v.user_id
            """, connection, transaction);
        command.Parameters.AddWithValue("tenant", tenantId.Value);
        command.Parameters.AddWithValue("users", userIds.ToArray());
        command.Parameters.AddWithValue("days", days);
        command.Parameters.Add(new NpgsqlParameter("today", NpgsqlDbType.Date) { Value = today });
        command.Parameters.Add(new NpgsqlParameter("from", NpgsqlDbType.Date) { Value = filter.From });
        command.Parameters.Add(new NpgsqlParameter("to", NpgsqlDbType.Date) { Value = filter.To });
        command.Parameters.Add(new NpgsqlParameter("ctype", NpgsqlDbType.Text) { Value = (object?)filter.CustomerType ?? DBNull.Value });
        var result = new Dictionary<Guid, VisitImpactCounts>();
        await using var reader = await command.ExecuteReaderAsync(cancellationToken);
        while (await reader.ReadAsync(cancellationToken)) result[reader.GetGuid(0)] = new VisitImpactCounts(reader.GetInt32(1), reader.GetInt32(2), reader.GetInt32(3));
        return result;
    }

    public async Task<IReadOnlyList<VisitCountRow>> VisitCountsAsync(TenantId tenantId, IReadOnlyList<Guid> userIds, KpiFilter filter, int limit, CancellationToken cancellationToken)
    {
        await using var connection = await dataSource.OpenConnectionAsync(cancellationToken);
        await using var transaction = await BeginAsync(connection, tenantId, cancellationToken);
        await using var command = new NpgsqlCommand("""
            SELECT c.id, c.code, c.name, c.type, count(*) FILTER (WHERE v.status = 'Completed')::int, count(*) FILTER (WHERE v.status = 'Failed')::int,
                   count(DISTINCT v.user_id)::int, max(v.schedule_date) FILTER (WHERE v.status = 'Completed')
            FROM visits v JOIN customers c ON c.tenant_id = v.tenant_id AND c.id = v.customer_id
            WHERE v.tenant_id = @tenant AND v.user_id = ANY(@users) AND v.status IN ('Completed', 'Failed') AND v.schedule_date BETWEEN @from AND @to
              AND (@ctype::text IS NULL OR c.type = @ctype)
            GROUP BY c.id, c.code, c.name, c.type
            ORDER BY 5 DESC, 6 DESC, c.name COLLATE "C", c.id
            LIMIT @limit
            """, connection, transaction);
        AddFilter(command, tenantId, filter, userIds.ToArray());
        command.Parameters.AddWithValue("limit", limit);
        var rows = new List<VisitCountRow>();
        await using var reader = await command.ExecuteReaderAsync(cancellationToken);
        while (await reader.ReadAsync(cancellationToken))
            rows.Add(new VisitCountRow(reader.GetGuid(0), reader.GetString(1), reader.GetString(2), reader.GetString(3), reader.GetInt32(4), reader.GetInt32(5), reader.GetInt32(6),
                reader.IsDBNull(7) ? null : DateOnly.FromDateTime(reader.GetDateTime(7))));
        return rows;
    }

    public async Task<IReadOnlyList<VisitListRow>> VisitListAsync(TenantId tenantId, IReadOnlyList<Guid> userIds, KpiFilter filter, VisitListFilter list, int limit, CancellationToken cancellationToken)
    {
        await using var connection = await dataSource.OpenConnectionAsync(cancellationToken);
        await using var transaction = await BeginAsync(connection, tenantId, cancellationToken);
        await using var command = new NpgsqlCommand(CityOfCustomer + """

            SELECT v.id, v.schedule_date, e.captured_at, v.user_id, u.email,
                   (SELECT t.name FROM team_members m JOIN teams t ON t.id = m.team_id WHERE m.user_id = v.user_id ORDER BY t.name LIMIT 1),
                   c.id, c.code, c.name, c.type, city.name, v.status, v.is_unplanned, r.outcome, coalesce(r.note, v.exception_reason)
            FROM visits v
            JOIN customers c ON c.tenant_id = v.tenant_id AND c.id = v.customer_id
            JOIN users u ON u.tenant_id = v.tenant_id AND u.id = v.user_id
            LEFT JOIN city ON city.customer_id = c.id
            LEFT JOIN visit_reports r ON r.visit_id = v.id AND r.tenant_id = v.tenant_id
            LEFT JOIN visit_location_events e ON e.visit_id = v.id AND e.tenant_id = v.tenant_id AND e.kind = 'check_in' AND e.accepted
            WHERE v.tenant_id = @tenant AND v.user_id = ANY(@users) AND v.status IN ('Completed', 'Failed') AND v.schedule_date BETWEEN @from AND @to
              AND (@ctype::text IS NULL OR c.type = @ctype)
              AND (@city::uuid IS NULL OR city.city_id = @city)
              AND (@province::uuid IS NULL OR city.province_id = @province)
              AND (@status::text IS NULL OR v.status = @status)
              AND (@outcome::text IS NULL OR (@outcome = 'none' AND r.visit_id IS NULL) OR r.outcome = @outcome)
            ORDER BY v.schedule_date DESC, e.captured_at DESC NULLS LAST, c.name COLLATE "C", v.id
            LIMIT @limit
            """, connection, transaction);
        AddFilter(command, tenantId, filter, userIds.ToArray());
        command.Parameters.Add(P("city", NpgsqlDbType.Uuid, list.CityId));
        command.Parameters.Add(P("province", NpgsqlDbType.Uuid, list.ProvinceId));
        command.Parameters.Add(P("status", NpgsqlDbType.Text, list.Status));
        command.Parameters.Add(P("outcome", NpgsqlDbType.Text, list.Outcome));
        command.Parameters.AddWithValue("limit", limit);
        var rows = new List<VisitListRow>();
        await using var reader = await command.ExecuteReaderAsync(cancellationToken);
        while (await reader.ReadAsync(cancellationToken))
            rows.Add(new VisitListRow(reader.GetGuid(0), DateOnly.FromDateTime(reader.GetDateTime(1)), reader.IsDBNull(2) ? null : reader.GetFieldValue<DateTimeOffset>(2), reader.GetGuid(3),
                reader.IsDBNull(4) ? null : reader.GetString(4), reader.IsDBNull(5) ? null : reader.GetString(5), reader.GetGuid(6), reader.GetString(7), reader.GetString(8), reader.GetString(9),
                reader.IsDBNull(10) ? null : reader.GetString(10), reader.GetString(11), reader.GetBoolean(12), reader.IsDBNull(13) ? null : reader.GetString(13), reader.IsDBNull(14) ? null : reader.GetString(14)));
        return rows;
    }

    public async Task<IReadOnlyList<NewCustomerCell>> NewCustomersAsync(TenantId tenantId, IReadOnlyList<Guid> userIds, DateOnly fromMonth, DateOnly toMonth, CancellationToken cancellationToken)
    {
        await using var connection = await dataSource.OpenConnectionAsync(cancellationToken);
        await using var transaction = await BeginAsync(connection, tenantId, cancellationToken);
        await using var command = new NpgsqlCommand("""
            SELECT c.created_by, date_trunc('month', c.created_at AT TIME ZONE 'Asia/Baghdad')::date AS month, c.type, count(*)::int,
                   count(*) FILTER (WHERE c.approval_status = 'approved')::int, count(*) FILTER (WHERE c.cooperates IS TRUE)::int, count(*) FILTER (WHERE c.geom IS NOT NULL)::int
            FROM customers c
            WHERE c.tenant_id = @tenant AND c.created_by = ANY(@users)
              AND (c.created_at AT TIME ZONE 'Asia/Baghdad')::date >= @from AND (c.created_at AT TIME ZONE 'Asia/Baghdad')::date < (@to::date + interval '1 month')::date
            GROUP BY 1, 2, 3
            """, connection, transaction);
        command.Parameters.AddWithValue("tenant", tenantId.Value);
        command.Parameters.AddWithValue("users", userIds.ToArray());
        command.Parameters.Add(new NpgsqlParameter("from", NpgsqlDbType.Date) { Value = fromMonth });
        command.Parameters.Add(new NpgsqlParameter("to", NpgsqlDbType.Date) { Value = toMonth });
        var cells = new List<NewCustomerCell>();
        await using var reader = await command.ExecuteReaderAsync(cancellationToken);
        while (await reader.ReadAsync(cancellationToken))
            cells.Add(new NewCustomerCell(reader.GetGuid(0), DateOnly.FromDateTime(reader.GetDateTime(1)), reader.GetString(2), reader.GetInt32(3), reader.GetInt32(4), reader.GetInt32(5), reader.GetInt32(6)));
        return cells;
    }

    public async Task<IReadOnlyList<KpiUser>> ListUsersAsync(TenantId tenantId, AccessScope scope, KpiFilter filter, CancellationToken cancellationToken)
    {
        await using var connection = await dataSource.OpenConnectionAsync(cancellationToken);
        await using var transaction = await BeginAsync(connection, tenantId, cancellationToken);
        // Scope 2 = tenant, 1 = region (the actor and members of teams in the region), 0 = own (DataScope values).
        await using var command = new NpgsqlCommand("""
            SELECT u.id, u.email, t.name
            FROM users u
            LEFT JOIN team_members m ON m.user_id = u.id
            LEFT JOIN teams t ON t.id = m.team_id
            WHERE u.tenant_id = @tenant AND u.is_active
              AND (@scope = 2 OR u.id = @actor OR (@scope = 1 AND @scopeRegion::uuid IS NOT NULL AND t.region_id = @scopeRegion))
              AND (@team::uuid IS NULL OR t.id = @team) AND (@region::uuid IS NULL OR t.region_id = @region)
            ORDER BY u.email COLLATE "C" NULLS LAST, u.id
            """, connection, transaction);
        command.Parameters.AddWithValue("tenant", tenantId.Value);
        command.Parameters.AddWithValue("scope", (int)scope.Scope);
        command.Parameters.AddWithValue("actor", scope.ActorId.Value);
        command.Parameters.Add(P("scopeRegion", NpgsqlDbType.Uuid, scope.RegionId));
        command.Parameters.Add(P("team", NpgsqlDbType.Uuid, filter.TeamId));
        command.Parameters.Add(P("region", NpgsqlDbType.Uuid, filter.RegionId));
        var users = new List<KpiUser>();
        await using var reader = await command.ExecuteReaderAsync(cancellationToken);
        while (await reader.ReadAsync(cancellationToken)) users.Add(new KpiUser(reader.GetGuid(0), reader.IsDBNull(1) ? null : reader.GetString(1), reader.IsDBNull(2) ? null : reader.GetString(2)));
        return users;
    }

    private sealed class Acc
    {
        public int Planned, Completed, Failed, DelayBase, Delayed, NewCustomers, ApprovedNew, Orders, Delivered, DeliveryFailed, FollowBase, Overdue, Samples, ReturnsApproved;
        public List<CurrencyTotal> Totals = [], PayConfirmed = [], PayWaiting = [], ReturnTotals = [];
    }

    public async Task<IReadOnlyDictionary<Guid, KpiCounts>> CountsAsync(TenantId tenantId, IReadOnlyList<Guid> userIds, KpiFilter filter, DateOnly today, DateTimeOffset now, CancellationToken cancellationToken)
    {
        await using var connection = await dataSource.OpenConnectionAsync(cancellationToken);
        await using var transaction = await BeginAsync(connection, tenantId, cancellationToken);
        var users = userIds.ToArray();
        var acc = new Dictionary<Guid, Acc>();
        Acc Of(Guid id) => acc.TryGetValue(id, out var a) ? a : acc[id] = new Acc();

        async Task QueryAsync(string sql, Action<NpgsqlCommand> extra, Action<NpgsqlDataReader> read)
        {
            await using var command = new NpgsqlCommand(sql, connection, transaction);
            AddFilter(command, tenantId, filter, users);
            extra(command);
            await using var reader = await command.ExecuteReaderAsync(cancellationToken);
            while (await reader.ReadAsync(cancellationToken)) read(reader);
        }

        // Visits scheduled in the range (a cancelled visit is not planned work).
        await QueryAsync("""
            SELECT v.user_id, count(*) FILTER (WHERE v.status <> 'Cancelled')::int, count(*) FILTER (WHERE v.status = 'Completed')::int, count(*) FILTER (WHERE v.status = 'Failed')::int
            FROM visits v JOIN customers c ON c.tenant_id = v.tenant_id AND c.id = v.customer_id
            WHERE v.tenant_id = @tenant AND v.user_id = ANY(@users) AND v.schedule_date BETWEEN @from AND @to AND (@ctype::text IS NULL OR c.type = @ctype)
            GROUP BY v.user_id
            """, _ => { }, r => { var a = Of(r.GetGuid(0)); a.Planned = r.GetInt32(1); a.Completed = r.GetInt32(2); a.Failed = r.GetInt32(3); });

        // Delay: visits with a planned time that were started, or whose start window (planned time + 30 minutes) is over; late = checked in after the window, or never.
        await QueryAsync("""
            SELECT x.user_id, count(*)::int, count(*) FILTER (WHERE x.late)::int FROM (
                SELECT v.user_id,
                       (v.schedule_date + v.planned_time + @delay) AS due,
                       s.checkin AT TIME ZONE 'Asia/Baghdad' AS checkin_local,
                       CASE WHEN s.checkin IS NOT NULL THEN (s.checkin AT TIME ZONE 'Asia/Baghdad') > (v.schedule_date + v.planned_time + @delay) ELSE true END AS late
                FROM visits v
                JOIN customers c ON c.tenant_id = v.tenant_id AND c.id = v.customer_id
                LEFT JOIN LATERAL (SELECT min(h.occurred_at) AS checkin FROM visit_status_history h WHERE h.visit_id = v.id AND h.to_status = 'InVisit') s ON true
                WHERE v.tenant_id = @tenant AND v.user_id = ANY(@users) AND v.schedule_date BETWEEN @from AND @to AND v.status <> 'Cancelled' AND v.planned_time IS NOT NULL
                  AND (@ctype::text IS NULL OR c.type = @ctype)) x
            WHERE x.checkin_local IS NOT NULL OR x.due < (@now AT TIME ZONE 'Asia/Baghdad')
            GROUP BY x.user_id
            """, c =>
        {
            c.Parameters.Add(P("delay", NpgsqlDbType.Interval, AlertRules.VisitDelay));
            c.Parameters.Add(P("now", NpgsqlDbType.TimestampTz, now.ToUniversalTime()));
        }, r => { var a = Of(r.GetGuid(0)); a.DelayBase = r.GetInt32(1); a.Delayed = r.GetInt32(2); });

        // New customers registered in the range, by the user who owns them.
        await QueryAsync("""
            SELECT c.owner_user_id, count(*)::int, count(*) FILTER (WHERE c.approval_status = 'approved')::int
            FROM customers c
            WHERE c.tenant_id = @tenant AND c.owner_user_id = ANY(@users) AND (c.created_at AT TIME ZONE 'Asia/Baghdad')::date BETWEEN @from AND @to AND (@ctype::text IS NULL OR c.type = @ctype)
            GROUP BY c.owner_user_id
            """, _ => { }, r => { var a = Of(r.GetGuid(0)); a.NewCustomers = r.GetInt32(1); a.ApprovedNew = r.GetInt32(2); });

        // Orders placed in the range by the user (cancelled ones are not counted); money per currency.
        await QueryAsync("""
            SELECT o.created_by, count(*) FILTER (WHERE o.status <> 'cancelled')::int, count(*) FILTER (WHERE o.status = 'delivered')::int, count(*) FILTER (WHERE o.status = 'delivery_failed')::int
            FROM orders o JOIN customers c ON c.tenant_id = o.tenant_id AND c.id = o.customer_id
            WHERE o.tenant_id = @tenant AND o.created_by = ANY(@users) AND (o.created_at AT TIME ZONE 'Asia/Baghdad')::date BETWEEN @from AND @to AND (@ctype::text IS NULL OR c.type = @ctype)
            GROUP BY o.created_by
            """, _ => { }, r => { var a = Of(r.GetGuid(0)); a.Orders = r.GetInt32(1); a.Delivered = r.GetInt32(2); a.DeliveryFailed = r.GetInt32(3); });
        await QueryAsync("""
            SELECT o.created_by, o.currency, sum(o.total)
            FROM orders o JOIN customers c ON c.tenant_id = o.tenant_id AND c.id = o.customer_id
            WHERE o.tenant_id = @tenant AND o.created_by = ANY(@users) AND o.status <> 'cancelled' AND (o.created_at AT TIME ZONE 'Asia/Baghdad')::date BETWEEN @from AND @to AND (@ctype::text IS NULL OR c.type = @ctype)
            GROUP BY o.created_by, o.currency
            """, _ => { }, r => Of(r.GetGuid(0)).Totals.Add(new CurrencyTotal(r.GetString(1), r.GetDecimal(2))));

        // Follow-ups due in the range (cancelled ones are not counted); overdue = still open and the due day is before today.
        await QueryAsync("""
            SELECT f.assignee_id, count(*) FILTER (WHERE f.status <> 'cancelled')::int, count(*) FILTER (WHERE f.status IN ('pending', 'in_progress') AND f.due_date < @today)::int
            FROM follow_ups f JOIN customers c ON c.tenant_id = f.tenant_id AND c.id = f.customer_id
            WHERE f.tenant_id = @tenant AND f.assignee_id = ANY(@users) AND f.due_date BETWEEN @from AND @to AND (@ctype::text IS NULL OR c.type = @ctype)
            GROUP BY f.assignee_id
            """, c => c.Parameters.Add(P("today", NpgsqlDbType.Date, today)), r => { var a = Of(r.GetGuid(0)); a.FollowBase = r.GetInt32(1); a.Overdue = r.GetInt32(2); });

        // Plan step 5.73. Samples given (not voided) in the range, by who gave them.
        await QueryAsync("""
            SELECT s.distributed_by, count(*)::int
            FROM sample_distributions s JOIN customers c ON c.tenant_id = s.tenant_id AND c.id = s.customer_id
            WHERE s.tenant_id = @tenant AND s.distributed_by = ANY(@users) AND s.status = 'given' AND (s.created_at AT TIME ZONE 'Asia/Baghdad')::date BETWEEN @from AND @to AND (@ctype::text IS NULL OR c.type = @ctype)
            GROUP BY s.distributed_by
            """, _ => { }, r => Of(r.GetGuid(0)).Samples = r.GetInt32(1));

        // Money the customer paid (not refunds), by who received it: confirmed by the finance manager, or still waiting for that; voided and replaced payments are not money.
        await QueryAsync("""
            SELECT p.received_by, p.status, p.currency, sum(p.amount)
            FROM payments p JOIN customers c ON c.tenant_id = p.tenant_id AND c.id = p.customer_id
            WHERE p.tenant_id = @tenant AND p.received_by = ANY(@users) AND p.direction = 'in' AND p.status IN ('confirmed', 'collected') AND (p.created_at AT TIME ZONE 'Asia/Baghdad')::date BETWEEN @from AND @to AND (@ctype::text IS NULL OR c.type = @ctype)
            GROUP BY p.received_by, p.status, p.currency
            """, _ => { }, r => (r.GetString(1) == "confirmed" ? Of(r.GetGuid(0)).PayConfirmed : Of(r.GetGuid(0)).PayWaiting).Add(new CurrencyTotal(r.GetString(2), r.GetDecimal(3))));

        // Returns that the sales manager approved, by who wrote them, with their value per currency.
        await QueryAsync("""
            SELECT r.created_by, r.currency, count(*)::int, sum(r.total)
            FROM returns r JOIN customers c ON c.tenant_id = r.tenant_id AND c.id = r.customer_id
            WHERE r.tenant_id = @tenant AND r.created_by = ANY(@users) AND r.status = 'approved' AND (r.created_at AT TIME ZONE 'Asia/Baghdad')::date BETWEEN @from AND @to AND (@ctype::text IS NULL OR c.type = @ctype)
            GROUP BY r.created_by, r.currency
            """, _ => { }, r => { var a = Of(r.GetGuid(0)); a.ReturnsApproved += r.GetInt32(2); a.ReturnTotals.Add(new CurrencyTotal(r.GetString(1), r.GetDecimal(3))); });

        static List<CurrencyTotal> Ordered(List<CurrencyTotal> list) => list.OrderBy(t => t.Currency, StringComparer.Ordinal).ToList();
        return acc.Where(p => p.Value.Planned + p.Value.DelayBase + p.Value.NewCustomers + p.Value.Orders + p.Value.FollowBase + p.Value.Totals.Count + p.Value.Samples + p.Value.PayConfirmed.Count + p.Value.PayWaiting.Count + p.Value.ReturnsApproved > 0)
            .ToDictionary(p => p.Key, p => new KpiCounts(p.Value.Planned, p.Value.Completed, p.Value.Failed, p.Value.DelayBase, p.Value.Delayed, p.Value.NewCustomers, p.Value.ApprovedNew, p.Value.Orders,
                p.Value.Delivered, p.Value.DeliveryFailed, p.Value.Totals.OrderBy(t => t.Currency, StringComparer.Ordinal).ToList(), p.Value.FollowBase, p.Value.Overdue,
                p.Value.Samples, Ordered(p.Value.PayConfirmed), Ordered(p.Value.PayWaiting), p.Value.ReturnsApproved, Ordered(p.Value.ReturnTotals),
                KpiReport.Net(p.Value.Totals, p.Value.ReturnTotals)));
    }

    // Plan step 5.74. The city of a customer is the place of kind city at or above his place (the same rule as the price of a city and the warehouse of a city).
    private const string CityOfCustomer = """
        WITH RECURSIVE up AS (
            SELECT c.id AS customer_id, p.id AS place_id, p.parent_id, p.kind, p.name, p.province_id FROM customers c JOIN places p ON p.tenant_id = c.tenant_id AND p.id = c.place_id WHERE c.tenant_id = @tenant
            UNION ALL
            SELECT up.customer_id, p.id, p.parent_id, p.kind, p.name, p.province_id FROM places p JOIN up ON p.tenant_id = @tenant AND p.id = up.parent_id),
        city AS (SELECT customer_id, place_id AS city_id, name, province_id FROM up WHERE kind = 'city')
        """;

    public async Task<IReadOnlyList<SalesRow>> SalesAsync(TenantId tenantId, IReadOnlyList<Guid> userIds, KpiFilter filter, string by, CancellationToken cancellationToken)
    {
        await using var connection = await dataSource.OpenConnectionAsync(cancellationToken);
        await using var transaction = await BeginAsync(connection, tenantId, cancellationToken);
        var users = userIds.ToArray();
        var warehouse = by == "warehouse";
        var cte = warehouse ? "" : CityOfCustomer;
        var province = by == "province";   // plan step 5.78: the province of the city of the customer
        string Key(string table) => warehouse ? $"{table}.warehouse_id" : province ? "pv.id" : "ct.city_id";
        string Name() => warehouse ? "w.name" : province ? "pv.name" : "ct.name";
        string Join(string table, string customer) => warehouse ? $"LEFT JOIN warehouses w ON w.tenant_id = {table}.tenant_id AND w.id = {table}.warehouse_id"
            : province ? $"LEFT JOIN city ct ON ct.customer_id = {table}.{customer} LEFT JOIN provinces pv ON pv.tenant_id = {table}.tenant_id AND pv.id = ct.province_id"
            : $"LEFT JOIN city ct ON ct.customer_id = {table}.{customer}";
        var rows = new Dictionary<Guid, (string? Name, int Orders, int Delivered, List<CurrencyTotal> OrderTotals, int Returns, List<CurrencyTotal> ReturnTotals)>();
        (string? Name, int Orders, int Delivered, List<CurrencyTotal> OrderTotals, int Returns, List<CurrencyTotal> ReturnTotals) Of(Guid? id, string? name)
        {
            var key = id ?? Guid.Empty;
            if (!rows.TryGetValue(key, out var row)) rows[key] = row = (name, 0, 0, [], 0, []);
            return row;
        }
        async Task QueryAsync(string sql, Action<NpgsqlDataReader> read)
        {
            await using var command = new NpgsqlCommand(sql, connection, transaction);
            AddFilter(command, tenantId, filter, users);
            await using var reader = await command.ExecuteReaderAsync(cancellationToken);
            while (await reader.ReadAsync(cancellationToken)) read(reader);
        }
        Guid? Id(NpgsqlDataReader r) => r.IsDBNull(0) ? null : r.GetGuid(0);
        string? NameOf(NpgsqlDataReader r) => r.IsDBNull(1) ? null : r.GetString(1);
        const string OrderWhere = "o.tenant_id = @tenant AND o.created_by = ANY(@users) AND o.status <> 'cancelled' AND (o.created_at AT TIME ZONE 'Asia/Baghdad')::date BETWEEN @from AND @to AND (@ctype::text IS NULL OR c.type = @ctype)";
        const string ReturnWhere = "r.tenant_id = @tenant AND r.created_by = ANY(@users) AND r.status = 'approved' AND (r.created_at AT TIME ZONE 'Asia/Baghdad')::date BETWEEN @from AND @to AND (@ctype::text IS NULL OR c.type = @ctype)";

        await QueryAsync($"""
            {cte}
            SELECT {Key("o")}, {Name()}, count(*)::int, count(*) FILTER (WHERE o.status = 'delivered')::int
            FROM orders o JOIN customers c ON c.tenant_id = o.tenant_id AND c.id = o.customer_id {Join("o", "customer_id")}
            WHERE {OrderWhere} GROUP BY 1, 2
            """, r => { var row = Of(Id(r), NameOf(r)); rows[Id(r) ?? Guid.Empty] = row with { Orders = r.GetInt32(2), Delivered = r.GetInt32(3) }; });
        await QueryAsync($"""
            {cte}
            SELECT {Key("o")}, {Name()}, o.currency, sum(o.total)
            FROM orders o JOIN customers c ON c.tenant_id = o.tenant_id AND c.id = o.customer_id {Join("o", "customer_id")}
            WHERE {OrderWhere} GROUP BY 1, 2, 3
            """, r => Of(Id(r), NameOf(r)).OrderTotals.Add(new CurrencyTotal(r.GetString(2), r.GetDecimal(3))));
        await QueryAsync($"""
            {cte}
            SELECT {Key("r")}, {Name()}, r.currency, count(*)::int, sum(r.total)
            FROM returns r JOIN customers c ON c.tenant_id = r.tenant_id AND c.id = r.customer_id {Join("r", "customer_id")}
            WHERE {ReturnWhere} GROUP BY 1, 2, 3
            """, r => { var row = Of(Id(r), NameOf(r)); row.ReturnTotals.Add(new CurrencyTotal(r.GetString(2), r.GetDecimal(4))); rows[Id(r) ?? Guid.Empty] = row with { Returns = row.Returns + r.GetInt32(3) }; });

        static List<CurrencyTotal> Ordered(List<CurrencyTotal> list) => list.OrderBy(t => t.Currency, StringComparer.Ordinal).ToList();
        return rows.Select(p => new SalesRow(p.Key == Guid.Empty ? null : p.Key, p.Value.Name, p.Value.Orders, p.Value.Delivered, Ordered(p.Value.OrderTotals), p.Value.Returns, Ordered(p.Value.ReturnTotals),
            KpiReport.Net(p.Value.OrderTotals, p.Value.ReturnTotals))).ToList();
    }

    public async Task<IReadOnlyList<AlertKpi>> AlertsAsync(TenantId tenantId, IReadOnlyList<Guid> userIds, IReadOnlyList<string> categories, KpiFilter filter, CancellationToken cancellationToken)
    {
        await using var connection = await dataSource.OpenConnectionAsync(cancellationToken);
        await using var transaction = await BeginAsync(connection, tenantId, cancellationToken);
        await using var command = new NpgsqlCommand("""
            SELECT a.kind, a.category, count(*)::int, count(*) FILTER (WHERE a.status = 'handled')::int,
                   count(*) FILTER (WHERE a.handled_outcome = 'valid')::int, count(*) FILTER (WHERE a.handled_outcome = 'suspicious')::int, count(*) FILTER (WHERE a.handled_outcome = 'fraud')::int
            FROM alerts a
            WHERE a.tenant_id = @tenant AND a.subject_user_id = ANY(@users) AND a.category = ANY(@categories) AND (a.occurred_at AT TIME ZONE 'Asia/Baghdad')::date BETWEEN @from AND @to
            GROUP BY a.kind, a.category ORDER BY a.category, a.kind
            """, connection, transaction);
        AddFilter(command, tenantId, filter, userIds.ToArray());
        command.Parameters.Add(P("categories", NpgsqlDbType.Array | NpgsqlDbType.Text, categories.ToArray()));
        var items = new List<AlertKpi>();
        await using var reader = await command.ExecuteReaderAsync(cancellationToken);
        while (await reader.ReadAsync(cancellationToken)) items.Add(new AlertKpi(reader.GetString(0), reader.GetString(1), reader.GetInt32(2), reader.GetInt32(3), reader.GetInt32(4), reader.GetInt32(5), reader.GetInt32(6)));
        return items;
    }
}
