-- Plan step 5.162 (docs/ERP-DESIGN.md, decision 11): cheques of customers and cheques for suppliers.
--   cheques       : what stands on the paper, and where it is now. received: in_hand -> deposited -> cleared, or bounced / returned. given: issued -> cleared, or bounced / cancelled.
--   cheque_events : every step, only added. The id of a step is chosen by the client, so a step that is sent twice is done once.
-- A cheque is not money yet: nobody's balance and no account changes until it is cleared. A received one then becomes an ordinary confirmed payment of the customer, a given one an ordinary payment to the
-- supplier with the approval it needs (step 5.163). When that payment is taken back later (the bank gave the cheque back), the cheque is bounced by itself.
--   payments.money_account_id : the bank or cash box this payment went to, when it is not the one chosen for its method. Empty for every payment of today.
CREATE TABLE cheques (
    id uuid PRIMARY KEY,
    seq bigint GENERATED ALWAYS AS IDENTITY,
    tenant_id uuid NOT NULL REFERENCES tenants(id),
    company_id uuid NOT NULL,
    number text NOT NULL,
    direction text NOT NULL CHECK (direction IN ('received', 'given')),
    customer_id uuid,
    supplier_id uuid,
    bank text NOT NULL CHECK (char_length(bank) BETWEEN 1 AND 120),
    cheque_number text NOT NULL CHECK (char_length(cheque_number) BETWEEN 1 AND 60),
    currency text NOT NULL CHECK (currency IN ('IQD', 'USD')),
    amount numeric(18, 3) NOT NULL CHECK (amount > 0),
    due_date date NOT NULL,
    status text NOT NULL,
    note text CHECK (char_length(note) BETWEEN 1 AND 500),
    account_id uuid,
    payment_id uuid,
    supplier_payment_id uuid,
    created_by uuid NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (tenant_id, company_id, id),
    CONSTRAINT cheques_number_key UNIQUE (tenant_id, company_id, number),
    CONSTRAINT cheques_party CHECK (CASE direction WHEN 'received' THEN customer_id IS NOT NULL AND supplier_id IS NULL AND supplier_payment_id IS NULL ELSE supplier_id IS NOT NULL AND customer_id IS NULL AND payment_id IS NULL END),
    CONSTRAINT cheques_status CHECK (status IN ('in_hand', 'deposited', 'returned') AND direction = 'received' OR status IN ('issued', 'cancelled') AND direction = 'given' OR status IN ('cleared', 'bounced')),
    FOREIGN KEY (tenant_id, company_id) REFERENCES companies(tenant_id, id),
    FOREIGN KEY (tenant_id, customer_id) REFERENCES customers(tenant_id, id),
    FOREIGN KEY (tenant_id, company_id, supplier_id) REFERENCES suppliers(tenant_id, company_id, id),
    FOREIGN KEY (tenant_id, company_id, account_id, currency) REFERENCES money_accounts(tenant_id, company_id, id, currency),
    FOREIGN KEY (tenant_id, payment_id) REFERENCES payments(tenant_id, id),
    FOREIGN KEY (tenant_id, company_id, supplier_payment_id) REFERENCES supplier_payments(tenant_id, company_id, id),
    FOREIGN KEY (tenant_id, created_by) REFERENCES users(tenant_id, id)
);
-- The same paper is not written twice; one that was given back or cancelled may be written again.
CREATE UNIQUE INDEX cheques_paper_key ON cheques (tenant_id, company_id, direction, coalesce(customer_id, supplier_id), lower(bank), lower(cheque_number)) WHERE status NOT IN ('returned', 'cancelled');
CREATE INDEX cheques_list_idx ON cheques (tenant_id, company_id, seq DESC);
CREATE INDEX cheques_payment_idx ON cheques (tenant_id, payment_id) WHERE payment_id IS NOT NULL;
CREATE INDEX cheques_supplier_payment_idx ON cheques (tenant_id, supplier_payment_id) WHERE supplier_payment_id IS NOT NULL;
CREATE TABLE cheque_events (
    id uuid PRIMARY KEY,
    seq bigint GENERATED ALWAYS AS IDENTITY,
    tenant_id uuid NOT NULL REFERENCES tenants(id),
    company_id uuid NOT NULL,
    cheque_id uuid NOT NULL,
    action text NOT NULL CHECK (action IN ('in_hand', 'issued', 'deposited', 'cleared', 'bounced', 'returned', 'cancelled', 'clearing_asked', 'clearing_refused')),
    note text CHECK (char_length(note) BETWEEN 1 AND 500),
    actor_id uuid NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    FOREIGN KEY (tenant_id, company_id, cheque_id) REFERENCES cheques(tenant_id, company_id, id),
    FOREIGN KEY (tenant_id, actor_id) REFERENCES users(tenant_id, id)
);
CREATE INDEX cheque_events_idx ON cheque_events (tenant_id, cheque_id, seq);
ALTER TABLE payments ADD COLUMN money_account_id uuid REFERENCES money_accounts(id);

