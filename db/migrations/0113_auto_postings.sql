-- Plan step 5.158 (docs/ERP-DESIGN.md, section 4): the automatic postings of money. They stay OFF until the accounting of a company is started (step 5.160); while they are off every trigger here ends
-- in its first lines and nothing of the work of today changes.
--   gl_postings : which row of the program made which journal entry. A row makes one entry, never two, whatever is sent twice.
-- The triggers run at the end of the transaction of the event, so the event and its entry are saved together or not at all. Entries are dated today (Baghdad).
-- An entry is written as [{"account", "currency", "amount", "partyKind", "partyId"}], amount above zero = debit, below zero = credit.
CREATE TABLE gl_postings (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id uuid NOT NULL REFERENCES tenants(id),
    company_id uuid NOT NULL,
    source text NOT NULL CHECK (char_length(source) BETWEEN 1 AND 40),
    source_id uuid NOT NULL,
    event text NOT NULL CHECK (char_length(event) BETWEEN 1 AND 40),
    entry_id uuid NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT gl_postings_once UNIQUE (tenant_id, source, source_id),
    FOREIGN KEY (tenant_id, company_id, entry_id) REFERENCES journal_entries(tenant_id, company_id, id)
);
CREATE INDEX gl_postings_entry_idx ON gl_postings (tenant_id, entry_id);
CREATE INDEX customer_ledger_payment_idx ON customer_ledger (tenant_id, payment_id) WHERE payment_id IS NOT NULL;
ALTER TABLE gl_postings ENABLE ROW LEVEL SECURITY;
ALTER TABLE gl_postings FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_policy ON gl_postings FOR ALL
    USING (tenant_id = nullif(current_setting('app.current_tenant', true), '')::uuid)
    WITH CHECK (tenant_id = nullif(current_setting('app.current_tenant', true), '')::uuid);
CREATE TRIGGER gl_postings_append_only BEFORE UPDATE OR DELETE ON gl_postings FOR EACH ROW EXECUTE FUNCTION refuse_change();
CREATE TRIGGER gl_postings_no_truncate BEFORE TRUNCATE ON gl_postings FOR EACH STATEMENT EXECUTE FUNCTION refuse_change();

-- As in 0103, with the rate as a parameter: a bill keeps the rate of its own day.
CREATE FUNCTION post_journal_at(p_tenant uuid, p_company uuid, p_kind text, p_date date, p_description text, p_reference text, p_actor uuid, p_draft uuid, p_rate numeric, p_lines jsonb) RETURNS uuid LANGUAGE plpgsql AS $$
DECLARE
    v_base text;
    v_count integer;
    v_debit numeric;
    v_credit numeric;
    v_id uuid;
BEGIN
    SELECT base_currency INTO STRICT v_base FROM companies WHERE tenant_id = p_tenant AND id = p_company;
    IF p_rate IS NULL AND EXISTS (SELECT 1 FROM jsonb_array_elements(p_lines) x WHERE x ->> 'currency' <> v_base) THEN RAISE EXCEPTION 'no exchange rate on or before %', p_date USING ERRCODE = 'LD104'; END IF;
    SELECT count(*), sum(debit), sum(credit) INTO v_count, v_debit, v_credit FROM journal_base_lines(v_base, p_rate, p_lines);
    IF v_count < 2 OR v_debit <> v_credit OR v_debit <= 0 THEN RAISE EXCEPTION 'debit % and credit % are not equal', v_debit, v_credit USING ERRCODE = 'LD102'; END IF;
    INSERT INTO journal_entries (tenant_id, company_id, number, kind, entry_date, description, reference, total, line_count, draft_id, created_by)
    VALUES (p_tenant, p_company, next_document_number(p_tenant, p_company, 'JV', extract(year FROM p_date)::int), p_kind, p_date, nullif(btrim(p_description), ''), nullif(btrim(p_reference), ''), v_debit, v_count, p_draft, p_actor)
    RETURNING id INTO v_id;
    INSERT INTO journal_lines (tenant_id, company_id, entry_id, line_no, account_id, debit, credit, currency, amount, rate, party_kind, party_id, note)
    SELECT p_tenant, p_company, v_id, l.line_no, l.account_id, l.debit, l.credit, l.currency, l.amount, l.rate, l.party_kind, l.party_id, l.note FROM journal_base_lines(v_base, p_rate, p_lines) l;
    RETURN v_id;
