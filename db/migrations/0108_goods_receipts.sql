-- Plan step 5.153 (docs/ERP-DESIGN.md, sections 3 and 8): goods that come in for a purchase order. New tables; one trigger function of 0107 grows; stock_movements is written only through
-- stock_move (0098), as everywhere.
--   goods_receipts      : one delivery of a supplier into the warehouse of the order. Rows are only added. A wrong receipt is taken back once by a second one with reverses_id.
--   goods_receipt_items : what came, by batch. quantity = sound goods (they go into the stock), damaged_quantity = came broken (warehouse_damaged_stock). A product with tracks_expiry needs both a
--                         batch and an expiry date, in every warehouse. unit_cost = the price of the order in the base currency, at the rate of that day.
-- LD112: more than was ordered; LD113: batch or expiry date missing or passed; LD114: the goods are not in the warehouse any more.
CREATE TABLE goods_receipts (
    id uuid PRIMARY KEY,
    seq bigint GENERATED ALWAYS AS IDENTITY,
    tenant_id uuid NOT NULL REFERENCES tenants(id),
    company_id uuid NOT NULL,
    number text NOT NULL,
    order_id uuid NOT NULL,
    supplier_id uuid NOT NULL,
    warehouse_id uuid NOT NULL,
    receipt_date date NOT NULL,
    delivery_note text CHECK (char_length(delivery_note) BETWEEN 1 AND 80),
    note text CHECK (char_length(note) BETWEEN 1 AND 500),
    reverses_id uuid,
    created_by uuid NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (tenant_id, company_id, id),
    CONSTRAINT goods_receipts_number_key UNIQUE (tenant_id, company_id, number),
    CONSTRAINT goods_receipts_reverses_key UNIQUE (tenant_id, reverses_id),
    FOREIGN KEY (tenant_id, company_id, order_id) REFERENCES purchase_orders(tenant_id, company_id, id),
    FOREIGN KEY (tenant_id, company_id, supplier_id) REFERENCES suppliers(tenant_id, company_id, id),
    FOREIGN KEY (tenant_id, company_id, reverses_id) REFERENCES goods_receipts(tenant_id, company_id, id),
    FOREIGN KEY (tenant_id, warehouse_id) REFERENCES warehouses(tenant_id, id),
    FOREIGN KEY (tenant_id, created_by) REFERENCES users(tenant_id, id)
);
CREATE INDEX goods_receipts_list_idx ON goods_receipts (tenant_id, company_id, seq DESC);
CREATE INDEX goods_receipts_order_idx ON goods_receipts (tenant_id, order_id);

-- In a reversal the quantities are below zero, so the sum over all receipts is what is really here.
CREATE TABLE goods_receipt_items (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id uuid NOT NULL REFERENCES tenants(id),
    company_id uuid NOT NULL,
    receipt_id uuid NOT NULL,
    line_no integer NOT NULL CHECK (line_no > 0),
    order_item_id uuid NOT NULL,
    product_id uuid NOT NULL,
    batch_number text CHECK (char_length(btrim(batch_number)) BETWEEN 1 AND 40),
    expiry_date date,
    quantity numeric(18, 3) NOT NULL,
    damaged_quantity numeric(18, 3) NOT NULL DEFAULT 0,
    unit_cost numeric(24, 8) NOT NULL CHECK (unit_cost >= 0),
    UNIQUE (tenant_id, company_id, id),
    UNIQUE (tenant_id, receipt_id, line_no),
    CONSTRAINT goods_receipt_items_some CHECK (quantity <> 0 OR damaged_quantity <> 0),
    CONSTRAINT goods_receipt_items_one_side CHECK ((quantity >= 0 AND damaged_quantity >= 0) OR (quantity <= 0 AND damaged_quantity <= 0)),
    FOREIGN KEY (tenant_id, company_id, receipt_id) REFERENCES goods_receipts(tenant_id, company_id, id),
    FOREIGN KEY (tenant_id, company_id, order_item_id) REFERENCES purchase_order_items(tenant_id, company_id, id),
    FOREIGN KEY (tenant_id, product_id) REFERENCES products(tenant_id, id)
);
CREATE INDEX goods_receipt_items_order_item_idx ON goods_receipt_items (tenant_id, order_item_id);
CREATE TRIGGER goods_receipts_append_only BEFORE UPDATE OR DELETE ON goods_receipts FOR EACH ROW EXECUTE FUNCTION refuse_change();
CREATE TRIGGER goods_receipts_no_truncate BEFORE TRUNCATE ON goods_receipts FOR EACH STATEMENT EXECUTE FUNCTION refuse_change();
CREATE TRIGGER goods_receipt_items_append_only BEFORE UPDATE OR DELETE ON goods_receipt_items FOR EACH ROW EXECUTE FUNCTION refuse_change();
CREATE TRIGGER goods_receipt_items_no_truncate BEFORE TRUNCATE ON goods_receipt_items FOR EACH STATEMENT EXECUTE FUNCTION refuse_change();

