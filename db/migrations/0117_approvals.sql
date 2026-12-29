-- Plan step 5.163 (docs/ERP-DESIGN.md): one queue for what waits for an approval, a second level and its limit. Both are off until the finance manager turns them on, so nothing changes by this migration.
--   approval_rules     : per kind of document: is a second level needed, and from which amount in IQD (null = always).
--   approval_requests  : one row each time a purchase order is sent or a payment to a supplier is asked for. How many levels it needs is fixed at that moment.
--   approval_decisions : who approved or refused, per level. Rows are only added. The two levels are two different people; one level may be the writer himself (decision 16).
CREATE TABLE approval_rules (
    tenant_id uuid NOT NULL REFERENCES tenants(id),
    company_id uuid NOT NULL,
    kind text NOT NULL CHECK (kind IN ('purchase_order', 'supplier_payment')),
    second_level boolean NOT NULL DEFAULT false,
    above_iqd numeric(18, 3) CHECK (above_iqd > 0),
    updated_by uuid NOT NULL,
    updated_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (tenant_id, company_id, kind),
    FOREIGN KEY (tenant_id, company_id) REFERENCES companies(tenant_id, id),
    FOREIGN KEY (tenant_id, updated_by) REFERENCES users(tenant_id, id)
);
CREATE TABLE approval_requests (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    seq bigint GENERATED ALWAYS AS IDENTITY,
    tenant_id uuid NOT NULL REFERENCES tenants(id),
    company_id uuid NOT NULL,
    kind text NOT NULL CHECK (kind IN ('purchase_order', 'supplier_payment')),
    order_id uuid,
    payment_id uuid,
    amount numeric(18, 3) NOT NULL CHECK (amount >= 0),
    currency text NOT NULL CHECK (currency IN ('IQD', 'USD')),
    base_amount numeric(18, 3),
    levels smallint NOT NULL CHECK (levels IN (1, 2)),
    status text NOT NULL DEFAULT 'submitted' CHECK (status IN ('submitted', 'approved', 'rejected', 'cancelled')),
    requested_by uuid NOT NULL,
    requested_at timestamptz NOT NULL DEFAULT now(),
    closed_at timestamptz,
    UNIQUE (tenant_id, id),
    CONSTRAINT approval_requests_document CHECK ((order_id IS NOT NULL) = (kind = 'purchase_order') AND (payment_id IS NOT NULL) = (kind = 'supplier_payment')),
    CONSTRAINT approval_requests_closed CHECK ((status = 'submitted') = (closed_at IS NULL)),
    FOREIGN KEY (tenant_id, company_id, order_id) REFERENCES purchase_orders(tenant_id, company_id, id),
    FOREIGN KEY (tenant_id, company_id, payment_id) REFERENCES supplier_payments(tenant_id, company_id, id),
    FOREIGN KEY (tenant_id, requested_by) REFERENCES users(tenant_id, id)
);
CREATE UNIQUE INDEX approval_requests_open_key ON approval_requests (tenant_id, coalesce(order_id, payment_id)) WHERE status = 'submitted';
CREATE INDEX approval_requests_list_idx ON approval_requests (tenant_id, company_id, status, seq DESC);
CREATE TABLE approval_decisions (
    tenant_id uuid NOT NULL REFERENCES tenants(id),
    request_id uuid NOT NULL,
    level smallint NOT NULL CHECK (level IN (1, 2)),
    decision text NOT NULL CHECK (decision IN ('approved', 'rejected')),
    note text CHECK (char_length(note) BETWEEN 1 AND 500),
    decided_by uuid NOT NULL,
    decided_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (tenant_id, request_id, level),
    FOREIGN KEY (tenant_id, request_id) REFERENCES approval_requests(tenant_id, id),
    FOREIGN KEY (tenant_id, decided_by) REFERENCES users(tenant_id, id)
);
CREATE UNIQUE INDEX approval_decisions_person_key ON approval_decisions (tenant_id, request_id, decided_by) WHERE decision = 'approved';
DO $$
DECLARE
    v_table text;
