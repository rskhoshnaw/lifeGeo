-- Plan step 5.155 (docs/ERP-DESIGN.md, sections 1, 3 and 8): the bill of a supplier, compared with the purchase order and with the goods that came, and the costs beside the goods (freight, customs).
--   supplier_bills      : a bill is written once and is then what we owe; a wrong one is taken back by a second one with reverses_id.
--   supplier_bill_items : goods of a receipt of the same supplier, never more than came. amount in the currency of the bill; received_value and billed_value in the base currency.
--   landed_costs        : a cost that belongs to the goods of one receipt, also of another supplier; it is spread over its goods by their amount.
-- LD115: this bill number of this supplier is here already.
CREATE TABLE supplier_bills (
    id uuid PRIMARY KEY,
    seq bigint GENERATED ALWAYS AS IDENTITY,
    tenant_id uuid NOT NULL REFERENCES tenants(id),
    company_id uuid NOT NULL,
    number text NOT NULL,
    supplier_id uuid NOT NULL,
    supplier_number text NOT NULL CHECK (char_length(btrim(supplier_number)) BETWEEN 1 AND 80),
    bill_date date NOT NULL,
    due_date date NOT NULL,
    currency text NOT NULL CHECK (currency IN ('IQD', 'USD')),
    rate numeric(24, 8) NOT NULL CHECK (rate > 0),
    total numeric(18, 3) NOT NULL,
    note text CHECK (char_length(note) BETWEEN 1 AND 500),
    reverses_id uuid,
    created_by uuid NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (tenant_id, company_id, id),
    CONSTRAINT supplier_bills_number_key UNIQUE (tenant_id, company_id, number),
    CONSTRAINT supplier_bills_reverses_key UNIQUE (tenant_id, reverses_id),
    CONSTRAINT supplier_bills_dates CHECK (due_date >= bill_date),
    FOREIGN KEY (tenant_id, company_id, supplier_id) REFERENCES suppliers(tenant_id, company_id, id),
    FOREIGN KEY (tenant_id, company_id, reverses_id) REFERENCES supplier_bills(tenant_id, company_id, id),
    FOREIGN KEY (tenant_id, created_by) REFERENCES users(tenant_id, id)
);
CREATE INDEX supplier_bills_list_idx ON supplier_bills (tenant_id, company_id, seq DESC);
CREATE INDEX supplier_bills_supplier_idx ON supplier_bills (tenant_id, supplier_id);

-- In a bill that takes another one back the quantities and amounts are below zero.
CREATE TABLE supplier_bill_items (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id uuid NOT NULL REFERENCES tenants(id),
    company_id uuid NOT NULL,
    bill_id uuid NOT NULL,
    line_no integer NOT NULL CHECK (line_no > 0),
    receipt_item_id uuid NOT NULL,
    product_id uuid NOT NULL,
    quantity numeric(18, 3) NOT NULL CHECK (quantity <> 0),
    unit_price numeric(24, 8) NOT NULL CHECK (unit_price >= 0),
    amount numeric(18, 3) NOT NULL,
    received_value numeric(18, 3) NOT NULL,
    billed_value numeric(18, 3) NOT NULL,
    UNIQUE (tenant_id, bill_id, line_no),
    CONSTRAINT supplier_bill_items_once UNIQUE (tenant_id, bill_id, receipt_item_id),
    FOREIGN KEY (tenant_id, company_id, bill_id) REFERENCES supplier_bills(tenant_id, company_id, id),
    FOREIGN KEY (tenant_id, company_id, receipt_item_id) REFERENCES goods_receipt_items(tenant_id, company_id, id),
    FOREIGN KEY (tenant_id, product_id) REFERENCES products(tenant_id, id)
);
CREATE INDEX supplier_bill_items_receipt_idx ON supplier_bill_items (tenant_id, receipt_item_id);

