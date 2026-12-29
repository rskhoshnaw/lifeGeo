-- Plan step 5.157 (docs/ERP-DESIGN.md, sections 2 and 3): goods that go back to the supplier, by batch.
--   supplier_returns      : written once; the goods leave the warehouse in the same step. A wrong one is taken back by a second one with reverses_id.
--   supplier_return_items : goods of a receipt. What was not billed yet only lowers what a bill can ask for; what was billed lowers our debt by unit_price.
-- The new kind 'supplier_return' of stock_movements; every kind of today stays.
ALTER TABLE stock_movements DROP CONSTRAINT stock_movements_kind_check;
ALTER TABLE stock_movements ADD CONSTRAINT stock_movements_kind_check CHECK (kind IN ('count', 'receive', 'issue', 'transfer_out', 'transfer_in', 'return_in', 'damage', 'writeoff', 'adjust', 'bonus_out', 'delivery_back', 'supplier_return'));

CREATE TABLE supplier_returns (
    id uuid PRIMARY KEY,
    seq bigint GENERATED ALWAYS AS IDENTITY,
    tenant_id uuid NOT NULL REFERENCES tenants(id),
    company_id uuid NOT NULL,
    number text NOT NULL,
    receipt_id uuid NOT NULL,
    supplier_id uuid NOT NULL,
    warehouse_id uuid NOT NULL,
    return_date date NOT NULL,
    reason text NOT NULL CHECK (reason IN ('damaged', 'expired', 'wrong_goods', 'too_many', 'other')),
    note text CHECK (char_length(note) BETWEEN 1 AND 500),
    currency text NOT NULL CHECK (currency IN ('IQD', 'USD')),
    rate numeric(24, 8) NOT NULL CHECK (rate > 0),
    total numeric(18, 3) NOT NULL,
    reverses_id uuid,
    created_by uuid NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (tenant_id, company_id, id),
    CONSTRAINT supplier_returns_number_key UNIQUE (tenant_id, company_id, number),
    CONSTRAINT supplier_returns_reverses_key UNIQUE (tenant_id, reverses_id),
    FOREIGN KEY (tenant_id, company_id, receipt_id) REFERENCES goods_receipts(tenant_id, company_id, id),
    FOREIGN KEY (tenant_id, company_id, supplier_id) REFERENCES suppliers(tenant_id, company_id, id),
    FOREIGN KEY (tenant_id, company_id, reverses_id) REFERENCES supplier_returns(tenant_id, company_id, id),
    FOREIGN KEY (tenant_id, warehouse_id) REFERENCES warehouses(tenant_id, id),
    FOREIGN KEY (tenant_id, created_by) REFERENCES users(tenant_id, id)
);
CREATE INDEX supplier_returns_list_idx ON supplier_returns (tenant_id, company_id, seq DESC);
CREATE INDEX supplier_returns_receipt_idx ON supplier_returns (tenant_id, receipt_id);

-- quantity + damaged_quantity = unbilled_quantity + billed_quantity; amount = billed_quantity x unit_price.
CREATE TABLE supplier_return_items (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id uuid NOT NULL REFERENCES tenants(id),
    company_id uuid NOT NULL,
    return_id uuid NOT NULL,
    line_no integer NOT NULL CHECK (line_no > 0),
    receipt_item_id uuid NOT NULL,
    product_id uuid NOT NULL,
    quantity numeric(18, 3) NOT NULL,
    damaged_quantity numeric(18, 3) NOT NULL,
    unbilled_quantity numeric(18, 3) NOT NULL,
    billed_quantity numeric(18, 3) NOT NULL,
    unit_price numeric(24, 8) NOT NULL CHECK (unit_price >= 0),
    amount numeric(18, 3) NOT NULL,
    UNIQUE (tenant_id, return_id, line_no),
    CONSTRAINT supplier_return_items_once UNIQUE (tenant_id, return_id, receipt_item_id),
    CONSTRAINT supplier_return_items_sum CHECK (quantity + damaged_quantity = unbilled_quantity + billed_quantity AND quantity + damaged_quantity <> 0),
    FOREIGN KEY (tenant_id, company_id, return_id) REFERENCES supplier_returns(tenant_id, company_id, id),
    FOREIGN KEY (tenant_id, company_id, receipt_item_id) REFERENCES goods_receipt_items(tenant_id, company_id, id),
    FOREIGN KEY (tenant_id, product_id) REFERENCES products(tenant_id, id)
);
CREATE INDEX supplier_return_items_receipt_idx ON supplier_return_items (tenant_id, receipt_item_id);
CREATE TRIGGER supplier_returns_append_only BEFORE UPDATE OR DELETE ON supplier_returns FOR EACH ROW EXECUTE FUNCTION refuse_change();
CREATE TRIGGER supplier_returns_no_truncate BEFORE TRUNCATE ON supplier_returns FOR EACH STATEMENT EXECUTE FUNCTION refuse_change();
CREATE TRIGGER supplier_return_items_append_only BEFORE UPDATE OR DELETE ON supplier_return_items FOR EACH ROW EXECUTE FUNCTION refuse_change();
CREATE TRIGGER supplier_return_items_no_truncate BEFORE TRUNCATE ON supplier_return_items FOR EACH STATEMENT EXECUTE FUNCTION refuse_change();

