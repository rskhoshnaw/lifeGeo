-- Plan step 5.142b (owner 2026-12-28: the account follows deliveries and cancellations for the orders that existed before the change).
-- 1) An order that was handed over, delivered or failed without being finalized had no invoice in the account: its invoice is written at its total.
-- 2) A delivered order whose delivered value differs from its invoice gets an adjustment ('delivery settled', pro rata to the quantities delivered);
--    a failed delivery and a cancelled order that had an invoice get the reversal ('delivery failed' / 'order cancelled').
-- Only what is missing: re-running adds nothing. The ledger has forced row level security, so each tenant is set in turn.
DO $$
DECLARE
    t record;
BEGIN
    FOR t IN SELECT id FROM tenants LOOP
        PERFORM set_config('app.current_tenant', t.id::text, true);

        INSERT INTO customer_ledger (tenant_id, customer_id, currency, entry_kind, amount, order_id, note, created_by)
        SELECT o.tenant_id, o.customer_id, o.currency, 'invoice', o.total, o.id, 'backfill 5.142b: invoice', NULL
        FROM orders o
        WHERE o.tenant_id = t.id AND o.status IN ('handed_over', 'picked_up', 'on_the_way', 'delivered', 'delivery_failed') AND o.total <> 0
          AND NOT EXISTS (SELECT 1 FROM customer_ledger l WHERE l.tenant_id = o.tenant_id AND l.order_id = o.id AND l.entry_kind = 'invoice');

        INSERT INTO customer_ledger (tenant_id, customer_id, currency, entry_kind, amount, order_id, note, created_by)
        SELECT o.tenant_id, o.customer_id, o.currency, 'adjustment', d.target - d.booked, o.id,
               CASE o.status WHEN 'delivered' THEN 'delivery settled' WHEN 'delivery_failed' THEN 'delivery failed' ELSE 'order cancelled' END, NULL
        FROM orders o
        CROSS JOIN LATERAL (
            SELECT CASE o.status
                       WHEN 'delivered' THEN (SELECT CASE WHEN sum(i.quantity * i.unit_price) > 0
                           THEN round(o.total * coalesce(sum(i.delivered_quantity * i.unit_price), 0) / sum(i.quantity * i.unit_price), 3) ELSE o.total END
                           FROM order_items i WHERE i.tenant_id = o.tenant_id AND i.order_id = o.id)
                       ELSE 0 END AS target,
                   coalesce((SELECT sum(l.amount) FROM customer_ledger l WHERE l.tenant_id = o.tenant_id AND l.order_id = o.id AND l.entry_kind IN ('invoice', 'adjustment')), 0) AS booked) d
        WHERE o.tenant_id = t.id AND o.status IN ('delivered', 'delivery_failed', 'cancelled') AND d.target - d.booked <> 0;
    END LOOP;
    PERFORM set_config('app.current_tenant', '', true);
END
$$;
