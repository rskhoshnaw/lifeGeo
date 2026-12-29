-- Plan step 5.156 (docs/ERP-DESIGN.md, sections 1 and 3): money paid to a supplier, with one level of approval, and what is still open.
--   supplier_payments : asked for (submitted), then approved or rejected. Only an approved one changes what we owe. After that nothing of it changes; a wrong one is taken back once by a second row.
-- amount leaves the cash box or bank in its currency; settled_amount is what it pays of our debt, in the currency of the debt.
CREATE TABLE supplier_payments (
    id uuid PRIMARY KEY,
    seq bigint GENERATED ALWAYS AS IDENTITY,
    tenant_id uuid NOT NULL REFERENCES tenants(id),
    company_id uuid NOT NULL,
    number text NOT NULL,
    supplier_id uuid NOT NULL,
    bill_id uuid,
    account_id uuid NOT NULL,
    currency text NOT NULL,
    amount numeric(18, 3) NOT NULL CHECK (amount <> 0),
    settled_currency text NOT NULL CHECK (settled_currency IN ('IQD', 'USD')),
    settled_amount numeric(18, 3) NOT NULL,
    payment_date date NOT NULL,
    reference text CHECK (char_length(reference) BETWEEN 1 AND 80),
    note text CHECK (char_length(note) BETWEEN 1 AND 500),
    status text NOT NULL DEFAULT 'submitted' CHECK (status IN ('submitted', 'approved', 'rejected', 'cancelled')),
    decided_by uuid,
    decided_at timestamptz,
    decision_note text CHECK (char_length(decision_note) BETWEEN 1 AND 500),
    reverses_id uuid,
    created_by uuid NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (tenant_id, company_id, id),
    CONSTRAINT supplier_payments_number_key UNIQUE (tenant_id, company_id, number),
    CONSTRAINT supplier_payments_reverses_key UNIQUE (tenant_id, reverses_id),
    CONSTRAINT supplier_payments_signs CHECK (sign(amount) = sign(settled_amount) AND (sign(amount) = -1) = (reverses_id IS NOT NULL)),
    CONSTRAINT supplier_payments_one_currency CHECK (currency <> settled_currency OR amount = settled_amount),
    CONSTRAINT supplier_payments_decided CHECK ((status = 'submitted') = (decided_by IS NULL)),
    FOREIGN KEY (tenant_id, company_id, supplier_id) REFERENCES suppliers(tenant_id, company_id, id),
    FOREIGN KEY (tenant_id, company_id, bill_id) REFERENCES supplier_bills(tenant_id, company_id, id),
    FOREIGN KEY (tenant_id, company_id, account_id, currency) REFERENCES money_accounts(tenant_id, company_id, id, currency),
    FOREIGN KEY (tenant_id, company_id, reverses_id) REFERENCES supplier_payments(tenant_id, company_id, id),
    FOREIGN KEY (tenant_id, created_by) REFERENCES users(tenant_id, id),
    FOREIGN KEY (tenant_id, decided_by) REFERENCES users(tenant_id, id)
);
CREATE INDEX supplier_payments_list_idx ON supplier_payments (tenant_id, company_id, seq DESC);
CREATE INDEX supplier_payments_supplier_idx ON supplier_payments (tenant_id, supplier_id);
DO $$
DECLARE
    v_table text;
BEGIN
    FOREACH v_table IN ARRAY ARRAY['supplier_payments'] LOOP
        EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', v_table);
        EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', v_table);
        EXECUTE format('CREATE POLICY tenant_isolation_policy ON %I FOR ALL USING (tenant_id = nullif(current_setting(''app.current_tenant'', true), '''')::uuid) WITH CHECK (tenant_id = nullif(current_setting(''app.current_tenant'', true), '''')::uuid)', v_table);
    END LOOP;
END
$$;

CREATE FUNCTION supplier_payment_check() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF OLD.status <> 'submitted' OR NEW.status = 'submitted' OR (to_jsonb(NEW) - ARRAY['status', 'decided_by', 'decided_at', 'decision_note']) <> (to_jsonb(OLD) - ARRAY['status', 'decided_by', 'decided_at', 'decision_note']) THEN
        RAISE EXCEPTION 'the payment cannot be changed like this' USING ERRCODE = 'LD110';
    END IF;
    RETURN NEW;