BEGIN
    FOREACH v_table IN ARRAY ARRAY['approval_rules', 'approval_requests', 'approval_decisions'] LOOP
        EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', v_table);
        EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', v_table);
        EXECUTE format('CREATE POLICY tenant_isolation_policy ON %I FOR ALL USING (tenant_id = nullif(current_setting(''app.current_tenant'', true), '''')::uuid) WITH CHECK (tenant_id = nullif(current_setting(''app.current_tenant'', true), '''')::uuid)', v_table);
    END LOOP;
END
$$;
CREATE TRIGGER approval_decisions_append_only BEFORE UPDATE OR DELETE ON approval_decisions FOR EACH ROW EXECUTE FUNCTION refuse_change();
CREATE TRIGGER approval_decisions_no_truncate BEFORE TRUNCATE ON approval_decisions FOR EACH STATEMENT EXECUTE FUNCTION refuse_change();
CREATE TRIGGER approval_requests_no_delete BEFORE DELETE ON approval_requests FOR EACH ROW EXECUTE FUNCTION refuse_change();
CREATE TRIGGER approval_requests_no_truncate BEFORE TRUNCATE ON approval_requests FOR EACH STATEMENT EXECUTE FUNCTION refuse_change();

-- A request is closed once, and nothing else of it changes. Approved needs as many people as it has levels.
CREATE FUNCTION approval_request_check() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF OLD.status <> 'submitted' OR NEW.status = 'submitted' OR (to_jsonb(NEW) - ARRAY['status', 'closed_at']) <> (to_jsonb(OLD) - ARRAY['status', 'closed_at'])
       OR (NEW.status = 'approved' AND (SELECT count(*) FROM approval_decisions d WHERE d.tenant_id = NEW.tenant_id AND d.request_id = NEW.id AND d.decision = 'approved') < NEW.levels) THEN
        RAISE EXCEPTION 'the request cannot be closed like this' USING ERRCODE = 'LD110';
    END IF;
    RETURN NEW;
END;
$$;
CREATE TRIGGER approval_requests_check BEFORE UPDATE ON approval_requests FOR EACH ROW EXECUTE FUNCTION approval_request_check();

-- How many levels a document needs today. Without an exchange rate the amount cannot be compared with the limit: then the second level is asked for.
CREATE FUNCTION approval_levels(p_tenant uuid, p_company uuid, p_kind text, p_base numeric) RETURNS smallint LANGUAGE sql STABLE AS $$
    SELECT CASE WHEN EXISTS (SELECT 1 FROM approval_rules WHERE tenant_id = p_tenant AND company_id = p_company AND kind = p_kind AND second_level AND (above_iqd IS NULL OR p_base IS NULL OR p_base > above_iqd)) THEN 2 ELSE 1 END::smallint;
$$;

CREATE FUNCTION open_approval_request(p_tenant uuid, p_company uuid, p_kind text, p_document uuid, p_amount numeric, p_currency text, p_day date, p_actor uuid, p_at timestamptz) RETURNS void LANGUAGE plpgsql AS $$
DECLARE
    v_base numeric := round(p_amount * CASE WHEN p_currency = 'IQD' THEN 1 ELSE exchange_rate_on(p_tenant, p_company, p_day) END, 3);
BEGIN
    INSERT INTO approval_requests (tenant_id, company_id, kind, order_id, payment_id, amount, currency, base_amount, levels, requested_by, requested_at)
    VALUES (p_tenant, p_company, p_kind, CASE WHEN p_kind = 'purchase_order' THEN p_document END, CASE WHEN p_kind = 'supplier_payment' THEN p_document END, p_amount, p_currency, v_base,
            approval_levels(p_tenant, p_company, p_kind, v_base), p_actor, p_at);
