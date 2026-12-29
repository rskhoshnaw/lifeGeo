-- Plan step 5.154 (docs/ERP-DESIGN.md, sections 1 and 4): what the goods cost. One weighted average of every product over the whole company; goods still leave by first expiry.
--   product_costs         : quantity in our own warehouses, its value and the average, all in the base currency. average null = the cost is not known (never zero).
--   stock_movement_values : what one movement was worth when it happened. Rows are only added; a movement without a row had no known cost.
--   product_cost_events   : every change of a value that is not a movement: a cost typed or imported, the first purchase price, the difference of a bill, landed costs.
-- The values are worked out at the end of the transaction that moves the goods; nothing of the movement itself changes. The goods of a wholesaler are not ours and have no value here.
ALTER TABLE stock_movements ADD CONSTRAINT stock_movements_tenant_key UNIQUE (tenant_id, id);

CREATE TABLE product_costs (
    tenant_id uuid NOT NULL REFERENCES tenants(id),
    company_id uuid NOT NULL,
    product_id uuid NOT NULL,
    quantity numeric(18, 3) NOT NULL DEFAULT 0,
    value numeric(18, 3) NOT NULL DEFAULT 0 CHECK (value >= 0),
    average numeric(24, 8) CHECK (average >= 0),
    updated_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (tenant_id, company_id, product_id),
    CONSTRAINT product_costs_unknown CHECK (average IS NOT NULL OR value = 0),
    FOREIGN KEY (tenant_id, company_id) REFERENCES companies(tenant_id, id),
    FOREIGN KEY (tenant_id, product_id) REFERENCES products(tenant_id, id)
);

-- cost_event_id: the cost became known only later, by this event.
-- value: what the stock changed by. source_value: what the document says (the price of a receipt that is taken back); the two differ only when the average moved in between.
CREATE TABLE stock_movement_values (
    tenant_id uuid NOT NULL REFERENCES tenants(id),
    movement_id uuid NOT NULL,
    company_id uuid NOT NULL,
    product_id uuid NOT NULL,
    quantity numeric(18, 3) NOT NULL,
    value numeric(18, 3) NOT NULL,
    source_value numeric(18, 3) NOT NULL,
    cost_event_id uuid,
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (tenant_id, movement_id),
    FOREIGN KEY (tenant_id, movement_id) REFERENCES stock_movements(tenant_id, id),
    FOREIGN KEY (tenant_id, company_id) REFERENCES companies(tenant_id, id),
    FOREIGN KEY (tenant_id, product_id) REFERENCES products(tenant_id, id)
);
-- To find what the goods of an order or a transfer were worth when they left.
CREATE INDEX stock_movements_ref_idx ON stock_movements (tenant_id, ref_id, product_id) WHERE ref_id IS NOT NULL;

-- value_change: of the stock; expense_change: the part of goods that were gone already.
CREATE TABLE product_cost_events (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    seq bigint GENERATED ALWAYS AS IDENTITY,
    tenant_id uuid NOT NULL REFERENCES tenants(id),
    company_id uuid NOT NULL,
    product_id uuid NOT NULL,
    kind text NOT NULL CHECK (kind IN ('set', 'first_purchase', 'bill', 'landed')),
    quantity numeric(18, 3) NOT NULL,
    old_average numeric(24, 8),
    new_average numeric(24, 8),
    value_change numeric(18, 3) NOT NULL,
    expense_change numeric(18, 3) NOT NULL DEFAULT 0,
    ref_type text CHECK (char_length(ref_type) BETWEEN 1 AND 40),
    ref_id uuid,
    note text CHECK (char_length(note) BETWEEN 1 AND 500),
    actor_id uuid,
    created_at timestamptz NOT NULL DEFAULT now(),
    FOREIGN KEY (tenant_id, company_id) REFERENCES companies(tenant_id, id),
    FOREIGN KEY (tenant_id, product_id) REFERENCES products(tenant_id, id),
    FOREIGN KEY (tenant_id, actor_id) REFERENCES users(tenant_id, id)
);
CREATE INDEX product_cost_events_product_idx ON product_cost_events (tenant_id, product_id, seq DESC);
CREATE TRIGGER stock_movement_values_append_only BEFORE UPDATE OR DELETE ON stock_movement_values FOR EACH ROW EXECUTE FUNCTION refuse_change();
CREATE TRIGGER stock_movement_values_no_truncate BEFORE TRUNCATE ON stock_movement_values FOR EACH STATEMENT EXECUTE FUNCTION refuse_change();
CREATE TRIGGER product_cost_events_append_only BEFORE UPDATE OR DELETE ON product_cost_events FOR EACH ROW EXECUTE FUNCTION refuse_change();
CREATE TRIGGER product_cost_events_no_truncate BEFORE TRUNCATE ON product_cost_events FOR EACH STATEMENT EXECUTE FUNCTION refuse_change();