DO $$
DECLARE
    v_table text;
BEGIN
    FOREACH v_table IN ARRAY ARRAY['cheques', 'cheque_events'] LOOP
        EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', v_table);
        EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', v_table);
        EXECUTE format('CREATE POLICY tenant_isolation_policy ON %I FOR ALL USING (tenant_id = nullif(current_setting(''app.current_tenant'', true), '''')::uuid) WITH CHECK (tenant_id = nullif(current_setting(''app.current_tenant'', true), '''')::uuid)', v_table);
    END LOOP;
END
$$;
CREATE TRIGGER cheque_events_append_only BEFORE UPDATE OR DELETE ON cheque_events FOR EACH ROW EXECUTE FUNCTION refuse_change();
CREATE TRIGGER cheque_events_no_truncate BEFORE TRUNCATE ON cheque_events FOR EACH STATEMENT EXECUTE FUNCTION refuse_change();
CREATE TRIGGER cheques_no_delete BEFORE DELETE ON cheques FOR EACH ROW EXECUTE FUNCTION refuse_change();
CREATE TRIGGER cheques_no_truncate BEFORE TRUNCATE ON cheques FOR EACH STATEMENT EXECUTE FUNCTION refuse_change();

CREATE FUNCTION cheque_may_become(p_direction text, p_from text, p_to text) RETURNS boolean LANGUAGE sql IMMUTABLE AS $$
    SELECT (p_from, p_to) IN (('in_hand', 'deposited'), ('in_hand', 'cleared'), ('in_hand', 'returned'), ('deposited', 'cleared'), ('deposited', 'bounced'), ('bounced', 'deposited'), ('bounced', 'cleared'), ('bounced', 'returned'),
                              ('issued', 'cleared'), ('issued', 'bounced'), ('issued', 'cancelled'), ('bounced', 'cancelled'), ('cleared', 'bounced'))
        AND p_to <> ALL (CASE p_direction WHEN 'received' THEN ARRAY['cancelled'] ELSE ARRAY['deposited', 'returned'] END);
$$;
-- What stands on the paper never changes, and a cleared cheque is bounced only by taking its payment back.
CREATE FUNCTION cheque_check() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF (to_jsonb(NEW) - ARRAY['status', 'account_id', 'payment_id', 'supplier_payment_id', 'updated_at']) <> (to_jsonb(OLD) - ARRAY['status', 'account_id', 'payment_id', 'supplier_payment_id', 'updated_at'])
       OR (NEW.status <> OLD.status AND NOT cheque_may_become(OLD.direction, OLD.status, NEW.status)) OR (NEW.status = 'cleared' AND coalesce(NEW.payment_id, NEW.supplier_payment_id) IS NULL)
       OR (OLD.status = 'cleared' AND NEW.status = 'bounced' AND coalesce(NEW.payment_id, NEW.supplier_payment_id) IS NOT NULL) THEN
        RAISE EXCEPTION 'the cheque cannot be changed like this' USING ERRCODE = 'LD110';
    END IF;
    RETURN NEW;