DO $$
DECLARE
    v_table text;
BEGIN
    FOREACH v_table IN ARRAY ARRAY['supplier_returns', 'supplier_return_items'] LOOP
        EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', v_table);
        EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', v_table);
        EXECUTE format('CREATE POLICY tenant_isolation_policy ON %I FOR ALL USING (tenant_id = nullif(current_setting(''app.current_tenant'', true), '''')::uuid) WITH CHECK (tenant_id = nullif(current_setting(''app.current_tenant'', true), '''')::uuid)', v_table);
    END LOOP;
END
$$;

CREATE OR REPLACE FUNCTION billable_quantity(p_tenant uuid, p_receipt_item uuid) RETURNS numeric LANGUAGE sql STABLE AS $$
    SELECT quantity + damaged_quantity - billed_quantity(tenant_id, id) - coalesce((SELECT sum(r.unbilled_quantity) FROM supplier_return_items r WHERE r.tenant_id = p_tenant AND r.receipt_item_id = p_receipt_item), 0)
    FROM goods_receipt_items WHERE tenant_id = p_tenant AND id = p_receipt_item;
$$;

-- A receipt of which goods went back is not taken back whole.
CREATE FUNCTION goods_receipt_returned_check() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF EXISTS (SELECT 1 FROM supplier_returns r WHERE r.tenant_id = NEW.tenant_id AND r.receipt_id = NEW.reverses_id AND r.reverses_id IS NULL AND NOT EXISTS (SELECT 1 FROM supplier_returns b WHERE b.tenant_id = r.tenant_id AND b.reverses_id = r.id)) THEN
        RAISE EXCEPTION 'goods of the receipt went back' USING ERRCODE = 'LD109';
    END IF;
    RETURN NEW;
END;
$$;
CREATE TRIGGER goods_receipts_returned_check BEFORE INSERT ON goods_receipts FOR EACH ROW WHEN (NEW.reverses_id IS NOT NULL) EXECUTE FUNCTION goods_receipt_returned_check();

-- Goods that a bill asks for went back for money: the bill stays until that return is taken back.
CREATE FUNCTION supplier_bill_returned_check() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF EXISTS (SELECT 1 FROM supplier_bill_items b WHERE b.tenant_id = NEW.tenant_id AND b.bill_id = NEW.reverses_id
               AND billed_quantity(b.tenant_id, b.receipt_item_id) - b.quantity < (SELECT coalesce(sum(r.billed_quantity), 0) FROM supplier_return_items r WHERE r.tenant_id = b.tenant_id AND r.receipt_item_id = b.receipt_item_id)) THEN
        RAISE EXCEPTION 'goods of the bill went back' USING ERRCODE = 'LD109';
    END IF;
    RETURN NEW;
END;
$$;
CREATE TRIGGER supplier_bills_returned_check BEFORE INSERT ON supplier_bills FOR EACH ROW WHEN (NEW.reverses_id IS NOT NULL) EXECUTE FUNCTION supplier_bill_returned_check();