DO $$
DECLARE
    v_table text;
BEGIN
    FOREACH v_table IN ARRAY ARRAY['product_costs', 'stock_movement_values', 'product_cost_events'] LOOP
        EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', v_table);
        EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', v_table);
        EXECUTE format('CREATE POLICY tenant_isolation_policy ON %I FOR ALL USING (tenant_id = nullif(current_setting(''app.current_tenant'', true), '''')::uuid) WITH CHECK (tenant_id = nullif(current_setting(''app.current_tenant'', true), '''')::uuid)', v_table);
    END LOOP;
END
$$;

-- The goods that are here already, without a cost.
DO $$
DECLARE
    t record;
BEGIN
    FOR t IN SELECT DISTINCT tenant_id AS id FROM stock_batches LOOP
        PERFORM set_config('app.current_tenant', t.id::text, true);
        INSERT INTO product_costs (tenant_id, company_id, product_id, quantity)
        SELECT t.id, default_company(t.id), b.product_id, sum(b.quantity) FROM stock_batches b JOIN warehouses w ON w.tenant_id = b.tenant_id AND w.id = b.warehouse_id
        WHERE b.tenant_id = t.id AND w.kind = 'company' GROUP BY b.product_id;
    END LOOP;
    PERFORM set_config('app.current_tenant', '', true);
END
$$;

-- The stock of a product without a known cost gets one: what is here now is worth that much. So do the goods that left without a cost and are still ours (on the road, with a driver) and, once the
-- accounting is started, everything that moved since; what was sold before that keeps an unknown cost.
CREATE FUNCTION first_product_cost(p_tenant uuid, p_company uuid, p_product uuid, p_unit numeric, p_kind text, p_ref_type text, p_ref_id uuid, p_note text, p_actor uuid) RETURNS void LANGUAGE plpgsql AS $$
DECLARE
    v_quantity numeric;
    v_event uuid := gen_random_uuid();
    v_since timestamptz := (SELECT start_date::timestamp AT TIME ZONE 'Asia/Baghdad' FROM accounting_settings WHERE tenant_id = p_tenant AND company_id = p_company AND posting_enabled);
    v_late integer;
BEGIN
    UPDATE product_costs SET average = p_unit, value = round(greatest(quantity, 0) * p_unit, 3), updated_at = now() WHERE tenant_id = p_tenant AND company_id = p_company AND product_id = p_product AND average IS NULL RETURNING quantity INTO v_quantity;
    INSERT INTO stock_movement_values (tenant_id, movement_id, company_id, product_id, quantity, value, source_value, cost_event_id)
    SELECT p_tenant, m.id, p_company, p_product, m.quantity, round(m.quantity * p_unit, 3), round(m.quantity * p_unit, 3), v_event
    FROM stock_movements m JOIN warehouses w ON w.tenant_id = m.tenant_id AND w.id = m.warehouse_id
    WHERE m.tenant_id = p_tenant AND m.product_id = p_product AND w.kind = 'company' AND NOT EXISTS (SELECT 1 FROM stock_movement_values v WHERE v.tenant_id = p_tenant AND v.movement_id = m.id)
      AND m.id <> ALL (coalesce(string_to_array(nullif(current_setting('app.moved_stock', true), ''), ',')::uuid[], '{}'))   -- those of this transaction are valued in their turn
      AND (m.created_at >= v_since OR (m.ref_type = 'order' AND EXISTS (SELECT 1 FROM orders o WHERE o.tenant_id = p_tenant AND o.id = m.ref_id AND o.status IN ('handed_over', 'picked_up', 'on_the_way')))
           OR (m.ref_type = 'transfer' AND EXISTS (SELECT 1 FROM stock_transfers t WHERE t.tenant_id = p_tenant AND t.id = m.ref_id AND t.status = 'sent')));
    GET DIAGNOSTICS v_late = ROW_COUNT;
    IF p_kind = 'set' OR v_quantity > 0 OR v_late > 0 THEN
        INSERT INTO product_cost_events (id, tenant_id, company_id, product_id, kind, quantity, new_average, value_change, ref_type, ref_id, note, actor_id)
        VALUES (v_event, p_tenant, p_company, p_product, p_kind, v_quantity, p_unit, round(greatest(v_quantity, 0) * p_unit, 3), p_ref_type, p_ref_id, p_note, p_actor);
    END IF;