END;
$$;

-- The request always goes with the state of the document, whoever changes it.
CREATE FUNCTION document_to_approval() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    v_kind text := CASE TG_TABLE_NAME WHEN 'purchase_orders' THEN 'purchase_order' ELSE 'supplier_payment' END;
    v_row jsonb := to_jsonb(NEW);
BEGIN
    IF NEW.status = 'submitted' THEN
        PERFORM open_approval_request(NEW.tenant_id, NEW.company_id, v_kind, NEW.id, coalesce(v_row ->> 'total', v_row ->> 'amount')::numeric, NEW.currency, coalesce(v_row ->> 'order_date', v_row ->> 'payment_date')::date,
            coalesce(v_row ->> 'updated_by', v_row ->> 'created_by')::uuid, now());
    ELSE
        UPDATE approval_requests SET status = NEW.status, closed_at = now() WHERE tenant_id = NEW.tenant_id AND coalesce(order_id, payment_id) = NEW.id AND status = 'submitted';
    END IF;
    RETURN NULL;
END;
$$;
CREATE TRIGGER purchase_orders_approval AFTER UPDATE ON purchase_orders FOR EACH ROW WHEN (OLD.status <> NEW.status AND 'submitted' IN (OLD.status, NEW.status)) EXECUTE FUNCTION document_to_approval();
CREATE TRIGGER supplier_payments_approval_asked AFTER INSERT ON supplier_payments FOR EACH ROW WHEN (NEW.status = 'submitted') EXECUTE FUNCTION document_to_approval();
CREATE TRIGGER supplier_payments_approval AFTER UPDATE ON supplier_payments FOR EACH ROW WHEN (OLD.status = 'submitted' AND NEW.status <> 'submitted') EXECUTE FUNCTION document_to_approval();

-- Writes the decision of one person. True: the document itself may change now. False: another person has to approve it too (or this one did so already).
CREATE FUNCTION add_approval_decision(p_tenant uuid, p_document uuid, p_decision text, p_note text, p_actor uuid) RETURNS boolean LANGUAGE plpgsql AS $$
DECLARE
    v_request approval_requests;
    v_done integer;
BEGIN
    SELECT * INTO v_request FROM approval_requests WHERE tenant_id = p_tenant AND coalesce(order_id, payment_id) = p_document AND status = 'submitted' FOR UPDATE;
    IF NOT FOUND THEN RETURN true; END IF;
    SELECT count(*) INTO v_done FROM approval_decisions WHERE tenant_id = p_tenant AND request_id = v_request.id;
    IF p_decision = 'approved' AND EXISTS (SELECT 1 FROM approval_decisions WHERE tenant_id = p_tenant AND request_id = v_request.id AND decided_by = p_actor) THEN RETURN false; END IF;
    INSERT INTO approval_decisions (tenant_id, request_id, level, decision, note, decided_by) VALUES (p_tenant, v_request.id, v_done + 1, p_decision, p_note, p_actor);
    RETURN p_decision = 'rejected' OR v_done + 1 >= v_request.levels;
END;
$$;

ALTER TABLE purchase_order_events DROP CONSTRAINT purchase_order_events_action_check;
ALTER TABLE purchase_order_events ADD CONSTRAINT purchase_order_events_action_check CHECK (action IN ('created', 'submitted', 'first_approval', 'approved', 'rejected', 'closed', 'cancelled', 'quantity_changed'));

-- As before (0107, 0111); an approval is first written as a decision, and the document changes with the last one.
CREATE OR REPLACE FUNCTION set_purchase_order_status(p_tenant uuid, p_id uuid, p_version integer, p_status text, p_note text, p_actor uuid) RETURNS boolean LANGUAGE plpgsql AS $$
DECLARE
    v_order purchase_orders;
    v_done integer;