END;
$$;
CREATE TRIGGER supplier_payments_check BEFORE UPDATE ON supplier_payments FOR EACH ROW EXECUTE FUNCTION supplier_payment_check();
CREATE TRIGGER supplier_payments_no_delete BEFORE DELETE ON supplier_payments FOR EACH ROW EXECUTE FUNCTION refuse_change();
CREATE TRIGGER supplier_payments_no_truncate BEFORE TRUNCATE ON supplier_payments FOR EACH STATEMENT EXECUTE FUNCTION refuse_change();

-- An approved payment stands in the account of the supplier, always in the same step.
CREATE FUNCTION supplier_payment_to_ledger() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    INSERT INTO supplier_ledger (tenant_id, company_id, supplier_id, currency, entry_kind, amount, entry_date, ref_type, ref_id, note, created_by)
    VALUES (NEW.tenant_id, NEW.company_id, NEW.supplier_id, NEW.settled_currency, 'payment', -NEW.settled_amount, NEW.payment_date, 'supplier_payment', NEW.id, concat_ws(' · ', NEW.number, NEW.reference), NEW.decided_by);
    RETURN NULL;
END;
$$;
CREATE TRIGGER supplier_payments_insert_ledger AFTER INSERT ON supplier_payments FOR EACH ROW WHEN (NEW.status = 'approved') EXECUTE FUNCTION supplier_payment_to_ledger();
CREATE TRIGGER supplier_payments_update_ledger AFTER UPDATE ON supplier_payments FOR EACH ROW WHEN (NEW.status = 'approved') EXECUTE FUNCTION supplier_payment_to_ledger();

CREATE FUNCTION ask_supplier_payment(p_tenant uuid, p_company uuid, p_id uuid, p_supplier uuid, p_bill uuid, p_account uuid, p_amount numeric, p_settled_currency text, p_settled numeric, p_date date, p_reference text, p_note text, p_actor uuid)
RETURNS uuid LANGUAGE plpgsql AS $$
DECLARE
    v_currency text;
BEGIN
    PERFORM lock_document(p_id);
    IF EXISTS (SELECT 1 FROM supplier_payments WHERE tenant_id = p_tenant AND id = p_id) THEN RETURN p_id; END IF;
    SELECT currency INTO v_currency FROM money_accounts WHERE tenant_id = p_tenant AND company_id = p_company AND id = p_account AND is_active FOR SHARE;
    IF v_currency IS NULL OR (v_currency = p_settled_currency AND p_amount <> p_settled) OR NOT EXISTS (SELECT 1 FROM suppliers WHERE tenant_id = p_tenant AND company_id = p_company AND id = p_supplier)
       OR (p_bill IS NOT NULL AND NOT EXISTS (SELECT 1 FROM supplier_bills WHERE tenant_id = p_tenant AND id = p_bill AND supplier_id = p_supplier AND currency = p_settled_currency AND reverses_id IS NULL)) THEN
        RAISE EXCEPTION 'account, supplier or bill cannot be used' USING ERRCODE = 'LD107';
    END IF;
    INSERT INTO supplier_payments (id, tenant_id, company_id, number, supplier_id, bill_id, account_id, currency, amount, settled_currency, settled_amount, payment_date, reference, note, created_by)
    VALUES (p_id, p_tenant, p_company, next_document_number(p_tenant, p_company, 'SP', extract(year FROM p_date)::int), p_supplier, p_bill, p_account, v_currency, p_amount, p_settled_currency, p_settled, p_date, p_reference, p_note, p_actor);
    RETURN p_id;
END;
$$;

-- False: decided like this already. NULL: no such payment.
CREATE FUNCTION decide_supplier_payment(p_tenant uuid, p_id uuid, p_status text, p_note text, p_actor uuid) RETURNS boolean LANGUAGE plpgsql AS $$
DECLARE
    v_payment supplier_payments;