END;
$$;

-- The value of one movement, at the average of this moment; goods that come back get what they left with. The last unit takes the whole value that is left.
CREATE FUNCTION value_stock_movement(m stock_movements) RETURNS void LANGUAGE plpgsql AS $$
DECLARE
    v_company uuid;
    v_cost product_costs;
    v_unit numeric;
    v_source uuid;
    v_value numeric;
    v_document numeric;
BEGIN
    IF NOT EXISTS (SELECT 1 FROM warehouses WHERE tenant_id = m.tenant_id AND id = m.warehouse_id AND kind = 'company') THEN RETURN; END IF;
    v_company := default_company(m.tenant_id);
    SELECT * INTO v_cost FROM product_costs WHERE tenant_id = m.tenant_id AND company_id = v_company AND product_id = m.product_id FOR UPDATE;
    IF m.kind = 'receive' THEN
        SELECT unit_cost INTO v_unit FROM goods_receipt_items WHERE tenant_id = m.tenant_id AND receipt_id = m.ref_id AND product_id = m.product_id LIMIT 1;
    ELSIF m.quantity > 0 AND m.kind IN ('transfer_in', 'delivery_back', 'return_in') THEN
        v_source := CASE WHEN m.ref_type = 'return' THEN (SELECT order_id FROM returns WHERE tenant_id = m.tenant_id AND id = m.ref_id) ELSE m.ref_id END;
        SELECT round(sum(v.value) / sum(v.quantity), 8) INTO v_unit FROM stock_movements s JOIN stock_movement_values v ON v.tenant_id = s.tenant_id AND v.movement_id = s.id
        WHERE s.tenant_id = m.tenant_id AND s.ref_id = v_source AND s.product_id = m.product_id AND s.quantity < 0;
    END IF;
    IF m.quantity > 0 AND m.kind = 'supplier_return' THEN   -- goods that went back to the supplier by mistake (step 5.157)
        SELECT round(sum(v.value) / sum(v.quantity), 8) INTO v_unit FROM supplier_returns r JOIN stock_movements s ON s.tenant_id = r.tenant_id AND s.ref_id = r.reverses_id JOIN stock_movement_values v ON v.tenant_id = s.tenant_id AND v.movement_id = s.id
        WHERE r.tenant_id = m.tenant_id AND r.id = m.ref_id AND s.product_id = m.product_id;
    END IF;
    IF v_cost.average IS NULL AND v_unit IS NOT NULL AND m.quantity > 0 THEN
        PERFORM first_product_cost(m.tenant_id, v_company, m.product_id, v_unit, 'first_purchase', m.ref_type, m.ref_id, NULL, m.actor_id);
        SELECT * INTO v_cost FROM product_costs WHERE tenant_id = m.tenant_id AND company_id = v_company AND product_id = m.product_id;
    END IF;
    IF v_cost.average IS NULL THEN
        UPDATE product_costs SET quantity = quantity + m.quantity, updated_at = now() WHERE tenant_id = m.tenant_id AND company_id = v_company AND product_id = m.product_id;
        RETURN;
    END IF;
    v_document := round(m.quantity * coalesce(v_unit, v_cost.average), 3);
    v_value := CASE WHEN m.quantity > 0 THEN v_document WHEN v_cost.quantity + m.quantity <= 0 THEN -v_cost.value ELSE -least(v_cost.value, -v_document) END;
    INSERT INTO stock_movement_values (tenant_id, movement_id, company_id, product_id, quantity, value, source_value)
    VALUES (m.tenant_id, m.id, v_company, m.product_id, m.quantity, v_value, CASE WHEN m.quantity < 0 AND v_unit IS NOT NULL THEN v_document ELSE v_value END);
    UPDATE product_costs SET quantity = quantity + m.quantity, value = value + v_value, updated_at = now(),
           average = CASE WHEN quantity + m.quantity > 0 THEN round((value + v_value) / (quantity + m.quantity), 8) ELSE average END
    WHERE tenant_id = m.tenant_id AND company_id = v_company AND product_id = m.product_id;