BEGIN
    SELECT * INTO v_order FROM purchase_orders WHERE tenant_id = p_tenant AND id = p_id FOR UPDATE;
    IF NOT FOUND THEN RETURN NULL; END IF;
    IF v_order.status = p_status THEN RETURN false; END IF;
    IF v_order.version <> p_version THEN RAISE EXCEPTION 'changed by another person' USING ERRCODE = 'LD111'; END IF;
    IF v_order.status = 'submitted' AND p_status IN ('approved', 'rejected') THEN
        SELECT count(*) INTO v_done FROM approval_decisions d JOIN approval_requests r ON r.tenant_id = d.tenant_id AND r.id = d.request_id WHERE r.tenant_id = p_tenant AND r.order_id = p_id AND r.status = 'submitted';
        IF NOT add_approval_decision(p_tenant, p_id, p_status, p_note, p_actor) THEN
            IF v_done > 0 THEN RETURN false; END IF;
            INSERT INTO purchase_order_events (tenant_id, company_id, order_id, action, note, actor_id) VALUES (p_tenant, v_order.company_id, p_id, 'first_approval', p_note, p_actor);
            RETURN true;
        END IF;
    END IF;
    UPDATE purchase_orders SET status = p_status, updated_at = now(), approved_by = CASE WHEN p_status = 'approved' THEN p_actor ELSE approved_by END, approved_at = CASE WHEN p_status = 'approved' THEN now() ELSE approved_at END
    WHERE tenant_id = p_tenant AND id = p_id;
    INSERT INTO purchase_order_events (tenant_id, company_id, order_id, action, note, actor_id) VALUES (p_tenant, v_order.company_id, p_id, p_status, p_note, p_actor);
    RETURN true;
END;
$$;
CREATE OR REPLACE FUNCTION decide_supplier_payment(p_tenant uuid, p_id uuid, p_status text, p_note text, p_actor uuid) RETURNS boolean LANGUAGE plpgsql AS $$
DECLARE
    v_payment supplier_payments;
    v_done integer;
BEGIN
    SELECT * INTO v_payment FROM supplier_payments WHERE tenant_id = p_tenant AND id = p_id FOR UPDATE;
    IF NOT FOUND THEN RETURN NULL; END IF;
    IF v_payment.status = p_status THEN RETURN false; END IF;
    IF p_status = 'approved' AND NOT EXISTS (SELECT 1 FROM money_accounts WHERE tenant_id = p_tenant AND id = v_payment.account_id AND is_active FOR SHARE) THEN RAISE EXCEPTION 'the account is out of use' USING ERRCODE = 'LD103'; END IF;
    IF v_payment.status = 'submitted' AND p_status IN ('approved', 'rejected') THEN
        SELECT count(*) INTO v_done FROM approval_decisions d JOIN approval_requests r ON r.tenant_id = d.tenant_id AND r.id = d.request_id WHERE r.tenant_id = p_tenant AND r.payment_id = p_id AND r.status = 'submitted';
        IF NOT add_approval_decision(p_tenant, p_id, p_status, p_note, p_actor) THEN RETURN v_done = 0; END IF;
    END IF;
    UPDATE supplier_payments SET status = p_status, decided_by = p_actor, decided_at = now(), decision_note = p_note WHERE tenant_id = p_tenant AND id = p_id;
    RETURN true;
END;
$$;

-- What the audit calls a decision: an approval that still waits for the second person is only the first one.
CREATE FUNCTION approval_word(p_tenant uuid, p_document uuid, p_status text) RETURNS text LANGUAGE sql STABLE AS $$
    SELECT CASE WHEN p_status = 'approved' AND EXISTS (SELECT 1 FROM approval_requests WHERE tenant_id = p_tenant AND coalesce(order_id, payment_id) = p_document AND status = 'submitted') THEN 'first_approval' ELSE p_status END;
$$;

