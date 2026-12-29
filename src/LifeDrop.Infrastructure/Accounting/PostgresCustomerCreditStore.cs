using LifeDrop.Application.Accounting;
using LifeDrop.Domain.Common;
using Npgsql;
using static LifeDrop.Infrastructure.Accounting.AccountingSql;

namespace LifeDrop.Infrastructure.Accounting;

// Credit terms of the customers (migration 0118).
public sealed class PostgresCustomerCreditStore(NpgsqlDataSource dataSource) : ErpStore(dataSource), ICustomerCreditStore
{
    public Task<CustomerCreditDto> GetAsync(TenantId tenantId, Guid customerId, CancellationToken cancellationToken) =>
        ReadAsync(tenantId, async (transaction, _) =>
        {
            var state = await RowsAsync(Command(transaction, "SELECT currency, balance, open_orders, overdue, oldest_due, credit_limit FROM customer_credit_state(@tenant, @customer) ORDER BY 1", tenantId, P("customer", customerId)),
                r => new CreditStateDto(r.GetString(0), r.GetDecimal(1), r.GetDecimal(2), r.GetDecimal(3), Day(r, 4), Number(r, 5)), cancellationToken);
            var terms = await RowsAsync(Command(transaction, "SELECT t.limit_iqd, t.limit_usd, t.payment_days, u.email, t.updated_at FROM customer_credit_terms t LEFT JOIN users u ON u.tenant_id = t.tenant_id AND u.id = t.updated_by WHERE t.tenant_id = @tenant AND t.customer_id = @customer",
                tenantId, P("customer", customerId)), r => new CustomerCreditDto(Number(r, 0), Number(r, 1), r.IsDBNull(2) ? null : r.GetInt32(2), Text(r, 3), r.GetFieldValue<DateTimeOffset>(4), state), cancellationToken);
            return terms.SingleOrDefault() ?? new CustomerCreditDto(null, null, null, null, null, state);
        }, cancellationToken);

    public Task<LedgerResult> SetAsync(TenantId tenantId, UserId actorId, Guid customerId, CreditTermsRequest terms, CancellationToken cancellationToken) =>
        DoAsync(tenantId, actorId, "customer.credit_changed", customerId, """
            INSERT INTO customer_credit_terms (tenant_id, customer_id, limit_iqd, limit_usd, payment_days, updated_by) SELECT @tenant, id, @iqd, @usd, @days::int, @actor FROM customers WHERE tenant_id = @tenant AND id = @customer
            ON CONFLICT (tenant_id, customer_id) DO UPDATE SET limit_iqd = excluded.limit_iqd, limit_usd = excluded.limit_usd, payment_days = excluded.payment_days, updated_by = excluded.updated_by, updated_at = now() RETURNING true
            """, cancellationToken, P("customer", customerId), P("iqd", terms.LimitIqd), P("usd", terms.LimitUsd), P("days", (long?)terms.PaymentDays));
}