END;
$$;
CREATE TRIGGER cheques_check BEFORE UPDATE ON cheques FOR EACH ROW EXECUTE FUNCTION cheque_check();

CREATE FUNCTION add_cheque(p_tenant uuid, p_company uuid, p_id uuid, p_direction text, p_party uuid, p_bank text, p_paper text, p_currency text, p_amount numeric, p_due date, p_note text, p_actor uuid) RETURNS uuid LANGUAGE plpgsql AS $$
DECLARE
    v_status text := CASE p_direction WHEN 'received' THEN 'in_hand' ELSE 'issued' END;
BEGIN
    PERFORM lock_document(p_id);
    IF EXISTS (SELECT 1 FROM cheques WHERE tenant_id = p_tenant AND id = p_id) THEN RETURN p_id; END IF;
    IF NOT (CASE p_direction WHEN 'received' THEN EXISTS (SELECT 1 FROM customers WHERE tenant_id = p_tenant AND id = p_party) ELSE EXISTS (SELECT 1 FROM suppliers WHERE tenant_id = p_tenant AND company_id = p_company AND id = p_party AND is_active) END) THEN RETURN NULL; END IF;
    INSERT INTO cheques (id, tenant_id, company_id, number, direction, customer_id, supplier_id, bank, cheque_number, currency, amount, due_date, status, note, created_by)
    VALUES (p_id, p_tenant, p_company, next_document_number(p_tenant, p_company, 'CH', extract(year FROM baghdad_today())::int), p_direction, CASE p_direction WHEN 'received' THEN p_party END, CASE p_direction WHEN 'given' THEN p_party END,
            p_bank, p_paper, p_currency, p_amount, p_due, v_status, p_note, p_actor);
    INSERT INTO cheque_events (id, tenant_id, company_id, cheque_id, action, note, actor_id) VALUES (gen_random_uuid(), p_tenant, p_company, p_id, v_status, p_note, p_actor);
    RETURN p_id;
END;
$$;

-- One step of a cheque. p_payment: the payment of a customer that was written for a received cheque in the same transaction. False: this step was done before. NULL: no such cheque.
CREATE FUNCTION move_cheque(p_tenant uuid, p_company uuid, p_event uuid, p_id uuid, p_status text, p_account uuid, p_note text, p_payment uuid, p_actor uuid) RETURNS boolean LANGUAGE plpgsql AS $$
DECLARE
    v_cheque cheques;