-- The queue decides by the functions above. The answer is the action of the audit, empty when nothing changed; null: no such request.
CREATE FUNCTION decide_approval(p_tenant uuid, p_company uuid, p_request uuid, p_status text, p_note text, p_actor uuid) RETURNS text LANGUAGE plpgsql AS $$
DECLARE
    v_request approval_requests;
    v_changed boolean;
BEGIN
    SELECT * INTO v_request FROM approval_requests WHERE tenant_id = p_tenant AND company_id = p_company AND id = p_request;
    IF NOT FOUND THEN RETURN NULL; END IF;
    IF v_request.status = p_status THEN RETURN ''; END IF;
    IF v_request.status <> 'submitted' THEN RAISE EXCEPTION 'decided before' USING ERRCODE = 'LD110'; END IF;
    IF v_request.kind = 'purchase_order' THEN
        v_changed := set_purchase_order_status(p_tenant, v_request.order_id, (SELECT version FROM purchase_orders WHERE tenant_id = p_tenant AND id = v_request.order_id), p_status, p_note, p_actor);
        RETURN CASE WHEN v_changed THEN 'purchasing.order_' || approval_word(p_tenant, v_request.order_id, p_status) ELSE '' END;
    END IF;
    v_changed := decide_supplier_payment(p_tenant, v_request.payment_id, p_status, p_note, p_actor);
    RETURN CASE WHEN v_changed THEN 'purchasing.payment_' || approval_word(p_tenant, v_request.payment_id, p_status) ELSE '' END;
END;
$$;

CREATE FUNCTION approver_count(p_tenant uuid) RETURNS integer LANGUAGE sql STABLE AS $$
    SELECT count(DISTINCT u.id)::integer FROM users u JOIN user_roles ur ON ur.tenant_id = u.tenant_id AND ur.user_id = u.id JOIN role_permissions p ON p.tenant_id = ur.tenant_id AND p.role_id = ur.role_id
    WHERE u.tenant_id = p_tenant AND u.is_active AND p.permission_key = 'finance.approve';
$$;

-- LD110: a second level with one approver would stop every document.
CREATE FUNCTION set_approval_rule(p_tenant uuid, p_company uuid, p_kind text, p_second boolean, p_above numeric, p_actor uuid) RETURNS boolean LANGUAGE plpgsql AS $$
BEGIN
    IF p_second AND approver_count(p_tenant) < 2 THEN RAISE EXCEPTION 'only one person may approve' USING ERRCODE = 'LD110'; END IF;
    INSERT INTO approval_rules (tenant_id, company_id, kind, second_level, above_iqd, updated_by) VALUES (p_tenant, p_company, p_kind, p_second, p_above, p_actor)
    ON CONFLICT (tenant_id, company_id, kind) DO UPDATE SET second_level = excluded.second_level, above_iqd = excluded.above_iqd, updated_by = excluded.updated_by, updated_at = now();
    RETURN true;
END;
$$;

-- What waits already comes into the queue, with one level.
DO $$
DECLARE
    t record;
BEGIN
    FOR t IN SELECT id FROM tenants LOOP
        PERFORM set_config('app.current_tenant', t.id::text, true);
        INSERT INTO approval_requests (tenant_id, company_id, kind, order_id, amount, currency, base_amount, levels, requested_by, requested_at)
        SELECT tenant_id, company_id, 'purchase_order', id, total, currency, CASE WHEN currency = 'IQD' THEN total END, 1, created_by, updated_at FROM purchase_orders WHERE tenant_id = t.id AND status = 'submitted';
        INSERT INTO approval_requests (tenant_id, company_id, kind, payment_id, amount, currency, base_amount, levels, requested_by, requested_at)
        SELECT tenant_id, company_id, 'supplier_payment', id, amount, currency, CASE WHEN currency = 'IQD' THEN amount END, 1, created_by, created_at FROM supplier_payments WHERE tenant_id = t.id AND status = 'submitted';
    END LOOP;
END
$$;