DO $$
DECLARE
    v_table text;
BEGIN
    FOREACH v_table IN ARRAY ARRAY['goods_receipts', 'goods_receipt_items'] LOOP
        EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', v_table);
        EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', v_table);
        EXECUTE format('CREATE POLICY tenant_isolation_policy ON %I FOR ALL USING (tenant_id = nullif(current_setting(''app.current_tenant'', true), '''')::uuid) WITH CHECK (tenant_id = nullif(current_setting(''app.current_tenant'', true), '''')::uuid)', v_table);
    END LOOP;
END
$$;

-- What one unit of a currency is in the base currency on a day; without a rate up to that day: LD104.
CREATE FUNCTION base_rate(p_tenant uuid, p_company uuid, p_currency text, p_day date) RETURNS numeric LANGUAGE plpgsql STABLE AS $$
DECLARE
    v_rate numeric := CASE WHEN p_currency = 'IQD' THEN 1 ELSE exchange_rate_on(p_tenant, p_company, p_day) END;
BEGIN
    IF v_rate IS NULL THEN RAISE EXCEPTION 'no exchange rate for this day' USING ERRCODE = 'LD104'; END IF;
    RETURN v_rate;
END;
$$;

-- What came for a line of an order, sound and damaged together: the supplier delivered both.
CREATE FUNCTION received_quantity(p_tenant uuid, p_order_item uuid) RETURNS numeric LANGUAGE sql STABLE AS $$
    SELECT coalesce(sum(quantity + damaged_quantity), 0) FROM goods_receipt_items WHERE tenant_id = p_tenant AND order_item_id = p_order_item;
$$;

-- An order that goods came for is not cancelled any more, and a quantity does not go below what came.
CREATE FUNCTION purchase_order_received_check() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF NEW.status = 'cancelled' AND OLD.status = 'approved' AND EXISTS (SELECT 1 FROM purchase_order_items i WHERE i.tenant_id = NEW.tenant_id AND i.order_id = NEW.id AND received_quantity(i.tenant_id, i.id) <> 0) THEN
        RAISE EXCEPTION 'goods came for this order' USING ERRCODE = 'LD110';
    END IF;
    RETURN NEW;
END;
$$;
CREATE TRIGGER purchase_orders_received_check BEFORE UPDATE ON purchase_orders FOR EACH ROW EXECUTE FUNCTION purchase_order_received_check();

-- An approver changes how much is ordered of one line of an approved order (the supplier sends more or less). False: it is this much already. NULL: no such line.
CREATE FUNCTION change_purchase_order_quantity(p_tenant uuid, p_order uuid, p_item uuid, p_quantity numeric, p_reason text, p_actor uuid) RETURNS boolean LANGUAGE plpgsql AS $$
DECLARE
    v_order purchase_orders;
    v_old numeric;
    v_code text;
BEGIN
    SELECT * INTO v_order FROM purchase_orders WHERE tenant_id = p_tenant AND id = p_order FOR UPDATE;
    SELECT i.quantity, p.code INTO v_old, v_code FROM purchase_order_items i JOIN products p ON p.tenant_id = i.tenant_id AND p.id = i.product_id WHERE i.tenant_id = p_tenant AND i.order_id = p_order AND i.id = p_item;
    IF NOT FOUND THEN RETURN NULL; END IF;
    IF v_order.status <> 'approved' THEN RAISE EXCEPTION 'the order is not approved' USING ERRCODE = 'LD110'; END IF;
    IF v_old = p_quantity THEN RETURN false; END IF;
    IF p_quantity < received_quantity(p_tenant, p_item) THEN RAISE EXCEPTION 'less than what came' USING ERRCODE = 'LD107'; END IF;
    UPDATE purchase_order_items SET quantity = p_quantity WHERE tenant_id = p_tenant AND id = p_item;
    UPDATE purchase_orders SET total = (SELECT sum(round(quantity * unit_price, 3)) FROM purchase_order_items WHERE tenant_id = p_tenant AND order_id = p_order), version = version + 1, updated_at = now()
    WHERE tenant_id = p_tenant AND id = p_order;
    INSERT INTO purchase_order_events (tenant_id, company_id, order_id, action, note, actor_id)
    VALUES (p_tenant, v_order.company_id, p_order, 'quantity_changed', left(format('%s: %s -> %s. %s', v_code, trim_scale(v_old), trim_scale(p_quantity), p_reason), 500), p_actor);
    RETURN true;
END;
$$;