BEGIN
    SELECT * INTO v_cheque FROM cheques WHERE tenant_id = p_tenant AND company_id = p_company AND id = p_id FOR UPDATE;
    IF NOT FOUND THEN RETURN NULL; END IF;
    IF EXISTS (SELECT 1 FROM cheque_events WHERE tenant_id = p_tenant AND id = p_event AND cheque_id = p_id) THEN RETURN false; END IF;
    IF NOT cheque_may_become(v_cheque.direction, v_cheque.status, p_status) OR v_cheque.status = 'cleared' OR (v_cheque.direction = 'given' AND v_cheque.supplier_payment_id IS NOT NULL) THEN RAISE EXCEPTION 'not from this state' USING ERRCODE = 'LD110'; END IF;
    IF p_status IN ('deposited', 'cleared') AND NOT EXISTS (SELECT 1 FROM money_accounts WHERE tenant_id = p_tenant AND company_id = p_company AND id = p_account AND currency = v_cheque.currency AND is_active FOR SHARE) THEN
        RAISE EXCEPTION 'the account cannot be used' USING ERRCODE = 'LD103';
    END IF;
    IF p_status = 'cleared' AND v_cheque.direction = 'given' THEN
        -- The payment to the supplier, as if it was typed on its page. When its approval needs a second person the cheque waits with it.
        PERFORM ask_supplier_payment(p_tenant, p_company, p_event, v_cheque.supplier_id, NULL, p_account, v_cheque.amount, v_cheque.currency, v_cheque.amount, baghdad_today(), left(v_cheque.number || ' · ' || v_cheque.cheque_number, 80), p_note, p_actor);
        INSERT INTO cheque_events (id, tenant_id, company_id, cheque_id, action, note, actor_id) VALUES (p_event, p_tenant, p_company, p_id, 'clearing_asked', p_note, p_actor);
        UPDATE cheques SET account_id = p_account, supplier_payment_id = p_event, updated_at = now() WHERE tenant_id = p_tenant AND id = p_id;
        PERFORM decide_supplier_payment(p_tenant, p_event, 'approved', NULL, p_actor);
        RETURN true;
    END IF;
    UPDATE cheques SET status = p_status, account_id = coalesce(p_account, account_id), payment_id = CASE WHEN p_status = 'cleared' THEN p_payment END, updated_at = now() WHERE tenant_id = p_tenant AND id = p_id;
    INSERT INTO cheque_events (id, tenant_id, company_id, cheque_id, action, note, actor_id) VALUES (p_event, p_tenant, p_company, p_id, p_status, p_note, p_actor);
    RETURN true;
END;
$$;

-- The cheque goes with its payment, whoever changes that: approved, refused, or taken back.
CREATE FUNCTION supplier_payment_to_cheque() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    v_cheque cheques;
BEGIN
    SELECT * INTO v_cheque FROM cheques WHERE tenant_id = NEW.tenant_id AND supplier_payment_id = coalesce(NEW.reverses_id, NEW.id);
    IF NOT FOUND THEN RETURN NULL; END IF;
    UPDATE cheques SET status = CASE WHEN NEW.reverses_id IS NOT NULL THEN 'bounced' WHEN NEW.status = 'approved' THEN 'cleared' ELSE status END,
        supplier_payment_id = CASE WHEN NEW.reverses_id IS NULL AND NEW.status = 'approved' THEN NEW.id END, updated_at = now() WHERE tenant_id = NEW.tenant_id AND id = v_cheque.id;
    INSERT INTO cheque_events (id, tenant_id, company_id, cheque_id, action, note, actor_id)
    VALUES (gen_random_uuid(), NEW.tenant_id, v_cheque.company_id, v_cheque.id, CASE WHEN NEW.reverses_id IS NOT NULL THEN 'bounced' WHEN NEW.status = 'approved' THEN 'cleared' ELSE 'clearing_refused' END,
            CASE WHEN NEW.reverses_id IS NOT NULL THEN NEW.note ELSE NEW.decision_note END, NEW.decided_by);
    RETURN NULL;
END;
$$;
CREATE TRIGGER supplier_payments_cheque AFTER UPDATE ON supplier_payments FOR EACH ROW WHEN (OLD.status = 'submitted' AND NEW.status <> 'submitted') EXECUTE FUNCTION supplier_payment_to_cheque();
CREATE TRIGGER supplier_payments_cheque_back AFTER INSERT ON supplier_payments FOR EACH ROW WHEN (NEW.reverses_id IS NOT NULL) EXECUTE FUNCTION supplier_payment_to_cheque();
CREATE FUNCTION payment_to_cheque() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    v_cheque cheques;
BEGIN
    SELECT * INTO v_cheque FROM cheques WHERE tenant_id = NEW.tenant_id AND payment_id = NEW.id;
    IF NOT FOUND THEN RETURN NULL; END IF;
    UPDATE cheques SET status = 'bounced', payment_id = NULL, updated_at = now() WHERE tenant_id = NEW.tenant_id AND id = v_cheque.id;
    INSERT INTO cheque_events (id, tenant_id, company_id, cheque_id, action, note, actor_id) VALUES (gen_random_uuid(), NEW.tenant_id, v_cheque.company_id, v_cheque.id, 'bounced', nullif(left(btrim(NEW.closed_reason), 500), ''), NEW.closed_by);
    RETURN NULL;
