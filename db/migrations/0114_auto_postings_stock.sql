-- Plan step 5.159 (docs/ERP-DESIGN.md, section 4): the automatic postings of goods and purchases; off like those of 0113. No new tables: the values come from 0109.
-- First the goods of a transaction get their values (finish_stock_moves), then the entries are written, so the product rows are always locked before the counter of the entries.

-- What the goods of an order that is over cost: goods still "with the driver" (their value when they left, less what came back) become the cost of the sale. The share of the free units stands apart.
CREATE FUNCTION order_goods_parts(p_tenant uuid, p_company uuid, p_order uuid) RETURNS jsonb LANGUAGE sql STABLE AS $$
    WITH moved AS (
        SELECT s.product_id, -sum(v.value) AS value FROM stock_movements s JOIN stock_movement_values v ON v.tenant_id = s.tenant_id AND v.movement_id = s.id
        WHERE s.tenant_id = p_tenant AND s.ref_id = p_order AND s.ref_type = 'order' GROUP BY s.product_id
    ), sold AS (SELECT product_id, sum(bonus_quantity) AS bonus, sum(coalesce(delivered_quantity, prepared_quantity, quantity) + bonus_quantity) AS quantity FROM order_items WHERE tenant_id = p_tenant AND order_id = p_order GROUP BY product_id
    ), t AS (SELECT coalesce(sum(m.value), 0) AS value, coalesce(sum(CASE WHEN s.quantity > 0 THEN round(m.value * s.bonus / s.quantity, 3) ELSE 0 END), 0) AS bonus FROM moved m LEFT JOIN sold s USING (product_id))
    SELECT gl_part(gl_system_account(p_tenant, p_company, 'cost_of_goods'), 'IQD', t.value - t.bonus) || gl_part(gl_system_account(p_tenant, p_company, 'bonus_cost'), 'IQD', t.bonus) || gl_part(gl_system_account(p_tenant, p_company, 'stock_with_driver'), 'IQD', -t.value) FROM t;
$$;

-- The other side of a change of the stock. p_closed: the order or transfer of the goods is over already (a cost that became known later).
CREATE FUNCTION stock_counter_account(p_tenant uuid, p_company uuid, p_kind text, p_closed boolean) RETURNS uuid LANGUAGE sql STABLE AS $$
    SELECT gl_system_account(p_tenant, p_company, CASE
        WHEN p_kind IN ('issue', 'delivery_back') THEN CASE WHEN p_closed THEN 'cost_of_goods' ELSE 'stock_with_driver' END
        WHEN p_kind IN ('transfer_out', 'transfer_in') THEN CASE WHEN p_closed THEN 'stock_loss' ELSE 'stock_in_transit' END
        WHEN p_kind = 'return_in' THEN 'cost_of_goods' WHEN p_kind = 'bonus_out' THEN 'bonus_cost' ELSE 'stock_loss' END);
$$;
CREATE FUNCTION stock_reference(p_tenant uuid, p_ref_type text, p_ref uuid) RETURNS text LANGUAGE sql STABLE AS $$
    SELECT CASE p_ref_type WHEN 'order' THEN (SELECT 'O-' || lpad(number::text, 6, '0') FROM orders WHERE tenant_id = p_tenant AND id = p_ref)
        WHEN 'transfer' THEN (SELECT 'T-' || lpad(number::text, 6, '0') FROM stock_transfers WHERE tenant_id = p_tenant AND id = p_ref)
        WHEN 'return' THEN (SELECT 'R-' || lpad(number::text, 6, '0') FROM returns WHERE tenant_id = p_tenant AND id = p_ref) END;
$$;

-- As in 0109, and with open books one entry for the goods of one document and kind. Receipts and returns of suppliers have their own entry below.
CREATE OR REPLACE FUNCTION finish_stock_moves(p_tenant uuid) RETURNS void LANGUAGE plpgsql AS $$
DECLARE
    v_ids uuid[] := value_moved_stock(p_tenant);
    v_company uuid;
    x record;