CREATE FUNCTION move_returned_goods(p_tenant uuid, p_return uuid, p_out boolean, p_actor uuid, p_note text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE
    x record;
BEGIN
    FOR x IN SELECT i.product_id, abs(i.quantity) AS good, abs(i.damaged_quantity) AS damaged, g.batch_number, g.expiry_date, r.warehouse_id FROM supplier_return_items i JOIN supplier_returns r ON r.tenant_id = i.tenant_id AND r.id = i.return_id
             JOIN goods_receipt_items g ON g.tenant_id = i.tenant_id AND g.id = i.receipt_item_id WHERE i.tenant_id = p_tenant AND i.return_id = p_return ORDER BY i.product_id, i.line_no LOOP
        IF x.good > 0 AND p_out THEN PERFORM stock_move_batch_out(p_tenant, x.warehouse_id, x.product_id, x.good, 'supplier_return', p_actor, 'supplier_return', p_return, x.batch_number, x.expiry_date, p_note); END IF;
        IF x.good > 0 AND NOT p_out THEN PERFORM stock_move(p_tenant, x.warehouse_id, x.product_id, x.good, 'supplier_return', p_actor, 'supplier_return', p_return, x.batch_number, x.expiry_date, true, p_note); END IF;
        IF x.damaged > 0 THEN
            UPDATE warehouse_damaged_stock SET quantity = quantity + CASE WHEN p_out THEN -x.damaged ELSE x.damaged END, updated_at = now(), updated_by = p_actor
            WHERE tenant_id = p_tenant AND warehouse_id = x.warehouse_id AND product_id = x.product_id AND (NOT p_out OR quantity >= x.damaged);
            IF NOT FOUND THEN RAISE EXCEPTION 'the damaged goods are not here any more' USING ERRCODE = 'LD114'; END IF;
        END IF;
    END LOOP;
END;
$$;

-- p_items: [{"receiptItemId", "quantity", "damaged", "unitPrice"}] of one receipt; unitPrice = what the supplier gives back for one billed piece, in the currency of the order. NULL: no such receipt.
CREATE FUNCTION post_supplier_return(p_tenant uuid, p_id uuid, p_receipt uuid, p_date date, p_reason text, p_note text, p_items jsonb, p_actor uuid) RETURNS uuid LANGUAGE plpgsql AS $$
DECLARE
    v_receipt goods_receipts;
    v_currency text;
    v_number text;
    v_total numeric;
    v_lines jsonb;
BEGIN
    PERFORM lock_document(p_id);
    IF EXISTS (SELECT 1 FROM supplier_returns WHERE tenant_id = p_tenant AND id = p_id) THEN RETURN p_id; END IF;
    PERFORM lock_document(p_receipt);   -- not at the same moment as a bill, another return or the reversal of this receipt
    SELECT * INTO v_receipt FROM goods_receipts WHERE tenant_id = p_tenant AND id = p_receipt;
    IF NOT FOUND THEN RETURN NULL; END IF;
    IF p_date < v_receipt.receipt_date OR v_receipt.reverses_id IS NOT NULL OR EXISTS (SELECT 1 FROM goods_receipts WHERE tenant_id = p_tenant AND reverses_id = p_receipt) THEN RAISE EXCEPTION 'the receipt cannot be used' USING ERRCODE = 'LD107'; END IF;
    SELECT currency INTO v_currency FROM purchase_orders WHERE tenant_id = p_tenant AND id = v_receipt.order_id;
    -- What is not billed yet goes first.
    SELECT jsonb_agg(jsonb_build_object('n', e.n, 'item', i.id, 'product', i.product_id, 'good', (e.v ->> 'quantity')::numeric, 'damaged', (e.v ->> 'damaged')::numeric,
                     'unbilled', least((e.v ->> 'quantity')::numeric + (e.v ->> 'damaged')::numeric, billable_quantity(p_tenant, i.id)), 'price', (e.v ->> 'unitPrice')::numeric)) INTO v_lines
    FROM jsonb_array_elements(p_items) WITH ORDINALITY e(v, n) LEFT JOIN goods_receipt_items i ON i.tenant_id = p_tenant AND i.receipt_id = p_receipt AND i.id = (e.v ->> 'receiptItemId')::uuid;
    IF EXISTS (SELECT 1 FROM jsonb_to_recordset(v_lines) AS l(n int, item uuid, product uuid, good numeric, damaged numeric, unbilled numeric, price numeric) WHERE item IS NULL OR good < 0 OR damaged < 0) THEN RAISE EXCEPTION 'not a line of the receipt' USING ERRCODE = 'LD107'; END IF;
    IF EXISTS (SELECT 1 FROM jsonb_to_recordset(v_lines) AS l(n int, item uuid, product uuid, good numeric, damaged numeric, unbilled numeric, price numeric) JOIN goods_receipt_items i ON i.tenant_id = p_tenant AND i.id = l.item
               WHERE l.good > i.quantity - coalesce((SELECT sum(r.quantity) FROM supplier_return_items r WHERE r.tenant_id = p_tenant AND r.receipt_item_id = i.id), 0)
                  OR l.damaged > i.damaged_quantity - coalesce((SELECT sum(r.damaged_quantity) FROM supplier_return_items r WHERE r.tenant_id = p_tenant AND r.receipt_item_id = i.id), 0)) THEN
        RAISE EXCEPTION 'more than came' USING ERRCODE = 'LD112';
    END IF;
    SELECT sum(round((good + damaged - unbilled) * price, 3)) INTO v_total FROM jsonb_to_recordset(v_lines) AS l(n int, item uuid, product uuid, good numeric, damaged numeric, unbilled numeric, price numeric);
    v_number := next_document_number(p_tenant, v_receipt.company_id, 'PR', extract(year FROM p_date)::int);
    INSERT INTO supplier_returns (id, tenant_id, company_id, number, receipt_id, supplier_id, warehouse_id, return_date, reason, note, currency, rate, total, created_by)
    VALUES (p_id, p_tenant, v_receipt.company_id, v_number, p_receipt, v_receipt.supplier_id, v_receipt.warehouse_id, p_date, p_reason, p_note, v_currency, base_rate(p_tenant, v_receipt.company_id, v_currency, p_date), v_total, p_actor);
    INSERT INTO supplier_return_items (tenant_id, company_id, return_id, line_no, receipt_item_id, product_id, quantity, damaged_quantity, unbilled_quantity, billed_quantity, unit_price, amount)
    SELECT p_tenant, v_receipt.company_id, p_id, n, item, product, good, damaged, unbilled, good + damaged - unbilled, price, round((good + damaged - unbilled) * price, 3) FROM jsonb_to_recordset(v_lines) AS l(n int, item uuid, product uuid, good numeric, damaged numeric, unbilled numeric, price numeric);
    PERFORM move_returned_goods(p_tenant, p_id, true, p_actor, p_note);
    IF v_total > 0 THEN
        INSERT INTO supplier_ledger (tenant_id, company_id, supplier_id, currency, entry_kind, amount, entry_date, ref_type, ref_id, note, created_by)
        VALUES (p_tenant, v_receipt.company_id, v_receipt.supplier_id, v_currency, 'return', -v_total, p_date, 'supplier_return', p_id, v_number, p_actor);
    END IF;
    RETURN p_id;
END;
$$;

CREATE FUNCTION reverse_supplier_return(p_tenant uuid, p_id uuid, p_return uuid, p_date date, p_reason text, p_actor uuid) RETURNS uuid LANGUAGE plpgsql AS $$
DECLARE
    v_old supplier_returns;
    v_number text;
BEGIN
    PERFORM lock_document(p_return);
    IF EXISTS (SELECT 1 FROM supplier_returns WHERE tenant_id = p_tenant AND id = p_id AND reverses_id = p_return) THEN RETURN p_id; END IF;
    SELECT * INTO v_old FROM supplier_returns WHERE tenant_id = p_tenant AND id = p_return;
    IF NOT FOUND THEN RETURN NULL; END IF;
    PERFORM lock_document(v_old.receipt_id);
    IF EXISTS (SELECT 1 FROM supplier_returns WHERE tenant_id = p_tenant AND reverses_id = p_return) THEN RAISE EXCEPTION 'taken back before' USING ERRCODE = 'LD108'; END IF;
    IF v_old.reverses_id IS NOT NULL OR p_date < v_old.return_date THEN RAISE EXCEPTION 'cannot be taken back' USING ERRCODE = 'LD107'; END IF;
    v_number := next_document_number(p_tenant, v_old.company_id, 'PR', extract(year FROM p_date)::int);
    INSERT INTO supplier_returns (id, tenant_id, company_id, number, receipt_id, supplier_id, warehouse_id, return_date, reason, note, currency, rate, total, reverses_id, created_by)
    VALUES (p_id, p_tenant, v_old.company_id, v_number, v_old.receipt_id, v_old.supplier_id, v_old.warehouse_id, p_date, v_old.reason, p_reason, v_old.currency, v_old.rate, -v_old.total, p_return, p_actor);
    INSERT INTO supplier_return_items (tenant_id, company_id, return_id, line_no, receipt_item_id, product_id, quantity, damaged_quantity, unbilled_quantity, billed_quantity, unit_price, amount)
    SELECT p_tenant, company_id, p_id, line_no, receipt_item_id, product_id, -quantity, -damaged_quantity, -unbilled_quantity, -billed_quantity, unit_price, -amount FROM supplier_return_items WHERE tenant_id = p_tenant AND return_id = p_return;
    PERFORM move_returned_goods(p_tenant, p_id, false, p_actor, p_reason);
    IF v_old.total > 0 THEN
        INSERT INTO supplier_ledger (tenant_id, company_id, supplier_id, currency, entry_kind, amount, entry_date, ref_type, ref_id, note, created_by)
        VALUES (p_tenant, v_old.company_id, v_old.supplier_id, v_old.currency, 'return', v_old.total, p_date, 'supplier_return', p_id, v_number || ' · ' || v_old.number, p_actor);
    END IF;
    RETURN p_id;
END;
$$;