-- One batch of a product leaves the warehouse (stock_move always takes the earliest expiry). Never more than the batch holds: LD114.
CREATE FUNCTION stock_move_batch_out(p_tenant uuid, p_warehouse uuid, p_product uuid, p_quantity numeric, p_kind text, p_actor uuid, p_ref_type text, p_ref_id uuid, p_batch text, p_expiry date, p_note text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE
    v_before numeric;
BEGIN
    SELECT quantity INTO v_before FROM warehouse_stock WHERE tenant_id = p_tenant AND warehouse_id = p_warehouse AND product_id = p_product FOR UPDATE;
    UPDATE stock_batches SET quantity = quantity - p_quantity, updated_at = now()
    WHERE tenant_id = p_tenant AND warehouse_id = p_warehouse AND product_id = p_product AND batch_number = coalesce(p_batch, 'NOBATCH') AND expiry_date = coalesce(p_expiry, DATE '9999-12-31') AND quantity >= p_quantity;
    IF NOT FOUND OR coalesce(v_before, 0) < p_quantity THEN RAISE EXCEPTION 'the batch holds less than this' USING ERRCODE = 'LD114'; END IF;
    INSERT INTO stock_movements (tenant_id, warehouse_id, product_id, kind, quantity, balance_after, batch_number, expiry_date, ref_type, ref_id, note, actor_id)
    VALUES (p_tenant, p_warehouse, p_product, p_kind, -p_quantity, v_before - p_quantity, coalesce(p_batch, 'NOBATCH'), coalesce(p_expiry, DATE '9999-12-31'), p_ref_type, p_ref_id, p_note, p_actor);
    UPDATE warehouse_stock SET quantity = quantity - p_quantity, updated_at = now(), updated_by = p_actor WHERE tenant_id = p_tenant AND warehouse_id = p_warehouse AND product_id = p_product;
END;
$$;

-- p_items: [{"orderItemId", "batch", "expiry", "quantity", "damaged"}]. NULL: no such order. The same id again changes nothing.
CREATE FUNCTION post_goods_receipt(p_tenant uuid, p_id uuid, p_order uuid, p_date date, p_delivery_note text, p_note text, p_items jsonb, p_actor uuid) RETURNS uuid LANGUAGE plpgsql AS $$
DECLARE
    v_order purchase_orders;
    v_rate numeric;
    x record;
BEGIN
    PERFORM lock_document(p_id);
    IF EXISTS (SELECT 1 FROM goods_receipts WHERE tenant_id = p_tenant AND id = p_id) THEN RETURN p_id; END IF;
    SELECT * INTO v_order FROM purchase_orders WHERE tenant_id = p_tenant AND id = p_order FOR UPDATE;   -- two receipts of one order wait for each other
    IF NOT FOUND THEN RETURN NULL; END IF;
    IF v_order.status <> 'approved' THEN RAISE EXCEPTION 'the order is not approved' USING ERRCODE = 'LD110'; END IF;
    v_rate := base_rate(p_tenant, v_order.company_id, v_order.currency, p_date);
    INSERT INTO goods_receipts (id, tenant_id, company_id, number, order_id, supplier_id, warehouse_id, receipt_date, delivery_note, note, created_by)
    VALUES (p_id, p_tenant, v_order.company_id, next_document_number(p_tenant, v_order.company_id, 'GR', extract(year FROM p_date)::int), p_order, v_order.supplier_id, v_order.warehouse_id, p_date, p_delivery_note, p_note, p_actor);
    FOR x IN
        SELECT e.n, i.id AS item, i.product_id, i.quantity AS ordered, i.unit_price, p.tracks_expiry, nullif(btrim(e.v ->> 'batch'), '') AS batch, (e.v ->> 'expiry')::date AS expiry,
               coalesce((e.v ->> 'quantity')::numeric, 0) AS good, coalesce((e.v ->> 'damaged')::numeric, 0) AS damaged
        FROM jsonb_array_elements(p_items) WITH ORDINALITY e(v, n)
        LEFT JOIN purchase_order_items i ON i.tenant_id = p_tenant AND i.order_id = p_order AND i.id = (e.v ->> 'orderItemId')::uuid
        LEFT JOIN products p ON p.tenant_id = p_tenant AND p.id = i.product_id
        ORDER BY i.product_id, e.n
    LOOP
        IF x.item IS NULL OR x.good < 0 OR x.damaged < 0 THEN RAISE EXCEPTION 'not a line of the order' USING ERRCODE = 'LD107'; END IF;
        IF (x.batch IS NULL) <> (x.expiry IS NULL) OR (x.good > 0 AND ((x.tracks_expiry AND x.batch IS NULL) OR x.expiry < p_date)) THEN
            RAISE EXCEPTION 'batch and expiry date are needed and must not be passed' USING ERRCODE = 'LD113';
        END IF;
        IF received_quantity(p_tenant, x.item) + x.good + x.damaged > x.ordered THEN RAISE EXCEPTION 'more than was ordered' USING ERRCODE = 'LD112'; END IF;
        INSERT INTO goods_receipt_items (tenant_id, company_id, receipt_id, line_no, order_item_id, product_id, batch_number, expiry_date, quantity, damaged_quantity, unit_cost)
        VALUES (p_tenant, v_order.company_id, p_id, x.n, x.item, x.product_id, x.batch, x.expiry, x.good, x.damaged, round(x.unit_price * v_rate, 8));
        IF x.good > 0 THEN
            PERFORM stock_move(p_tenant, v_order.warehouse_id, x.product_id, x.good, 'receive', p_actor, 'goods_receipt', p_id, x.batch, x.expiry, true, p_note);
        END IF;
        IF x.damaged > 0 THEN
            INSERT INTO warehouse_damaged_stock (tenant_id, warehouse_id, product_id, quantity, updated_by) VALUES (p_tenant, v_order.warehouse_id, x.product_id, x.damaged, p_actor)
            ON CONFLICT (tenant_id, warehouse_id, product_id) DO UPDATE SET quantity = warehouse_damaged_stock.quantity + EXCLUDED.quantity, updated_at = now(), updated_by = EXCLUDED.updated_by;
        END IF;
    END LOOP;
    RETURN p_id;
END;
$$;

-- Takes a whole receipt back while its goods are still here. The order can receive them again.
CREATE FUNCTION reverse_goods_receipt(p_tenant uuid, p_id uuid, p_receipt uuid, p_date date, p_reason text, p_actor uuid) RETURNS uuid LANGUAGE plpgsql AS $$
DECLARE
    v_old goods_receipts;
    x record;
BEGIN
    PERFORM lock_document(p_receipt);
    IF EXISTS (SELECT 1 FROM goods_receipts WHERE tenant_id = p_tenant AND id = p_id AND reverses_id = p_receipt) THEN RETURN p_id; END IF;
    SELECT * INTO v_old FROM goods_receipts WHERE tenant_id = p_tenant AND id = p_receipt;
    IF NOT FOUND THEN RETURN NULL; END IF;
    IF EXISTS (SELECT 1 FROM goods_receipts WHERE tenant_id = p_tenant AND reverses_id = p_receipt) THEN RAISE EXCEPTION 'taken back before' USING ERRCODE = 'LD108'; END IF;
    IF v_old.reverses_id IS NOT NULL THEN RAISE EXCEPTION 'a reversal is not reversed' USING ERRCODE = 'LD107'; END IF;
    PERFORM 1 FROM purchase_orders WHERE tenant_id = p_tenant AND id = v_old.order_id FOR UPDATE;
    INSERT INTO goods_receipts (id, tenant_id, company_id, number, order_id, supplier_id, warehouse_id, receipt_date, delivery_note, note, reverses_id, created_by)
    VALUES (p_id, p_tenant, v_old.company_id, next_document_number(p_tenant, v_old.company_id, 'GR', extract(year FROM p_date)::int), v_old.order_id, v_old.supplier_id, v_old.warehouse_id, p_date, v_old.delivery_note, p_reason, p_receipt, p_actor);
    INSERT INTO goods_receipt_items (tenant_id, company_id, receipt_id, line_no, order_item_id, product_id, batch_number, expiry_date, quantity, damaged_quantity, unit_cost)
    SELECT p_tenant, company_id, p_id, line_no, order_item_id, product_id, batch_number, expiry_date, -quantity, -damaged_quantity, unit_cost FROM goods_receipt_items WHERE tenant_id = p_tenant AND receipt_id = p_receipt;
    FOR x IN SELECT * FROM goods_receipt_items WHERE tenant_id = p_tenant AND receipt_id = p_receipt ORDER BY product_id, line_no LOOP
        IF x.quantity > 0 THEN PERFORM stock_move_batch_out(p_tenant, v_old.warehouse_id, x.product_id, x.quantity, 'receive', p_actor, 'goods_receipt', p_id, x.batch_number, x.expiry_date, p_reason); END IF;
        IF x.damaged_quantity > 0 THEN
            UPDATE warehouse_damaged_stock SET quantity = quantity - x.damaged_quantity, updated_at = now(), updated_by = p_actor
            WHERE tenant_id = p_tenant AND warehouse_id = v_old.warehouse_id AND product_id = x.product_id AND quantity >= x.damaged_quantity;
            IF NOT FOUND THEN RAISE EXCEPTION 'the damaged goods are not here any more' USING ERRCODE = 'LD114'; END IF;
        END IF;
    END LOOP;
    RETURN p_id;
END;
$$;