BEGIN
    IF v_ids IS NULL THEN RETURN; END IF;
    v_company := open_books(p_tenant);
    IF v_company IS NULL THEN RETURN; END IF;
    FOR x IN SELECT m.kind, m.ref_type, m.ref_id, min(array_position(v_ids, m.id)) AS n, (array_agg(m.actor_id))[1] AS actor, sum(v.value) AS value
             FROM stock_movements m JOIN stock_movement_values v ON v.tenant_id = m.tenant_id AND v.movement_id = m.id
             WHERE m.tenant_id = p_tenant AND m.id = ANY (v_ids) AND m.kind NOT IN ('receive', 'supplier_return') GROUP BY 1, 2, 3 ORDER BY 4 LOOP
        PERFORM post_auto(p_tenant, v_company, 'stock_movement', v_ids[x.n], 'stock_' || x.kind, stock_reference(p_tenant, x.ref_type, x.ref_id), (SELECT id FROM users WHERE tenant_id = p_tenant AND id = x.actor), NULL,
            gl_part(gl_system_account(p_tenant, v_company, 'inventory'), 'IQD', x.value) || gl_part(stock_counter_account(p_tenant, v_company, x.kind, false), 'IQD', -x.value));
    END LOOP;
END;
$$;

-- As in 0113, with the goods.
CREATE OR REPLACE FUNCTION post_order_closed() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    v_company uuid;
    v_order orders;
BEGIN
    PERFORM finish_stock_moves(NEW.tenant_id);
    v_company := open_books(NEW.tenant_id);
    IF v_company IS NULL OR is_wholesale_order(NEW.tenant_id, NEW.order_id) THEN RETURN NULL; END IF;
    SELECT * INTO STRICT v_order FROM orders WHERE tenant_id = NEW.tenant_id AND id = NEW.order_id;
    PERFORM post_auto(NEW.tenant_id, v_company, 'order_closed', NEW.order_id, 'order_' || NEW.status, 'O-' || lpad(v_order.number::text, 6, '0'), NEW.actor_id, NULL,
        order_sale_parts(NEW.tenant_id, v_company, v_order, NEW.status) || order_goods_parts(NEW.tenant_id, v_company, NEW.order_id));
    RETURN NULL;
END;
$$;

-- A transfer that arrived or was called back: goods that left and did not arrive are lost.
CREATE FUNCTION post_transfer_closed() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    v_company uuid;
    v_rest numeric;
BEGIN
    PERFORM finish_stock_moves(NEW.tenant_id);
    v_company := open_books(NEW.tenant_id);
    IF v_company IS NULL THEN RETURN NULL; END IF;
    SELECT -sum(v.value) INTO v_rest FROM stock_movements s JOIN stock_movement_values v ON v.tenant_id = s.tenant_id AND v.movement_id = s.id WHERE s.tenant_id = NEW.tenant_id AND s.ref_id = NEW.id AND s.ref_type = 'transfer';
    PERFORM post_auto(NEW.tenant_id, v_company, 'transfer_closed', NEW.id, 'transfer_short', stock_reference(NEW.tenant_id, 'transfer', NEW.id), NEW.closed_by, NULL,
        gl_part(gl_system_account(NEW.tenant_id, v_company, 'stock_loss'), 'IQD', v_rest) || gl_part(gl_system_account(NEW.tenant_id, v_company, 'stock_in_transit'), 'IQD', -v_rest));
    RETURN NULL;
END;
$$;
CREATE CONSTRAINT TRIGGER stock_transfers_post AFTER UPDATE ON stock_transfers DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN (OLD.status = 'sent' AND NEW.status <> 'sent') EXECUTE FUNCTION post_transfer_closed();

-- Broken goods that a customer gave back: no stock for sale, so their cost becomes a loss instead of the cost of a sale.
CREATE FUNCTION post_return_damaged() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    v_company uuid;
    v_value numeric;