END;
$$;
CREATE OR REPLACE FUNCTION post_journal(p_tenant uuid, p_company uuid, p_kind text, p_date date, p_description text, p_reference text, p_actor uuid, p_draft uuid, p_lines jsonb) RETURNS uuid LANGUAGE sql AS $$
    SELECT post_journal_at(p_tenant, p_company, p_kind, p_date, p_description, p_reference, p_actor, p_draft, exchange_rate_on(p_tenant, p_company, p_date), p_lines);
$$;

CREATE FUNCTION baghdad_today() RETURNS date LANGUAGE sql STABLE AS $$ SELECT (now() AT TIME ZONE 'Asia/Baghdad')::date $$;

-- The company whose books take entries now, or null while the accounting is not started. The shared lock: starting the accounting waits for the events that are being saved, and they wait for it,
-- so every event is either in the opening entry or has its own.
CREATE FUNCTION open_books(p_tenant uuid) RETURNS uuid LANGUAGE plpgsql AS $$
DECLARE
    v_company uuid;
BEGIN
    PERFORM pg_advisory_xact_lock_shared(hashtextextended('books:' || p_tenant, 0));
    SELECT s.company_id INTO v_company FROM accounting_settings s JOIN companies c ON c.tenant_id = s.tenant_id AND c.id = s.company_id AND c.is_default WHERE s.tenant_id = p_tenant AND s.posting_enabled AND s.start_date <= baghdad_today();
    RETURN v_company;
END;
$$;

CREATE FUNCTION gl_part(p_account uuid, p_currency text, p_amount numeric, p_party_kind text DEFAULT NULL, p_party uuid DEFAULT NULL) RETURNS jsonb LANGUAGE sql IMMUTABLE AS $$
    SELECT jsonb_build_array(jsonb_build_object('account', p_account, 'currency', p_currency, 'amount', coalesce(p_amount, 0), 'partyKind', CASE WHEN p_party IS NOT NULL THEN p_party_kind END, 'partyId', p_party));
$$;

-- The first event of a new year opens its twelve months.
CREATE FUNCTION ensure_fiscal_year(p_tenant uuid, p_company uuid, p_day date) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
    IF EXISTS (SELECT 1 FROM fiscal_periods WHERE tenant_id = p_tenant AND company_id = p_company AND starts_on <= p_day AND ends_on >= p_day) THEN RETURN; END IF;
    INSERT INTO fiscal_periods (tenant_id, company_id, year, month, starts_on, ends_on)
    SELECT p_tenant, p_company, extract(year FROM p_day)::int, m, make_date(extract(year FROM p_day)::int, m, 1), (make_date(extract(year FROM p_day)::int, m, 1) + interval '1 month' - interval '1 day')::date FROM generate_series(1, 12) m
    ON CONFLICT (tenant_id, company_id, year, month) DO NOTHING;
END;
$$;

-- One automatic entry. What adds up to nothing is left out; null: this row has its entry already, or there is nothing to write.
CREATE FUNCTION post_auto(p_tenant uuid, p_company uuid, p_source text, p_source_id uuid, p_event text, p_reference text, p_actor uuid, p_rate numeric, p_parts jsonb) RETURNS uuid LANGUAGE plpgsql AS $$
DECLARE
    v_day date := baghdad_today();
    v_lines jsonb;
    v_entry uuid;