BEGIN
    SELECT * INTO v_payment FROM supplier_payments WHERE tenant_id = p_tenant AND id = p_id FOR UPDATE;
    IF NOT FOUND THEN RETURN NULL; END IF;
    IF v_payment.status = p_status THEN RETURN false; END IF;
    IF p_status = 'approved' AND NOT EXISTS (SELECT 1 FROM money_accounts WHERE tenant_id = p_tenant AND id = v_payment.account_id AND is_active FOR SHARE) THEN RAISE EXCEPTION 'the account is out of use' USING ERRCODE = 'LD103'; END IF;
    UPDATE supplier_payments SET status = p_status, decided_by = p_actor, decided_at = now(), decision_note = p_note WHERE tenant_id = p_tenant AND id = p_id;
    RETURN true;
END;
$$;

CREATE FUNCTION reverse_supplier_payment(p_tenant uuid, p_id uuid, p_payment uuid, p_date date, p_reason text, p_actor uuid) RETURNS uuid LANGUAGE plpgsql AS $$
DECLARE
    v_old supplier_payments;
BEGIN
    PERFORM lock_document(p_payment);
    IF EXISTS (SELECT 1 FROM supplier_payments WHERE tenant_id = p_tenant AND id = p_id AND reverses_id = p_payment) THEN RETURN p_id; END IF;
    SELECT * INTO v_old FROM supplier_payments WHERE tenant_id = p_tenant AND id = p_payment;
    IF NOT FOUND THEN RETURN NULL; END IF;
    IF EXISTS (SELECT 1 FROM supplier_payments WHERE tenant_id = p_tenant AND reverses_id = p_payment) THEN RAISE EXCEPTION 'taken back before' USING ERRCODE = 'LD108'; END IF;
    IF v_old.status <> 'approved' THEN RAISE EXCEPTION 'not approved' USING ERRCODE = 'LD110'; END IF;
    IF v_old.reverses_id IS NOT NULL OR p_date < v_old.payment_date THEN RAISE EXCEPTION 'cannot be taken back' USING ERRCODE = 'LD107'; END IF;
    INSERT INTO supplier_payments (id, tenant_id, company_id, number, supplier_id, bill_id, account_id, currency, amount, settled_currency, settled_amount, payment_date, reference, note, status, decided_by, decided_at, reverses_id, created_by)
    VALUES (p_id, p_tenant, v_old.company_id, next_document_number(p_tenant, v_old.company_id, 'SP', extract(year FROM p_date)::int), v_old.supplier_id, v_old.bill_id, v_old.account_id, v_old.currency, -v_old.amount, v_old.settled_currency, -v_old.settled_amount,
            p_date, v_old.number, p_reason, 'approved', p_actor, now(), p_payment, p_actor);
    RETURN p_id;
END;
$$;

-- What is still open of every bill (and of an opening balance): payments and returns settle the oldest due first, because most payments are not for one bill. A bill that was taken back is not here; a payment that was taken back settles nothing.
CREATE FUNCTION supplier_open_items(p_tenant uuid, p_company uuid) RETURNS TABLE (supplier_id uuid, currency text, ref_id uuid, due_date date, amount numeric, remaining numeric) LANGUAGE sql STABLE AS $$
    WITH rows AS (
        SELECT l.supplier_id, l.currency, l.ref_id, l.seq, l.amount, l.amount > 0 AND l.entry_kind IN ('opening', 'bill', 'adjustment') AS asks, coalesce(b.due_date, l.entry_date) AS due_date
        FROM supplier_ledger l LEFT JOIN supplier_bills b ON l.ref_type = 'supplier_bill' AND b.tenant_id = l.tenant_id AND b.id = l.ref_id
        WHERE l.tenant_id = p_tenant AND l.company_id = p_company AND b.reverses_id IS NULL AND NOT EXISTS (SELECT 1 FROM supplier_bills r WHERE b.id IS NOT NULL AND r.tenant_id = l.tenant_id AND r.reverses_id = b.id)
    ), paid AS (SELECT supplier_id, currency, -sum(amount) AS total FROM rows WHERE NOT asks GROUP BY 1, 2),
    asked AS (SELECT r.*, sum(amount) OVER (PARTITION BY supplier_id, currency ORDER BY due_date, seq) - amount AS before FROM rows r WHERE asks)
    SELECT a.supplier_id, a.currency, a.ref_id, a.due_date, a.amount, a.amount - least(a.amount, greatest(0, coalesce(p.total, 0) - a.before)) FROM asked a LEFT JOIN paid p USING (supplier_id, currency);
$$;