BEGIN
    PERFORM finish_stock_moves(NEW.tenant_id);
    v_company := open_books(NEW.tenant_id);
    IF v_company IS NULL OR is_wholesale_order(NEW.tenant_id, NEW.order_id) THEN RETURN NULL; END IF;
    SELECT sum(round(i.quantity * coalesce(o.unit, c.average), 3)) INTO v_value FROM return_items i
    LEFT JOIN product_costs c ON c.tenant_id = i.tenant_id AND c.company_id = v_company AND c.product_id = i.product_id
    LEFT JOIN LATERAL (SELECT sum(v.value) / sum(v.quantity) AS unit FROM stock_movements s JOIN stock_movement_values v ON v.tenant_id = s.tenant_id AND v.movement_id = s.id
                       WHERE s.tenant_id = i.tenant_id AND s.ref_id = NEW.order_id AND s.product_id = i.product_id AND s.quantity < 0) o ON true
    WHERE i.tenant_id = NEW.tenant_id AND i.return_id = NEW.id AND i.destination = 'damaged' AND i.decision = 'approved';
    PERFORM post_auto(NEW.tenant_id, v_company, 'return_damaged', NEW.id, 'return_damaged', stock_reference(NEW.tenant_id, 'return', NEW.id), NEW.decided_by, NULL,
        gl_part(gl_system_account(NEW.tenant_id, v_company, 'stock_loss'), 'IQD', v_value) || gl_part(gl_system_account(NEW.tenant_id, v_company, 'cost_of_goods'), 'IQD', -v_value));
    RETURN NULL;
END;
$$;
CREATE CONSTRAINT TRIGGER returns_post_damaged AFTER UPDATE ON returns DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN (OLD.status = 'requested' AND NEW.status = 'approved') EXECUTE FUNCTION post_return_damaged();

-- Goods received, not billed yet: sound goods into the stock, broken ones a loss, and the price of the order is what we expect to owe. A receipt that is taken back does the opposite.
CREATE FUNCTION post_goods_received() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    v_company uuid;
    v_stock numeric;
    v_due numeric;
    v_broken numeric;
BEGIN
    PERFORM finish_stock_moves(NEW.tenant_id);
    v_company := open_books(NEW.tenant_id);
    IF v_company IS NULL THEN RETURN NULL; END IF;
    SELECT sum(round((quantity + damaged_quantity) * unit_cost, 3)), sum(round(damaged_quantity * unit_cost, 3)) INTO v_due, v_broken FROM goods_receipt_items WHERE tenant_id = NEW.tenant_id AND receipt_id = NEW.id;
    SELECT coalesce(sum(v.value), 0) INTO v_stock FROM stock_movements s JOIN stock_movement_values v ON v.tenant_id = s.tenant_id AND v.movement_id = s.id WHERE s.tenant_id = NEW.tenant_id AND s.ref_id = NEW.id;
    PERFORM post_auto(NEW.tenant_id, v_company, 'goods_receipt', NEW.id, CASE WHEN NEW.reverses_id IS NULL THEN 'goods_received' ELSE 'receipt_taken_back' END, NEW.number, NEW.created_by, NULL,
        gl_part(gl_system_account(NEW.tenant_id, v_company, 'inventory'), 'IQD', v_stock) || gl_part(gl_system_account(NEW.tenant_id, v_company, 'stock_loss'), 'IQD', v_broken)
        || gl_part(gl_system_account(NEW.tenant_id, v_company, 'purchase_variance'), 'IQD', v_due - v_stock - v_broken) || gl_part(gl_system_account(NEW.tenant_id, v_company, 'received_not_billed'), 'IQD', -v_due));
    RETURN NULL;
END;
$$;
CREATE CONSTRAINT TRIGGER goods_receipts_post AFTER INSERT ON goods_receipts DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION post_goods_received();

-- Every row of a supplier's account except a return is one entry against "payable".
CREATE FUNCTION post_supplier_ledger() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    v_company uuid := open_books(NEW.tenant_id);
    v_payable jsonb;
    v_parts jsonb;
    v_rate numeric;
    v_bill supplier_bills;
    v_payment supplier_payments;
    v_reference text;
