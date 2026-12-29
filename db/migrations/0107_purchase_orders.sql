-- Plan step 5.152 (docs/ERP-DESIGN.md, sections 1 and 3): purchase orders with one level of approval. Only new tables.
--   purchase_orders       : draft -> submitted -> approved or rejected; a rejected one is changed and submitted again; closed = no more goods are awaited; cancelled = before any goods came.
--   purchase_order_items  : what is ordered. They change only while the order is a draft or rejected; afterwards only an approver raises or lowers a quantity, with a reason.
--   purchase_order_events : who did what and when. Rows are only added.
-- LD110: the document is in another state; LD111: another person changed it first.
CREATE TABLE purchase_orders (
    id uuid PRIMARY KEY,
    seq bigint GENERATED ALWAYS AS IDENTITY,
    tenant_id uuid NOT NULL REFERENCES tenants(id),
    company_id uuid NOT NULL,
    number text NOT NULL,
    supplier_id uuid NOT NULL,
    warehouse_id uuid NOT NULL,
    currency text NOT NULL CHECK (currency IN ('IQD', 'USD')),
    order_date date NOT NULL,
    expected_date date,
    status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'submitted', 'approved', 'rejected', 'closed', 'cancelled')),
    total numeric(18, 3) NOT NULL CHECK (total >= 0),
    note text CHECK (char_length(note) BETWEEN 1 AND 500),
    version integer NOT NULL DEFAULT 1,
    created_by uuid NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    approved_by uuid,
    approved_at timestamptz,
    UNIQUE (tenant_id, company_id, id),
    CONSTRAINT purchase_orders_number_key UNIQUE (tenant_id, company_id, number),
    CONSTRAINT purchase_orders_dates CHECK (expected_date IS NULL OR expected_date >= order_date),
    CONSTRAINT purchase_orders_approved CHECK (status NOT IN ('approved', 'closed') OR (approved_by IS NOT NULL AND approved_at IS NOT NULL)),
    FOREIGN KEY (tenant_id, company_id, supplier_id) REFERENCES suppliers(tenant_id, company_id, id),
    FOREIGN KEY (tenant_id, warehouse_id) REFERENCES warehouses(tenant_id, id),
    FOREIGN KEY (tenant_id, created_by) REFERENCES users(tenant_id, id),
    FOREIGN KEY (tenant_id, approved_by) REFERENCES users(tenant_id, id)
);
CREATE INDEX purchase_orders_list_idx ON purchase_orders (tenant_id, company_id, seq DESC);
CREATE INDEX purchase_orders_supplier_idx ON purchase_orders (tenant_id, supplier_id);

CREATE TABLE purchase_order_items (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id uuid NOT NULL REFERENCES tenants(id),
    company_id uuid NOT NULL,
    order_id uuid NOT NULL,
    line_no integer NOT NULL CHECK (line_no > 0),
    product_id uuid NOT NULL,
    quantity numeric(18, 3) NOT NULL CHECK (quantity > 0),
    unit_price numeric(24, 8) NOT NULL CHECK (unit_price >= 0),
    UNIQUE (tenant_id, company_id, id),
    UNIQUE (tenant_id, order_id, line_no),
    CONSTRAINT purchase_order_items_once UNIQUE (tenant_id, order_id, product_id),
    FOREIGN KEY (tenant_id, company_id, order_id) REFERENCES purchase_orders(tenant_id, company_id, id),
    FOREIGN KEY (tenant_id, product_id) REFERENCES products(tenant_id, id)
);

CREATE TABLE purchase_order_events (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    tenant_id uuid NOT NULL REFERENCES tenants(id),
    company_id uuid NOT NULL,
    order_id uuid NOT NULL,
    action text NOT NULL CHECK (action IN ('created', 'submitted', 'approved', 'rejected', 'closed', 'cancelled', 'quantity_changed')),
    note text CHECK (char_length(note) BETWEEN 1 AND 500),
    actor_id uuid NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    FOREIGN KEY (tenant_id, company_id, order_id) REFERENCES purchase_orders(tenant_id, company_id, id),
    FOREIGN KEY (tenant_id, actor_id) REFERENCES users(tenant_id, id)
);
CREATE INDEX purchase_order_events_order_idx ON purchase_order_events (tenant_id, order_id, id);
CREATE TRIGGER purchase_order_events_append_only BEFORE UPDATE OR DELETE ON purchase_order_events FOR EACH ROW EXECUTE FUNCTION refuse_change();
CREATE TRIGGER purchase_order_events_no_truncate BEFORE TRUNCATE ON purchase_order_events FOR EACH STATEMENT EXECUTE FUNCTION refuse_change();