BEGIN
    IF EXISTS (SELECT 1 FROM gl_postings WHERE tenant_id = p_tenant AND source = p_source AND source_id = p_source_id) THEN RETURN NULL; END IF;
    SELECT jsonb_agg(jsonb_build_object('accountId', account, 'currency', currency, 'debit', greatest(amount, 0), 'credit', greatest(-amount, 0), 'partyKind', kind, 'partyId', party) ORDER BY amount < 0, n) INTO v_lines
    FROM (SELECT x.v ->> 'account' AS account, x.v ->> 'currency' AS currency, x.v ->> 'partyKind' AS kind, x.v ->> 'partyId' AS party, sum((x.v ->> 'amount')::numeric) AS amount, min(x.n) AS n
          FROM jsonb_array_elements(p_parts) WITH ORDINALITY x(v, n) GROUP BY 1, 2, 3, 4) g WHERE amount <> 0;
    IF v_lines IS NULL THEN RETURN NULL; END IF;
    PERFORM ensure_fiscal_year(p_tenant, p_company, v_day);
    v_entry := post_journal_at(p_tenant, p_company, 'auto', v_day, NULL, p_reference, p_actor, NULL, coalesce(p_rate, exchange_rate_on(p_tenant, p_company, v_day)), v_lines);
    INSERT INTO gl_postings (tenant_id, company_id, source, source_id, event, entry_id) VALUES (p_tenant, p_company, p_source, p_source_id, p_event, v_entry);
    RETURN v_entry;
END;
$$;

-- An order of a wholesaler is not our sale (decision 14): it has no entries, and the integrity report names it.
CREATE FUNCTION is_wholesale_order(p_tenant uuid, p_order uuid) RETURNS boolean LANGUAGE sql STABLE AS $$
    SELECT EXISTS (SELECT 1 FROM orders o JOIN warehouses w ON w.tenant_id = o.tenant_id AND w.id = o.warehouse_id WHERE o.tenant_id = p_tenant AND o.id = p_order AND w.kind = 'wholesaler');
$$;

-- The account a confirmed payment goes to. Without a chosen account the money stays with the person who took it, and the integrity report shows it.
CREATE FUNCTION payment_account(p_tenant uuid, p_company uuid, p_method text, p_currency text) RETURNS uuid LANGUAGE sql STABLE AS $$
    SELECT coalesce((SELECT a.gl_account_id FROM money_account_defaults d JOIN money_accounts a ON a.tenant_id = d.tenant_id AND a.id = d.account_id WHERE d.tenant_id = p_tenant AND d.company_id = p_company AND d.method = p_method AND d.currency = p_currency),
                    gl_system_account(p_tenant, p_company, 'cash_with_reps'));
$$;

-- Where the money of a payment stands now: what its entries put somewhere, else (a payment from before the start) where the opening entry has it.
CREATE FUNCTION payment_held_in(p_tenant uuid, p_company uuid, p_payment payments) RETURNS uuid LANGUAGE sql STABLE AS $$
    SELECT coalesce(
        (SELECT l.account_id FROM journal_lines l JOIN gl_postings g ON g.tenant_id = l.tenant_id AND g.entry_id = l.entry_id
         WHERE g.tenant_id = p_tenant AND l.account_id <> gl_system_account(p_tenant, p_company, 'receivable')
           AND ((g.source = 'payment_confirmed' AND g.source_id = p_payment.id) OR (g.source = 'customer_ledger' AND g.source_id IN (SELECT c.id FROM customer_ledger c WHERE c.tenant_id = p_tenant AND c.payment_id = p_payment.id)))
         GROUP BY l.account_id HAVING sum(CASE WHEN l.debit > 0 THEN l.amount ELSE -l.amount END) <> 0 LIMIT 1),
        CASE WHEN p_payment.confirmed_at IS NULL THEN gl_system_account(p_tenant, p_company, 'cash_with_reps') ELSE payment_account(p_tenant, p_company, p_payment.method, p_payment.currency) END);
$$;

-- Every row of a customer's account (invoice, payment, refund, return, correction) is one entry against "receivable", so the two always agree.
CREATE FUNCTION post_customer_ledger() RETURNS trigger LANGUAGE plpgsql AS $$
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
            SELECT NEW.entry_kind, CASE WHEN v_payment.confirmed_at IS NOT NULL AND v_payment.confirmed_at <= v_payment.created_at THEN payment_account(NEW.tenant_id, v_company, v_payment.method, v_payment.currency)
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
CREATE CONSTRAINT TRIGGER customer_ledger_post AFTER INSERT ON customer_ledger DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION post_customer_ledger();