END;
$$;
CREATE TRIGGER payments_cheque AFTER UPDATE OF status ON payments FOR EACH ROW WHEN (OLD.status = 'confirmed' AND NEW.status = 'voided') EXECUTE FUNCTION payment_to_cheque();
-- A corrected payment is written anew (5.45): the new one takes the place of the old one, with its account when nothing about the money changed.
CREATE FUNCTION payment_keeps_account() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    SELECT p.money_account_id INTO NEW.money_account_id FROM payments p WHERE p.tenant_id = NEW.tenant_id AND p.id = NEW.replaces_payment_id AND p.currency = NEW.currency AND p.method = NEW.method;
    RETURN NEW;
END;
$$;
CREATE TRIGGER payments_keep_account BEFORE INSERT ON payments FOR EACH ROW WHEN (NEW.replaces_payment_id IS NOT NULL AND NEW.money_account_id IS NULL) EXECUTE FUNCTION payment_keeps_account();
CREATE FUNCTION payment_keeps_cheque() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    UPDATE cheques SET payment_id = NEW.id, updated_at = now() WHERE tenant_id = NEW.tenant_id AND payment_id = NEW.replaces_payment_id;
    RETURN NULL;
END;
$$;
CREATE TRIGGER payments_keep_cheque AFTER INSERT ON payments FOR EACH ROW WHEN (NEW.replaces_payment_id IS NOT NULL) EXECUTE FUNCTION payment_keeps_cheque();

-- As in 0113, with the account of the payment itself when it has one.
CREATE FUNCTION payment_target(p_company uuid, p_payment payments) RETURNS uuid LANGUAGE sql STABLE AS $$
    SELECT coalesce((SELECT gl_account_id FROM money_accounts WHERE tenant_id = p_payment.tenant_id AND company_id = p_company AND id = p_payment.money_account_id), payment_account(p_payment.tenant_id, p_company, p_payment.method, p_payment.currency));
$$;
CREATE OR REPLACE FUNCTION payment_held_in(p_tenant uuid, p_company uuid, p_payment payments) RETURNS uuid LANGUAGE sql STABLE AS $$
    SELECT coalesce(
        (SELECT l.account_id FROM journal_lines l JOIN gl_postings g ON g.tenant_id = l.tenant_id AND g.entry_id = l.entry_id
         WHERE g.tenant_id = p_tenant AND l.account_id <> gl_system_account(p_tenant, p_company, 'receivable')
           AND ((g.source = 'payment_confirmed' AND g.source_id = p_payment.id) OR (g.source = 'customer_ledger' AND g.source_id IN (SELECT c.id FROM customer_ledger c WHERE c.tenant_id = p_tenant AND c.payment_id = p_payment.id)))
         GROUP BY l.account_id HAVING sum(CASE WHEN l.debit > 0 THEN l.amount ELSE -l.amount END) <> 0 LIMIT 1),
        CASE WHEN p_payment.confirmed_at IS NULL THEN gl_system_account(p_tenant, p_company, 'cash_with_reps') ELSE payment_target(p_company, p_payment) END);
$$;
CREATE OR REPLACE FUNCTION post_customer_ledger() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    v_company uuid := open_books(NEW.tenant_id);
    v_payment payments;
    v_other uuid;
    v_event text;
    v_reference text;