DO $$
DECLARE
    v_table text;
BEGIN
    FOREACH v_table IN ARRAY ARRAY['purchase_orders', 'purchase_order_items', 'purchase_order_events'] LOOP
        EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', v_table);
        EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', v_table);
        EXECUTE format('CREATE POLICY tenant_isolation_policy ON %I FOR ALL USING (tenant_id = nullif(current_setting(''app.current_tenant'', true), '''')::uuid) WITH CHECK (tenant_id = nullif(current_setting(''app.current_tenant'', true), '''')::uuid)', v_table);
    END LOOP;
END
$$;

-- The states an order may go through, and nothing but its state changes once it was sent for approval.
CREATE FUNCTION purchase_order_check() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF (NEW.id, NEW.tenant_id, NEW.company_id, NEW.number, NEW.created_by) IS DISTINCT FROM (OLD.id, OLD.tenant_id, OLD.company_id, OLD.number, OLD.created_by)
       OR (OLD.status NOT IN ('draft', 'rejected') AND (NEW.supplier_id, NEW.warehouse_id, NEW.currency, NEW.order_date) IS DISTINCT FROM (OLD.supplier_id, OLD.warehouse_id, OLD.currency, OLD.order_date))
       OR (OLD.status <> NEW.status AND (OLD.status, NEW.status) NOT IN (('draft', 'submitted'), ('rejected', 'submitted'), ('rejected', 'draft'), ('submitted', 'approved'), ('submitted', 'rejected'), ('approved', 'closed'),
                                                                        ('closed', 'approved'), ('draft', 'cancelled'), ('rejected', 'cancelled'), ('submitted', 'cancelled'), ('approved', 'cancelled'))) THEN
        RAISE EXCEPTION 'the purchase order cannot be changed like this' USING ERRCODE = 'LD110';
    END IF;
    RETURN NEW;
END;
$$;
CREATE TRIGGER purchase_orders_check BEFORE UPDATE ON purchase_orders FOR EACH ROW EXECUTE FUNCTION purchase_order_check();
CREATE TRIGGER purchase_orders_no_delete BEFORE DELETE ON purchase_orders FOR EACH ROW EXECUTE FUNCTION refuse_change();

CREATE FUNCTION purchase_order_item_check() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    v_status text;
    v_order uuid := CASE WHEN TG_OP = 'DELETE' THEN OLD.order_id ELSE NEW.order_id END;
BEGIN
    SELECT status INTO v_status FROM purchase_orders WHERE tenant_id = CASE WHEN TG_OP = 'DELETE' THEN OLD.tenant_id ELSE NEW.tenant_id END AND id = v_order;
    IF v_status NOT IN ('draft', 'rejected') AND NOT (TG_OP = 'UPDATE' AND v_status = 'approved' AND (to_jsonb(NEW) - 'quantity') = (to_jsonb(OLD) - 'quantity')) THEN
        RAISE EXCEPTION 'the lines of a purchase order that was sent do not change' USING ERRCODE = 'LD110';
    END IF;
    RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END;
$$;
CREATE TRIGGER purchase_order_items_check BEFORE INSERT OR UPDATE OR DELETE ON purchase_order_items FOR EACH ROW EXECUTE FUNCTION purchase_order_item_check();

-- p_items: [{"productId", "quantity", "unitPrice"}]. p_version null = a new order (the same id again changes nothing). Answers the version.
CREATE FUNCTION save_purchase_order(p_tenant uuid, p_company uuid, p_id uuid, p_version integer, p_supplier uuid, p_warehouse uuid, p_currency text, p_date date, p_expected date, p_note text, p_items jsonb, p_actor uuid)
RETURNS integer LANGUAGE plpgsql AS $$
DECLARE
    v_order purchase_orders;
    v_total numeric;