END;
$$;

-- The movements of a transaction are remembered and valued together at its end, with their products locked in one order, so two transactions with the same products never wait for each other in a circle.
CREATE FUNCTION remember_moved_stock() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    PERFORM set_config('app.moved_stock', concat_ws(',', nullif(current_setting('app.moved_stock', true), ''), NEW.id), true);
    RETURN NULL;
END;
$$;
CREATE TRIGGER stock_movements_remember AFTER INSERT ON stock_movements FOR EACH ROW EXECUTE FUNCTION remember_moved_stock();

-- The movements that were valued now, in their order; null when there were none.
CREATE FUNCTION value_moved_stock(p_tenant uuid) RETURNS uuid[] LANGUAGE plpgsql AS $$
DECLARE
    v_ids uuid[] := string_to_array(nullif(current_setting('app.moved_stock', true), ''), ',')::uuid[];
    m stock_movements;
BEGIN
    IF v_ids IS NULL THEN RETURN NULL; END IF;
    INSERT INTO product_costs (tenant_id, company_id, product_id) SELECT DISTINCT p_tenant, default_company(p_tenant), s.product_id FROM stock_movements s WHERE s.tenant_id = p_tenant AND s.id = ANY (v_ids) ORDER BY 3 ON CONFLICT DO NOTHING;
    PERFORM 1 FROM product_costs WHERE tenant_id = p_tenant AND product_id IN (SELECT s.product_id FROM stock_movements s WHERE s.tenant_id = p_tenant AND s.id = ANY (v_ids)) ORDER BY product_id FOR UPDATE;
    FOR m IN SELECT s.* FROM stock_movements s WHERE s.tenant_id = p_tenant AND s.id = ANY (v_ids) ORDER BY array_position(v_ids, s.id) LOOP
        PERFORM value_stock_movement(m);
    END LOOP;
    PERFORM set_config('app.moved_stock', '', true);
    RETURN v_ids;
END;
$$;
-- 0114 adds the entries of the accounting.
CREATE FUNCTION finish_stock_moves(p_tenant uuid) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
    PERFORM value_moved_stock(p_tenant);
END;
$$;
CREATE FUNCTION stock_movement_done() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    PERFORM finish_stock_moves(NEW.tenant_id);
    RETURN NULL;
END;
$$;
CREATE CONSTRAINT TRIGGER stock_movements_done AFTER INSERT ON stock_movements DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION stock_movement_done();

-- A difference of what goods cost, found after they came (a bill with another price, freight): the part of the goods that is still here changes the stock value, the rest is an expense.
CREATE FUNCTION add_product_cost(p_tenant uuid, p_company uuid, p_product uuid, p_quantity numeric, p_change numeric, p_kind text, p_ref_type text, p_ref_id uuid, p_note text, p_actor uuid) RETURNS void LANGUAGE plpgsql AS $$
DECLARE
    v_cost product_costs;
    v_part numeric := 0;
    v_new numeric;
BEGIN
    IF p_change = 0 THEN RETURN; END IF;
    SELECT * INTO v_cost FROM product_costs WHERE tenant_id = p_tenant AND company_id = p_company AND product_id = p_product FOR UPDATE;
    IF v_cost.average IS NOT NULL AND v_cost.quantity > 0 THEN v_part := greatest(-v_cost.value, round(p_change * least(v_cost.quantity, p_quantity) / p_quantity, 3)); END IF;
    v_new := CASE WHEN v_cost.quantity > 0 THEN round((v_cost.value + v_part) / v_cost.quantity, 8) ELSE v_cost.average END;
    UPDATE product_costs SET value = value + v_part, average = v_new, updated_at = now() WHERE tenant_id = p_tenant AND company_id = p_company AND product_id = p_product AND average IS NOT NULL;
    INSERT INTO product_cost_events (tenant_id, company_id, product_id, kind, quantity, old_average, new_average, value_change, expense_change, ref_type, ref_id, note, actor_id)
    VALUES (p_tenant, p_company, p_product, p_kind, p_quantity, v_cost.average, CASE WHEN v_cost.average IS NOT NULL THEN v_new END, v_part, p_change - v_part, p_ref_type, p_ref_id, p_note, p_actor);