BEGIN
    IF v_company IS NULL THEN RETURN NULL; END IF;
    IF NEW.payment_id IS NOT NULL THEN
        SELECT * INTO STRICT v_payment FROM payments WHERE tenant_id = NEW.tenant_id AND id = NEW.payment_id;
        v_reference := 'P-' || lpad(v_payment.number::text, 6, '0');
        IF NEW.entry_kind = 'adjustment' THEN
            SELECT 'payment_taken_back', payment_held_in(NEW.tenant_id, v_company, v_payment) INTO v_event, v_other;
        ELSE
            -- Confirmed in the same moment as it was collected: the confirmation has its own entry, so what counts is when it was confirmed.
            SELECT NEW.entry_kind, CASE WHEN v_payment.confirmed_at IS NOT NULL AND v_payment.confirmed_at <= v_payment.created_at THEN payment_target(v_company, v_payment)
                                                           ELSE gl_system_account(NEW.tenant_id, v_company, 'cash_with_reps') END INTO v_event, v_other;
        END IF;
    ELSIF NEW.legacy_source_id IS NOT NULL THEN   -- the old accounts imported after the start: what was before the books began
        SELECT 'old_account', gl_system_account(NEW.tenant_id, v_company, 'capital') INTO v_event, v_other;
    ELSE
        IF NEW.order_id IS NOT NULL THEN
            IF is_wholesale_order(NEW.tenant_id, NEW.order_id) THEN RETURN NULL; END IF;
            SELECT 'O-' || lpad(number::text, 6, '0') INTO v_reference FROM orders WHERE tenant_id = NEW.tenant_id AND id = NEW.order_id;
        END IF;
        IF NEW.entry_kind IN ('invoice', 'adjustment') AND NEW.order_id IS NOT NULL THEN
            -- Not a sale before the goods are delivered; what changes on an order that was delivered earlier changes the sale itself.
            SELECT CASE WHEN NEW.entry_kind = 'invoice' THEN 'invoice' ELSE 'invoice_changed' END, gl_system_account(NEW.tenant_id, v_company,
                CASE WHEN EXISTS (SELECT 1 FROM order_status_history h WHERE h.tenant_id = NEW.tenant_id AND h.order_id = NEW.order_id AND h.status = 'delivered' AND h.occurred_at < NEW.created_at) THEN 'sales' ELSE 'undelivered_sales' END) INTO v_event, v_other;
        ELSE
            SELECT CASE WHEN NEW.entry_kind = 'return_credit' THEN 'sale_returned' ELSE 'customer_corrected' END, gl_system_account(NEW.tenant_id, v_company, 'sales_returns') INTO v_event, v_other;
        END IF;
    END IF;
    PERFORM post_auto(NEW.tenant_id, v_company, 'customer_ledger', NEW.id, v_event, v_reference, NEW.created_by, NULL,
        gl_part(gl_system_account(NEW.tenant_id, v_company, 'receivable'), NEW.currency, NEW.amount, 'customer', NEW.customer_id)
        || gl_part(v_other, NEW.currency, -NEW.amount, CASE WHEN v_other = gl_system_account(NEW.tenant_id, v_company, 'cash_with_reps') THEN 'user' END, CASE WHEN v_other = gl_system_account(NEW.tenant_id, v_company, 'cash_with_reps') THEN v_payment.received_by END));
    RETURN NULL;
END;
$$;
CREATE OR REPLACE FUNCTION post_payment_to_account(p_payment payments, p_company uuid) RETURNS void LANGUAGE plpgsql AS $$
DECLARE
    v_from uuid := gl_system_account(p_payment.tenant_id, p_company, 'cash_with_reps');
    v_to uuid := payment_target(p_company, p_payment);
    v_amount numeric := CASE WHEN p_payment.direction = 'out' THEN -p_payment.amount ELSE p_payment.amount END;
BEGIN
    IF v_to = v_from THEN RETURN; END IF;   -- no account chosen: the money stays where it is
    PERFORM post_auto(p_payment.tenant_id, p_company, 'payment_confirmed', p_payment.id, 'payment_confirmed', 'P-' || lpad(p_payment.number::text, 6, '0'), p_payment.confirmed_by, NULL,
        gl_part(v_to, p_payment.currency, v_amount) || gl_part(v_from, p_payment.currency, -v_amount, 'user', p_payment.received_by));
END;
$$;
