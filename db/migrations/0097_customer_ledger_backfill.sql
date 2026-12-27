-- Plan step 5.131 (owner 2026-12-27: move the earlier payments into the customer's account).
-- Writes the rows that steps 5.129 (invoices) and 5.130 (payments) would have written, for the data that exists before them.
-- Only what is missing: an order gets invoice rows up to its current total, and a counted payment (collected or confirmed) with no rows gets its row.
-- A payment voided or superseded before 5.130 never had its row, so it is skipped (it would net to zero). Safe to run once; re-running adds nothing.
-- The migration runs as the owner, and the ledger has forced row level security, so each tenant is set in turn.
DO $$
DECLARE
    t record;
BEGIN
    FOR t IN SELECT id FROM tenants LOOP
        PERFORM set_config('app.current_tenant', t.id::text, true);

        INSERT INTO customer_ledger (tenant_id, customer_id, currency, entry_kind, amount, order_id, note, created_by)
        SELECT o.tenant_id, o.customer_id, o.currency, 'invoice', d.delta, o.id, 'backfill 5.131: invoice', NULL
        FROM orders o
        CROSS JOIN LATERAL (SELECT o.total - coalesce((SELECT sum(l.amount) FROM customer_ledger l WHERE l.tenant_id = o.tenant_id AND l.order_id = o.id AND l.entry_kind = 'invoice'), 0) AS delta) d
        WHERE o.tenant_id = t.id AND o.finalized_at IS NOT NULL AND d.delta <> 0;

        INSERT INTO customer_ledger (tenant_id, customer_id, currency, entry_kind, amount, order_id, payment_id, note, created_by)
        SELECT p.tenant_id, p.customer_id, p.currency, CASE WHEN p.direction = 'in' THEN 'payment' ELSE 'refund' END,
            CASE WHEN p.direction = 'in' THEN -p.amount ELSE p.amount END, p.order_id, p.id, 'backfill 5.131: payment ' || p.number, NULL
        FROM payments p
        WHERE p.tenant_id = t.id AND p.status IN ('collected', 'confirmed')
          AND NOT EXISTS (SELECT 1 FROM customer_ledger l WHERE l.tenant_id = p.tenant_id AND l.payment_id = p.id);
    END LOOP;
    PERFORM set_config('app.current_tenant', '', true);
END
$$;