BEGIN
    IF v_company IS NULL OR NEW.entry_kind = 'return' THEN RETURN NULL; END IF;
    v_rate := exchange_rate_on(NEW.tenant_id, v_company, baghdad_today());
    v_payable := gl_part(gl_system_account(NEW.tenant_id, v_company, 'payable'), NEW.currency, -NEW.amount, 'supplier', NEW.supplier_id);
    IF NEW.ref_type = 'supplier_bill' THEN
        SELECT * INTO STRICT v_bill FROM supplier_bills WHERE tenant_id = NEW.tenant_id AND id = NEW.ref_id;
        v_reference := v_bill.number;
        IF NEW.currency <> 'IQD' THEN v_rate := v_bill.rate; END IF;
        -- The difference to the price of the receipt, and the costs beside the goods, went where 0110 put them: to the goods that are here, else to the cost of those that are gone.
        SELECT gl_part(gl_system_account(NEW.tenant_id, v_company, 'received_not_billed'), 'IQD', (SELECT sum(received_value) FROM supplier_bill_items WHERE tenant_id = NEW.tenant_id AND bill_id = v_bill.id))
               || gl_part(gl_system_account(NEW.tenant_id, v_company, 'inventory'), 'IQD', sum(value_change)) || gl_part(gl_system_account(NEW.tenant_id, v_company, 'cost_of_goods'), 'IQD', sum(expense_change)) INTO v_parts
        FROM product_cost_events WHERE tenant_id = NEW.tenant_id AND ref_id = v_bill.id AND kind IN ('bill', 'landed');
    ELSIF NEW.ref_type = 'supplier_payment' THEN
        SELECT * INTO STRICT v_payment FROM supplier_payments WHERE tenant_id = NEW.tenant_id AND id = NEW.ref_id;
        v_reference := v_payment.number;
        SELECT gl_part(a.gl_account_id, v_payment.currency, -v_payment.amount)
               || gl_part(gl_system_account(NEW.tenant_id, v_company, 'exchange_difference'), 'IQD', CASE WHEN v_payment.currency = v_payment.settled_currency THEN 0 ELSE
                  round(v_payment.amount * CASE WHEN v_payment.currency = 'IQD' THEN 1 ELSE v_rate END, 3) - round(v_payment.settled_amount * CASE WHEN v_payment.settled_currency = 'IQD' THEN 1 ELSE v_rate END, 3) END) INTO v_parts
        FROM money_accounts a WHERE a.tenant_id = NEW.tenant_id AND a.id = v_payment.account_id;
    ELSE
        v_parts := gl_part(gl_system_account(NEW.tenant_id, v_company, CASE WHEN NEW.entry_kind = 'opening' THEN 'capital' ELSE 'purchase_variance' END), NEW.currency, NEW.amount);
    END IF;
    PERFORM post_auto(NEW.tenant_id, v_company, 'supplier_ledger', NEW.id, 'supplier_' || NEW.entry_kind || CASE WHEN (NEW.entry_kind = 'bill' AND NEW.amount < 0) OR (NEW.entry_kind = 'payment' AND NEW.amount > 0) THEN '_taken_back' ELSE '' END,
        v_reference, NEW.created_by, v_rate, v_parts || v_payable);
    RETURN NULL;
END;
$$;
CREATE CONSTRAINT TRIGGER supplier_ledger_post AFTER INSERT ON supplier_ledger DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION post_supplier_ledger();

-- Goods that went back to a supplier: out of the stock at the average, less owed for what was billed, less expected for what was not; broken goods were a loss when they came. What is left is a price difference.
CREATE FUNCTION post_supplier_returned() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    v_company uuid;
    v_parts jsonb;
    v_base numeric;
BEGIN
    PERFORM finish_stock_moves(NEW.tenant_id);
    v_company := open_books(NEW.tenant_id);
    IF v_company IS NULL THEN RETURN NULL; END IF;
    SELECT gl_part(gl_system_account(NEW.tenant_id, v_company, 'received_not_billed'), 'IQD', sum(round(i.unbilled_quantity * g.unit_cost, 3))) || gl_part(gl_system_account(NEW.tenant_id, v_company, 'stock_loss'), 'IQD', -sum(round(i.damaged_quantity * g.unit_cost, 3))) INTO v_parts
    FROM supplier_return_items i JOIN goods_receipt_items g ON g.tenant_id = i.tenant_id AND g.id = i.receipt_item_id WHERE i.tenant_id = NEW.tenant_id AND i.return_id = NEW.id;
    SELECT v_parts || gl_part(gl_system_account(NEW.tenant_id, v_company, 'inventory'), 'IQD', sum(v.value)) INTO v_parts
    FROM stock_movements s JOIN stock_movement_values v ON v.tenant_id = s.tenant_id AND v.movement_id = s.id WHERE s.tenant_id = NEW.tenant_id AND s.ref_id = NEW.id;
    SELECT sum((x ->> 'amount')::numeric) + round(NEW.total * NEW.rate, 3) INTO v_base FROM jsonb_array_elements(v_parts) x;
    PERFORM post_auto(NEW.tenant_id, v_company, 'supplier_return', NEW.id, CASE WHEN NEW.reverses_id IS NULL THEN 'supplier_return' ELSE 'supplier_return_taken_back' END, NEW.number, NEW.created_by, NEW.rate,
        gl_part(gl_system_account(NEW.tenant_id, v_company, 'payable'), NEW.currency, NEW.total, 'supplier', NEW.supplier_id) || v_parts || gl_part(gl_system_account(NEW.tenant_id, v_company, 'purchase_variance'), 'IQD', -v_base));
    RETURN NULL;
