-- Plan step 5.164 (docs/ERP-DESIGN.md, decision 7): how much a customer may owe and in how many days he pays. It only warns; no order is refused because of it. No row or an empty limit = no limit.
CREATE TABLE customer_credit_terms (
    tenant_id uuid NOT NULL REFERENCES tenants(id),
    customer_id uuid NOT NULL,
    limit_iqd numeric(18, 3) CHECK (limit_iqd >= 0),
    limit_usd numeric(18, 3) CHECK (limit_usd >= 0),
    payment_days integer CHECK (payment_days BETWEEN 0 AND 365),
    updated_by uuid NOT NULL,
    updated_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (tenant_id, customer_id),
    FOREIGN KEY (tenant_id, customer_id) REFERENCES customers(tenant_id, id),
    FOREIGN KEY (tenant_id, updated_by) REFERENCES users(tenant_id, id)
);
ALTER TABLE customer_credit_terms ENABLE ROW LEVEL SECURITY;
ALTER TABLE customer_credit_terms FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_policy ON customer_credit_terms FOR ALL USING (tenant_id = nullif(current_setting('app.current_tenant', true), '')::uuid) WITH CHECK (tenant_id = nullif(current_setting('app.current_tenant', true), '')::uuid);

-- What is still open of the account of a customer (null = of all) at the end of a day. An invoice is first lowered by what was written for it (its delivery, returns and payments linked to it), like on the
-- invoice itself; what is not linked to an invoice pays the oldest first. The sum of remaining is the balance, or nothing for a customer who paid more. due_date is null without agreed days.
CREATE FUNCTION customer_open_items(p_tenant uuid, p_customer uuid, p_day date) RETURNS TABLE (customer_id uuid, currency text, order_id uuid, item_date date, due_date date, amount numeric, remaining numeric) LANGUAGE sql STABLE AS $$
    WITH entries AS (
        SELECT l.customer_id, l.currency, l.order_id, coalesce(l.order_id, l.id) AS item, l.amount, (l.created_at AT TIME ZONE 'Asia/Baghdad')::date AS day, l.entry_kind
        FROM customer_ledger l WHERE l.tenant_id = p_tenant AND (p_customer IS NULL OR l.customer_id = p_customer) AND (l.created_at AT TIME ZONE 'Asia/Baghdad')::date <= p_day
    ), items AS (
        SELECT customer_id, currency, order_id, item, sum(amount) AS net, coalesce(min(day) FILTER (WHERE entry_kind = 'invoice'), min(day)) AS day FROM entries GROUP BY 1, 2, 3, 4
    ), credits AS (SELECT customer_id, currency, -sum(net) AS total FROM items WHERE net < 0 GROUP BY 1, 2),
    asked AS (SELECT i.*, sum(net) OVER (PARTITION BY customer_id, currency ORDER BY day, item) - net AS before FROM items i WHERE net > 0)
    SELECT a.customer_id, a.currency, a.order_id, a.day, a.day + t.payment_days, a.net, a.net - least(a.net, greatest(0, coalesce(c.total, 0) - a.before))
    FROM asked a LEFT JOIN credits c USING (customer_id, currency) LEFT JOIN customer_credit_terms t ON t.tenant_id = p_tenant AND t.customer_id = a.customer_id;
$$;

-- Per currency: what he owes, the orders that have no invoice yet, what is late, and his limit.
CREATE FUNCTION customer_credit_state(p_tenant uuid, p_customer uuid) RETURNS TABLE (currency text, balance numeric, open_orders numeric, overdue numeric, oldest_due date, credit_limit numeric) LANGUAGE sql STABLE AS $$
    SELECT c.currency, coalesce(b.total, 0), coalesce(o.total, 0), coalesce(d.total, 0), d.oldest, CASE c.currency WHEN 'IQD' THEN t.limit_iqd ELSE t.limit_usd END
    FROM (VALUES ('IQD'), ('USD')) AS c(currency)
    LEFT JOIN customer_credit_terms t ON t.tenant_id = p_tenant AND t.customer_id = p_customer
    LEFT JOIN LATERAL (SELECT sum(l.amount) AS total FROM customer_ledger l WHERE l.tenant_id = p_tenant AND l.customer_id = p_customer AND l.currency = c.currency) b ON true
    LEFT JOIN LATERAL (SELECT sum(x.total) AS total FROM orders x WHERE x.tenant_id = p_tenant AND x.customer_id = p_customer AND x.currency = c.currency AND x.finalized_at IS NULL AND x.status IN ('placed', 'preparing')) o ON true
    LEFT JOIN LATERAL (SELECT sum(i.remaining) AS total, min(i.due_date) AS oldest FROM customer_open_items(p_tenant, p_customer, baghdad_today()) i WHERE i.currency = c.currency AND i.remaining > 0 AND i.due_date < baghdad_today()) d ON true;
$$;