-- The finance manager confirms a payment: the money moves from the person who took it to the cash box or bank.
CREATE FUNCTION post_payment_to_account(p_payment payments, p_company uuid) RETURNS void LANGUAGE plpgsql AS $$
DECLARE
    v_from uuid := gl_system_account(p_payment.tenant_id, p_company, 'cash_with_reps');
    v_to uuid := payment_account(p_payment.tenant_id, p_company, p_payment.method, p_payment.currency);
    v_amount numeric := CASE WHEN p_payment.direction = 'out' THEN -p_payment.amount ELSE p_payment.amount END;
BEGIN
    IF v_to = v_from THEN RETURN; END IF;   -- no account chosen: the money stays where it is
    PERFORM post_auto(p_payment.tenant_id, p_company, 'payment_confirmed', p_payment.id, 'payment_confirmed', 'P-' || lpad(p_payment.number::text, 6, '0'), p_payment.confirmed_by, NULL,
        gl_part(v_to, p_payment.currency, v_amount) || gl_part(v_from, p_payment.currency, -v_amount, 'user', p_payment.received_by));
END;
$$;
CREATE FUNCTION post_payment_confirmed() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    v_company uuid := open_books(NEW.tenant_id);
BEGIN
    IF v_company IS NOT NULL THEN PERFORM post_payment_to_account(NEW, v_company); END IF;
    RETURN NULL;
END;
$$;
CREATE CONSTRAINT TRIGGER payments_post_confirmed AFTER UPDATE ON payments DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN (OLD.status = 'collected' AND NEW.status = 'confirmed') EXECUTE FUNCTION post_payment_confirmed();

-- The goods reached the customer: what was only an invoice becomes a sale. The step of the order is written after everything else of the delivery, so all of it is there. 0114 adds the goods.
CREATE FUNCTION post_order_closed() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    v_company uuid := open_books(NEW.tenant_id);
    v_order orders;
BEGIN
    IF v_company IS NULL OR is_wholesale_order(NEW.tenant_id, NEW.order_id) THEN RETURN NULL; END IF;
    SELECT * INTO STRICT v_order FROM orders WHERE tenant_id = NEW.tenant_id AND id = NEW.order_id;
    PERFORM post_auto(NEW.tenant_id, v_company, 'order_closed', NEW.order_id, 'order_' || NEW.status, 'O-' || lpad(v_order.number::text, 6, '0'), NEW.actor_id, NULL, order_sale_parts(NEW.tenant_id, v_company, v_order, NEW.status));
    RETURN NULL;
END;
$$;
CREATE FUNCTION order_sale_parts(p_tenant uuid, p_company uuid, p_order orders, p_status text) RETURNS jsonb LANGUAGE sql STABLE AS $$
    SELECT CASE WHEN p_status <> 'delivered' THEN '[]'::jsonb ELSE gl_part(gl_system_account(p_tenant, p_company, 'undelivered_sales'), p_order.currency, s.total) || gl_part(gl_system_account(p_tenant, p_company, 'sales'), p_order.currency, -s.total, 'customer', p_order.customer_id) END
    FROM (SELECT sum(amount) AS total FROM customer_ledger WHERE tenant_id = p_tenant AND order_id = p_order.id AND payment_id IS NULL AND entry_kind IN ('invoice', 'adjustment')) s;
$$;
CREATE CONSTRAINT TRIGGER order_history_post AFTER INSERT ON order_status_history DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN (NEW.status IN ('delivered', 'delivery_failed')) EXECUTE FUNCTION post_order_closed();

-- An automatic entry is taken back by its document (a payment is voided, a receipt taken back), never by hand: else the books and the lists would no longer agree.
CREATE FUNCTION refuse_auto_reversal() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF EXISTS (SELECT 1 FROM gl_postings WHERE tenant_id = NEW.tenant_id AND entry_id = NEW.reverses_id) THEN RAISE EXCEPTION 'the entry belongs to a document' USING ERRCODE = 'LD105'; END IF;
    RETURN NEW;
END;
$$;
CREATE TRIGGER journal_entries_auto_reversal BEFORE INSERT ON journal_entries FOR EACH ROW WHEN (NEW.reverses_id IS NOT NULL) EXECUTE FUNCTION refuse_auto_reversal();