CREATE TABLE landed_costs (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id uuid NOT NULL REFERENCES tenants(id),
    company_id uuid NOT NULL,
    bill_id uuid NOT NULL,
    line_no integer NOT NULL CHECK (line_no > 0),
    kind text NOT NULL CHECK (kind IN ('freight', 'customs', 'insurance', 'handling', 'other')),
    receipt_id uuid NOT NULL,
    amount numeric(18, 3) NOT NULL CHECK (amount <> 0),
    base_value numeric(18, 3) NOT NULL,
    note text CHECK (char_length(note) BETWEEN 1 AND 200),
    UNIQUE (tenant_id, bill_id, line_no),
    FOREIGN KEY (tenant_id, company_id, bill_id) REFERENCES supplier_bills(tenant_id, company_id, id),
    FOREIGN KEY (tenant_id, company_id, receipt_id) REFERENCES goods_receipts(tenant_id, company_id, id)
);
CREATE INDEX landed_costs_receipt_idx ON landed_costs (tenant_id, receipt_id);
CREATE TRIGGER supplier_bills_append_only BEFORE UPDATE OR DELETE ON supplier_bills FOR EACH ROW EXECUTE FUNCTION refuse_change();
CREATE TRIGGER supplier_bills_no_truncate BEFORE TRUNCATE ON supplier_bills FOR EACH STATEMENT EXECUTE FUNCTION refuse_change();
CREATE TRIGGER supplier_bill_items_append_only BEFORE UPDATE OR DELETE ON supplier_bill_items FOR EACH ROW EXECUTE FUNCTION refuse_change();
CREATE TRIGGER supplier_bill_items_no_truncate BEFORE TRUNCATE ON supplier_bill_items FOR EACH STATEMENT EXECUTE FUNCTION refuse_change();
CREATE TRIGGER landed_costs_append_only BEFORE UPDATE OR DELETE ON landed_costs FOR EACH ROW EXECUTE FUNCTION refuse_change();
CREATE TRIGGER landed_costs_no_truncate BEFORE TRUNCATE ON landed_costs FOR EACH STATEMENT EXECUTE FUNCTION refuse_change();

DO $$
DECLARE
    v_table text;
BEGIN
    FOREACH v_table IN ARRAY ARRAY['supplier_bills', 'supplier_bill_items', 'landed_costs'] LOOP
        EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', v_table);
        EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', v_table);
        EXECUTE format('CREATE POLICY tenant_isolation_policy ON %I FOR ALL USING (tenant_id = nullif(current_setting(''app.current_tenant'', true), '''')::uuid) WITH CHECK (tenant_id = nullif(current_setting(''app.current_tenant'', true), '''')::uuid)', v_table);
    END LOOP;
END
$$;

CREATE FUNCTION billed_quantity(p_tenant uuid, p_receipt_item uuid) RETURNS numeric LANGUAGE sql STABLE AS $$
    SELECT coalesce(sum(quantity), 0) FROM supplier_bill_items WHERE tenant_id = p_tenant AND receipt_item_id = p_receipt_item;
$$;
-- What of a receipt line a bill can still ask for. 0112 takes off what went back before it was billed.
CREATE FUNCTION billable_quantity(p_tenant uuid, p_receipt_item uuid) RETURNS numeric LANGUAGE sql STABLE AS $$
    SELECT quantity + damaged_quantity - billed_quantity(tenant_id, id) FROM goods_receipt_items WHERE tenant_id = p_tenant AND id = p_receipt_item;
$$;

-- A receipt that a bill stands on is not taken back: first the bill.
CREATE FUNCTION goods_receipt_billed_check() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF EXISTS (SELECT 1 FROM goods_receipt_items i WHERE i.tenant_id = NEW.tenant_id AND i.receipt_id = NEW.reverses_id AND billed_quantity(i.tenant_id, i.id) <> 0)
       OR EXISTS (SELECT 1 FROM landed_costs WHERE tenant_id = NEW.tenant_id AND receipt_id = NEW.reverses_id HAVING sum(amount) <> 0) THEN
        RAISE EXCEPTION 'the receipt has a bill' USING ERRCODE = 'LD109';
    END IF;
    RETURN NEW;