END;
$$;
CREATE CONSTRAINT TRIGGER supplier_returns_post AFTER INSERT ON supplier_returns DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION post_supplier_returned();

-- A cost that was typed, or found with the first purchase. Goods that had no cost when the books were opened belong to the opening balance; a corrected cost is a price difference.
-- Goods that moved without a cost since then get theirs now, each where it went; goods that were first counted without a cost were there before, so they belong to the opening balance too.
CREATE FUNCTION post_product_cost() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    v_company uuid;
    v_parts jsonb;
    v_total numeric;
BEGIN
    PERFORM finish_stock_moves(NEW.tenant_id);
    v_company := open_books(NEW.tenant_id);
    IF v_company IS NULL THEN RETURN NULL; END IF;
    v_parts := gl_part(gl_system_account(NEW.tenant_id, v_company, 'inventory'), 'IQD', NEW.value_change);
    SELECT v_parts || coalesce(jsonb_agg(p -> 0), '[]'::jsonb) INTO v_parts FROM (
        SELECT gl_part(stock_counter_account(NEW.tenant_id, v_company, m.kind,
                   CASE WHEN m.ref_type = 'order' THEN (SELECT o.status IN ('delivered', 'delivery_failed') FROM orders o WHERE o.tenant_id = m.tenant_id AND o.id = m.ref_id)
                        WHEN m.ref_type = 'transfer' THEN (SELECT t.status <> 'sent' FROM stock_transfers t WHERE t.tenant_id = m.tenant_id AND t.id = m.ref_id) END), 'IQD', -v.value) AS p
        FROM stock_movement_values v JOIN stock_movements m ON m.tenant_id = v.tenant_id AND m.id = v.movement_id WHERE v.tenant_id = NEW.tenant_id AND v.cost_event_id = NEW.id AND NOT (m.kind IN ('count', 'adjust') AND v.value > 0)) q;
    SELECT sum((x ->> 'amount')::numeric) INTO v_total FROM jsonb_array_elements(v_parts) x;
    PERFORM post_auto(NEW.tenant_id, v_company, 'product_cost_event', NEW.id, CASE WHEN NEW.old_average IS NULL THEN 'cost_found' ELSE 'cost_changed' END, (SELECT code FROM products WHERE tenant_id = NEW.tenant_id AND id = NEW.product_id), NEW.actor_id, NULL,
        v_parts || gl_part(gl_system_account(NEW.tenant_id, v_company, CASE WHEN NEW.old_average IS NULL THEN 'capital' ELSE 'purchase_variance' END), 'IQD', -v_total));
    RETURN NULL;
END;
$$;
CREATE CONSTRAINT TRIGGER product_cost_events_post AFTER INSERT ON product_cost_events DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN (NEW.kind IN ('set', 'first_purchase')) EXECUTE FUNCTION post_product_cost();

-- As in 0113; the goods are finished first, in every trigger that writes an entry.
CREATE FUNCTION finish_stock_first() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    PERFORM finish_stock_moves(NEW.tenant_id);
    RETURN NULL;
END;
$$;
-- Triggers of one row run in the order of their names: a_ before customer_ledger_post.
CREATE CONSTRAINT TRIGGER a_stock_first AFTER INSERT ON customer_ledger DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION finish_stock_first();
CREATE CONSTRAINT TRIGGER a_stock_first AFTER INSERT ON supplier_ledger DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION finish_stock_first();
