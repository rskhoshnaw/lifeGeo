using LifeDrop.Application.Customers;
using LifeDrop.Application.Roles;
using LifeDrop.Domain.Common;
using LifeDrop.Infrastructure.Accounting;
using Npgsql;
using NpgsqlTypes;
using static LifeDrop.Infrastructure.Accounting.AccountingSql;

namespace LifeDrop.Infrastructure.Customers;

public sealed class PostgresCustomerFiguresStore(NpgsqlDataSource dataSource) : ErpStore(dataSource), ICustomerFiguresStore
{
    private static (string, NpgsqlDbType, object?)[] ScopeOf(AccessScope scope) => [P("scopeActor", scope.ActorId.Value), P("scopeRegion", scope.RegionId)];

    public Task<IReadOnlyList<CustomerFiguresDto>> FiguresAsync(TenantId tenantId, IReadOnlyCollection<Guid> customerIds, AccessScope scope, AccessScope? money, CancellationToken cancellationToken) =>
        ReadAsync<IReadOnlyList<CustomerFiguresDto>>(tenantId, async (transaction, _) =>
        {
            var ids = ("ids", NpgsqlDbType.Array | NpgsqlDbType.Uuid, (object?)customerIds.ToArray());
            var visits = await RowsAsync(Command(transaction, $"""
                SELECT customers.id, (SELECT max(h.occurred_at) FROM visits v JOIN visit_status_history h ON h.tenant_id = v.tenant_id AND h.visit_id = v.id AND h.to_status = 'Completed' WHERE v.tenant_id = customers.tenant_id AND v.customer_id = customers.id)
                FROM customers WHERE tenant_id = @tenant AND id = ANY (@ids) AND {PostgresCustomerStore.ReadScopeFilter(scope)}
                """, tenantId, [ids, .. ScopeOf(scope)]), r => (Id: r.GetGuid(0), At: r.IsDBNull(1) ? (DateTimeOffset?)null : r.GetFieldValue<DateTimeOffset>(1)), cancellationToken);
            var seen = new HashSet<Guid>();
            var sums = new List<(Guid Id, string Currency, decimal Balance, decimal Bought)>();
            if (money is not null)
            {
                seen = [.. await RowsAsync(Command(transaction, $"SELECT id FROM customers WHERE tenant_id = @tenant AND id = ANY (@ids) AND {PostgresCustomerStore.ReadScopeFilter(money)}", tenantId, [ids, .. ScopeOf(money)]), r => r.GetGuid(0), cancellationToken)];
                sums = await RowsAsync(Command(transaction, """
                    SELECT customer_id, currency, sum(amount), coalesce(sum(amount) FILTER (WHERE payment_id IS NULL AND (entry_kind IN ('invoice', 'return_credit') OR (entry_kind = 'adjustment' AND order_id IS NOT NULL)) AND created_at >= now() - interval '90 days'), 0)
                    FROM customer_ledger WHERE tenant_id = @tenant AND customer_id = ANY (@ids) GROUP BY customer_id, currency ORDER BY currency
                    """, tenantId, ids), r => (r.GetGuid(0), r.GetString(1), r.GetDecimal(2), r.GetDecimal(3)), cancellationToken);
            }
            IReadOnlyList<CurrencyAmountDto>? Of(Guid id, Func<(Guid Id, string Currency, decimal Balance, decimal Bought), decimal> value) =>
                seen.Contains(id) ? sums.Where(s => s.Id == id && value(s) != 0).Select(s => new CurrencyAmountDto(s.Currency, value(s))).ToList() : null;
            return visits.Select(v => new CustomerFiguresDto(v.Id, v.At, Of(v.Id, s => s.Balance), Of(v.Id, s => s.Bought))).ToList();
        }, cancellationToken);

    public Task<PhoneOwnersDto> PhoneOwnersAsync(TenantId tenantId, string phone, Guid? except, AccessScope scope, CancellationToken cancellationToken) =>
        ReadAsync(tenantId, async (transaction, _) =>
        {
            var found = await RowsAsync(Command(transaction, $"""
                SELECT id, code, name, coalesce({PostgresCustomerStore.ReadScopeFilter(scope)}, false) FROM customers
                WHERE tenant_id = @tenant AND archived_at IS NULL AND id IS DISTINCT FROM @except AND phone_key(@phone) IN (phone_key(phone), phone_key(phone2)) ORDER BY code LIMIT 50
                """, tenantId, [P("phone", phone), P("except", except), .. ScopeOf(scope)]), r => (Owner: new PhoneOwnerDto(r.GetGuid(0), r.GetString(1), r.GetString(2)), Seen: r.GetBoolean(3)), cancellationToken);
            return new PhoneOwnersDto(found.Where(f => f.Seen).Select(f => f.Owner).ToList(), found.Count(f => !f.Seen));
        }, cancellationToken);
}