BEGIN
    PERFORM lock_document(p_id);
    SELECT * INTO v_order FROM purchase_orders WHERE tenant_id = p_tenant AND id = p_id FOR UPDATE;
    IF v_order.id IS NOT NULL AND p_version IS NULL THEN RETURN v_order.version; END IF;
    IF v_order.id IS NULL AND p_version IS NOT NULL THEN RETURN NULL; END IF;
    IF v_order.version <> p_version THEN RAISE EXCEPTION 'changed by another person' USING ERRCODE = 'LD111'; END IF;
    IF v_order.status NOT IN ('draft', 'rejected') THEN RAISE EXCEPTION 'the order was sent' USING ERRCODE = 'LD110'; END IF;
    IF NOT EXISTS (SELECT 1 FROM suppliers WHERE tenant_id = p_tenant AND company_id = p_company AND id = p_supplier AND is_active)
       OR NOT EXISTS (SELECT 1 FROM warehouses WHERE tenant_id = p_tenant AND id = p_warehouse AND status = 'active' AND kind = 'company')
       OR EXISTS (SELECT 1 FROM jsonb_array_elements(p_items) x WHERE NOT EXISTS (SELECT 1 FROM products p WHERE p.tenant_id = p_tenant AND p.id = (x ->> 'productId')::uuid)) THEN
        RAISE EXCEPTION 'supplier, warehouse or product cannot be used' USING ERRCODE = 'LD107';
    END IF;
    SELECT sum(round((x ->> 'quantity')::numeric * (x ->> 'unitPrice')::numeric, 3)) INTO v_total FROM jsonb_array_elements(p_items) x;
    IF v_order.id IS NULL THEN
        INSERT INTO purchase_orders (id, tenant_id, company_id, number, supplier_id, warehouse_id, currency, order_date, expected_date, total, note, created_by)
        VALUES (p_id, p_tenant, p_company, next_document_number(p_tenant, p_company, 'PO', extract(year FROM p_date)::int), p_supplier, p_warehouse, p_currency, p_date, p_expected, v_total, p_note, p_actor);
        INSERT INTO purchase_order_events (tenant_id, company_id, order_id, action, actor_id) VALUES (p_tenant, p_company, p_id, 'created', p_actor);
    ELSE
        UPDATE purchase_orders SET supplier_id = p_supplier, warehouse_id = p_warehouse, currency = p_currency, order_date = p_date, expected_date = p_expected, total = v_total, note = p_note, status = 'draft',
               version = version + 1, updated_at = now() WHERE tenant_id = p_tenant AND id = p_id;
        DELETE FROM purchase_order_items WHERE tenant_id = p_tenant AND order_id = p_id;
    END IF;
    INSERT INTO purchase_order_items (tenant_id, company_id, order_id, line_no, product_id, quantity, unit_price)
    SELECT p_tenant, p_company, p_id, x.n, (x.v ->> 'productId')::uuid, (x.v ->> 'quantity')::numeric, (x.v ->> 'unitPrice')::numeric FROM jsonb_array_elements(p_items) WITH ORDINALITY x(v, n);
    RETURN coalesce(p_version + 1, 1);
END;
$$;

-- Moves the order to a state. p_version: the content the person saw. False: it is there already (the same request again). NULL: no such order.
CREATE FUNCTION set_purchase_order_status(p_tenant uuid, p_id uuid, p_version integer, p_status text, p_note text, p_actor uuid) RETURNS boolean LANGUAGE plpgsql AS $$
DECLARE
    v_order purchase_orders;
BEGIN
    SELECT * INTO v_order FROM purchase_orders WHERE tenant_id = p_tenant AND id = p_id FOR UPDATE;
    IF NOT FOUND THEN RETURN NULL; END IF;
    IF v_order.status = p_status THEN RETURN false; END IF;
    IF v_order.version <> p_version THEN RAISE EXCEPTION 'changed by another person' USING ERRCODE = 'LD111'; END IF;
    UPDATE purchase_orders SET status = p_status, updated_at = now(), approved_by = CASE WHEN p_status = 'approved' THEN p_actor ELSE approved_by END, approved_at = CASE WHEN p_status = 'approved' THEN now() ELSE approved_at END
    WHERE tenant_id = p_tenant AND id = p_id;
    INSERT INTO purchase_order_events (tenant_id, company_id, order_id, action, note, actor_id) VALUES (p_tenant, v_order.company_id, p_id, p_status, p_note, p_actor);
    RETURN true;
END;
$$;