END;
$$;

-- Costs from a list: p_rows [{"code", "cost"}] in one currency, at the rate of the day. p_dry_run only tells what would happen. A list with an unknown or repeated product changes nothing (LD107).
CREATE FUNCTION set_product_costs(p_tenant uuid, p_company uuid, p_rows jsonb, p_currency text, p_day date, p_note text, p_actor uuid, p_dry_run boolean)
RETURNS TABLE (line integer, code text, product_id uuid, name text, state text, quantity numeric, old_average numeric, new_average numeric, value_change numeric) LANGUAGE plpgsql AS $$
#variable_conflict use_column
DECLARE
    v_rate numeric := base_rate(p_tenant, p_company, p_currency, p_day);
    x record;
BEGIN
    INSERT INTO product_costs (tenant_id, company_id, product_id) SELECT p_tenant, p_company, p.id FROM products p WHERE p.tenant_id = p_tenant AND lower(p.code) IN (SELECT lower(btrim(e ->> 'code')) FROM jsonb_array_elements(p_rows) e) ORDER BY p.id ON CONFLICT DO NOTHING;
    PERFORM 1 FROM product_costs c JOIN products p ON p.tenant_id = c.tenant_id AND p.id = c.product_id
    WHERE c.tenant_id = p_tenant AND c.company_id = p_company AND lower(p.code) IN (SELECT lower(btrim(e ->> 'code')) FROM jsonb_array_elements(p_rows) e) ORDER BY c.product_id FOR UPDATE OF c;
    FOR x IN
        SELECT e.n::int AS n, btrim(e.v ->> 'code') AS typed, p.id, p.name, c.quantity, c.value, c.average, round((e.v ->> 'cost')::numeric * v_rate, 8) AS cost, count(*) OVER (PARTITION BY lower(btrim(e.v ->> 'code'))) AS times
        FROM jsonb_array_elements(p_rows) WITH ORDINALITY e(v, n) LEFT JOIN products p ON p.tenant_id = p_tenant AND lower(p.code) = lower(btrim(e.v ->> 'code'))
        LEFT JOIN product_costs c ON c.tenant_id = p_tenant AND c.company_id = p_company AND c.product_id = p.id ORDER BY e.n
    LOOP
        line := x.n; code := x.typed; product_id := x.id; name := x.name; quantity := x.quantity; old_average := x.average; new_average := x.cost;
        state := CASE WHEN x.id IS NULL THEN 'unknown' WHEN x.times > 1 THEN 'repeated' WHEN x.average IS NULL THEN 'new' WHEN x.average = x.cost THEN 'same' ELSE 'changed' END;
        value_change := CASE WHEN state IN ('new', 'changed') THEN round(greatest(x.quantity, 0) * x.cost, 3) - x.value ELSE 0 END;
        RETURN NEXT;
        IF p_dry_run THEN CONTINUE; END IF;
        IF state IN ('unknown', 'repeated') THEN RAISE EXCEPTION 'a product of the list is unknown or stands twice in it' USING ERRCODE = 'LD107'; END IF;
        IF state = 'new' THEN
            PERFORM first_product_cost(p_tenant, p_company, x.id, x.cost, 'set', NULL, NULL, p_note, p_actor);
        ELSIF state = 'changed' THEN
            UPDATE product_costs c SET average = x.cost, value = c.value + value_change, updated_at = now() WHERE c.tenant_id = p_tenant AND c.company_id = p_company AND c.product_id = x.id;
            INSERT INTO product_cost_events (tenant_id, company_id, product_id, kind, quantity, old_average, new_average, value_change, note, actor_id) VALUES (p_tenant, p_company, x.id, 'set', x.quantity, x.average, x.cost, value_change, p_note, p_actor);
        END IF;
    END LOOP;
END;
$$;