END;
$$;
CREATE TRIGGER goods_receipts_billed_check BEFORE INSERT ON goods_receipts FOR EACH ROW WHEN (NEW.reverses_id IS NOT NULL) EXECUTE FUNCTION goods_receipt_billed_check();

-- The difference between what the goods were taken in at and what the bill asks, and the landed costs, go to the goods. Products always in one order (see 0109).
CREATE FUNCTION spread_bill_costs(p_tenant uuid, p_bill uuid, p_actor uuid) RETURNS void LANGUAGE plpgsql AS $$
DECLARE
    x record;
BEGIN
    FOR x IN
        WITH goods AS (   -- the goods of every receipt that a landed cost belongs to, with their share of its amount
            SELECT l.id AS cost, l.base_value, i.product_id, sum(i.quantity + i.damaged_quantity) AS quantity, sum((i.quantity + i.damaged_quantity) * i.unit_cost) AS amount
            FROM landed_costs l JOIN goods_receipt_items i ON i.tenant_id = l.tenant_id AND i.receipt_id = l.receipt_id WHERE l.tenant_id = p_tenant AND l.bill_id = p_bill GROUP BY l.id, l.base_value, i.product_id
        ), cut AS (   -- running totals are rounded, so the parts add up to the cost exactly
            SELECT cost, product_id, quantity, base_value, sum(CASE WHEN whole > 0 THEN amount ELSE quantity END) OVER w AS upto, sum(CASE WHEN whole > 0 THEN amount ELSE quantity END) OVER (PARTITION BY cost) AS total
            FROM (SELECT g.*, sum(amount) OVER (PARTITION BY cost) AS whole FROM goods g) g WINDOW w AS (PARTITION BY cost ORDER BY product_id)
        )
        SELECT 'landed' AS kind, product_id, quantity, round(base_value * upto / total, 3) - coalesce(lag(round(base_value * upto / total, 3)) OVER (PARTITION BY cost ORDER BY product_id), 0) AS change FROM cut
        UNION ALL
        SELECT 'bill', product_id, abs(sum(quantity)), sum(billed_value - received_value) FROM supplier_bill_items WHERE tenant_id = p_tenant AND bill_id = p_bill GROUP BY product_id
        ORDER BY 2, 1
    LOOP
        PERFORM add_product_cost(p_tenant, default_company(p_tenant), x.product_id, x.quantity, x.change, x.kind, 'supplier_bill', p_bill, NULL, p_actor);
    END LOOP;
END;
$$;

-- p_items: [{"receiptItemId", "quantity", "unitPrice"}], p_costs: [{"kind", "receiptId", "amount", "note"}]; one of the two at least. The same id again changes nothing. NULL: no such supplier.
CREATE FUNCTION post_supplier_bill(p_tenant uuid, p_company uuid, p_id uuid, p_supplier uuid, p_supplier_number text, p_date date, p_due date, p_currency text, p_note text, p_items jsonb, p_costs jsonb, p_actor uuid)
RETURNS uuid LANGUAGE plpgsql AS $$
DECLARE
    v_supplier suppliers;
    v_rate numeric;
    v_total numeric;
    v_number text;
    x record;
BEGIN
    PERFORM lock_document(p_id);
    IF EXISTS (SELECT 1 FROM supplier_bills WHERE tenant_id = p_tenant AND id = p_id) THEN RETURN p_id; END IF;
    SELECT * INTO v_supplier FROM suppliers WHERE tenant_id = p_tenant AND company_id = p_company AND id = p_supplier FOR UPDATE;   -- the bills of one supplier wait for each other
    IF NOT FOUND THEN RETURN NULL; END IF;
    IF EXISTS (SELECT 1 FROM supplier_bills b WHERE b.tenant_id = p_tenant AND b.supplier_id = p_supplier AND lower(btrim(b.supplier_number)) = lower(btrim(p_supplier_number)) AND b.reverses_id IS NULL
               AND NOT EXISTS (SELECT 1 FROM supplier_bills r WHERE r.tenant_id = p_tenant AND r.reverses_id = b.id)) THEN
        RAISE EXCEPTION 'this bill is here already' USING ERRCODE = 'LD115';
    END IF;
    v_rate := base_rate(p_tenant, p_company, p_currency, p_date);
    -- A receipt is not billed and taken back at the same moment.
    PERFORM lock_document(r) FROM (SELECT DISTINCT i.receipt_id AS r FROM jsonb_array_elements(p_items) e JOIN goods_receipt_items i ON i.tenant_id = p_tenant AND i.id = (e ->> 'receiptItemId')::uuid
                                   UNION SELECT (e ->> 'receiptId')::uuid FROM jsonb_array_elements(p_costs) e ORDER BY 1) y;
    SELECT coalesce((SELECT sum(round((e ->> 'quantity')::numeric * (e ->> 'unitPrice')::numeric, 3)) FROM jsonb_array_elements(p_items) e), 0) + coalesce((SELECT sum((e ->> 'amount')::numeric) FROM jsonb_array_elements(p_costs) e), 0) INTO v_total;
    IF v_total <= 0 THEN RAISE EXCEPTION 'a bill asks for money' USING ERRCODE = 'LD107'; END IF;
    v_number := next_document_number(p_tenant, p_company, 'SB', extract(year FROM p_date)::int);
    INSERT INTO supplier_bills (id, tenant_id, company_id, number, supplier_id, supplier_number, bill_date, due_date, currency, rate, total, note, created_by)
    VALUES (p_id, p_tenant, p_company, v_number, p_supplier, btrim(p_supplier_number), p_date, coalesce(p_due, p_date + coalesce(v_supplier.payment_days, 0)), p_currency, v_rate, v_total, p_note, p_actor);
    FOR x IN
        SELECT e.n, i.id, i.product_id, i.unit_cost, (e.v ->> 'quantity')::numeric AS quantity, (e.v ->> 'unitPrice')::numeric AS price, r.supplier_id, r.reverses_id IS NOT NULL OR EXISTS (SELECT 1 FROM goods_receipts b WHERE b.tenant_id = p_tenant AND b.reverses_id = r.id) AS gone
        FROM jsonb_array_elements(p_items) WITH ORDINALITY e(v, n) LEFT JOIN goods_receipt_items i ON i.tenant_id = p_tenant AND i.id = (e.v ->> 'receiptItemId')::uuid LEFT JOIN goods_receipts r ON r.tenant_id = p_tenant AND r.id = i.receipt_id ORDER BY e.n
    LOOP
        IF x.id IS NULL OR x.supplier_id <> p_supplier OR x.gone THEN RAISE EXCEPTION 'not goods of this supplier' USING ERRCODE = 'LD107'; END IF;
        IF x.quantity > billable_quantity(p_tenant, x.id) THEN RAISE EXCEPTION 'more than came' USING ERRCODE = 'LD112'; END IF;
        INSERT INTO supplier_bill_items (tenant_id, company_id, bill_id, line_no, receipt_item_id, product_id, quantity, unit_price, amount, received_value, billed_value)
        VALUES (p_tenant, p_company, p_id, x.n, x.id, x.product_id, x.quantity, x.price, round(x.quantity * x.price, 3), round(x.quantity * x.unit_cost, 3), round(round(x.quantity * x.price, 3) * v_rate, 3));
    END LOOP;
    IF EXISTS (SELECT 1 FROM jsonb_array_elements(p_costs) e WHERE NOT EXISTS (SELECT 1 FROM goods_receipts r WHERE r.tenant_id = p_tenant AND r.id = (e ->> 'receiptId')::uuid AND r.reverses_id IS NULL
               AND NOT EXISTS (SELECT 1 FROM goods_receipts b WHERE b.tenant_id = p_tenant AND b.reverses_id = r.id))) THEN
        RAISE EXCEPTION 'no such receipt' USING ERRCODE = 'LD107';
    END IF;
    INSERT INTO landed_costs (tenant_id, company_id, bill_id, line_no, kind, receipt_id, amount, base_value, note)
    SELECT p_tenant, p_company, p_id, e.n, e.v ->> 'kind', (e.v ->> 'receiptId')::uuid, (e.v ->> 'amount')::numeric, round((e.v ->> 'amount')::numeric * v_rate, 3), nullif(btrim(e.v ->> 'note'), '') FROM jsonb_array_elements(p_costs) WITH ORDINALITY e(v, n);
    INSERT INTO supplier_ledger (tenant_id, company_id, supplier_id, currency, entry_kind, amount, entry_date, ref_type, ref_id, note, created_by)
    VALUES (p_tenant, p_company, p_supplier, p_currency, 'bill', v_total, p_date, 'supplier_bill', p_id, v_number || ' · ' || btrim(p_supplier_number), p_actor);
    PERFORM spread_bill_costs(p_tenant, p_id, p_actor);
    RETURN p_id;
END;
$$;

CREATE FUNCTION reverse_supplier_bill(p_tenant uuid, p_id uuid, p_bill uuid, p_date date, p_reason text, p_actor uuid) RETURNS uuid LANGUAGE plpgsql AS $$
DECLARE
    v_old supplier_bills;
    v_number text;
BEGIN
    PERFORM lock_document(p_bill);
    IF EXISTS (SELECT 1 FROM supplier_bills WHERE tenant_id = p_tenant AND id = p_id AND reverses_id = p_bill) THEN RETURN p_id; END IF;
    SELECT * INTO v_old FROM supplier_bills WHERE tenant_id = p_tenant AND id = p_bill;
    IF NOT FOUND THEN RETURN NULL; END IF;
    IF EXISTS (SELECT 1 FROM supplier_bills WHERE tenant_id = p_tenant AND reverses_id = p_bill) THEN RAISE EXCEPTION 'taken back before' USING ERRCODE = 'LD108'; END IF;
    IF v_old.reverses_id IS NOT NULL OR p_date < v_old.bill_date THEN RAISE EXCEPTION 'cannot be taken back' USING ERRCODE = 'LD107'; END IF;
    v_number := next_document_number(p_tenant, v_old.company_id, 'SB', extract(year FROM p_date)::int);
    INSERT INTO supplier_bills (id, tenant_id, company_id, number, supplier_id, supplier_number, bill_date, due_date, currency, rate, total, note, reverses_id, created_by)
    VALUES (p_id, p_tenant, v_old.company_id, v_number, v_old.supplier_id, v_old.supplier_number, p_date, p_date, v_old.currency, v_old.rate, -v_old.total, p_reason, p_bill, p_actor);
    INSERT INTO supplier_bill_items (tenant_id, company_id, bill_id, line_no, receipt_item_id, product_id, quantity, unit_price, amount, received_value, billed_value)
    SELECT p_tenant, company_id, p_id, line_no, receipt_item_id, product_id, -quantity, unit_price, -amount, -received_value, -billed_value FROM supplier_bill_items WHERE tenant_id = p_tenant AND bill_id = p_bill;
    INSERT INTO landed_costs (tenant_id, company_id, bill_id, line_no, kind, receipt_id, amount, base_value, note)
    SELECT p_tenant, company_id, p_id, line_no, kind, receipt_id, -amount, -base_value, note FROM landed_costs WHERE tenant_id = p_tenant AND bill_id = p_bill;
    INSERT INTO supplier_ledger (tenant_id, company_id, supplier_id, currency, entry_kind, amount, entry_date, ref_type, ref_id, note, created_by)
    VALUES (p_tenant, v_old.company_id, v_old.supplier_id, v_old.currency, 'bill', -v_old.total, p_date, 'supplier_bill', p_id, v_number || ' · ' || v_old.number, p_actor);
    PERFORM spread_bill_costs(p_tenant, p_id, p_actor);
    RETURN p_id;
END;
$$;
