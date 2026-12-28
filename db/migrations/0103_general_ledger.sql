-- Plan step 5.148 (docs/ERP-DESIGN.md, sections 3, 4 and 8): the general ledger. Only new tables; nothing that exists is changed except two functions of 0102 (one line more each).
--   gl_accounts       : the chart of accounts, a tree of groups; only an account that is not a group takes entries. The system accounts have a system_key and no name: the program shows their
--                       name in the user's language until the owner writes one. manual_posting = false: a control account (receivable, stock ...), which must always equal its own ledger, so a
--                       voucher written by hand cannot touch it.
--   document_counters : the last number of every kind of document in every year; it is taken in the transaction of the document, so no number is lost or used twice.
--   journal_drafts    : a voucher that is not a document yet: it can be changed and thrown away.
--   journal_entries, journal_lines : the posted documents. Rows are only added. A mistake is corrected by a reversal, once.
-- Money: debit and credit are in the base currency (IQD), numeric(18,3); amount and rate keep the original. Rounding: amount x rate to 3 decimals, half up; a difference below one dinar that comes
-- from the conversion is taken by the last line in a foreign currency.
-- The program knows these errors: LD101 no open period, LD102 not balanced, LD103 account cannot be used, LD104 no exchange rate, LD105 cannot be reversed.
CREATE TABLE gl_accounts (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id uuid NOT NULL REFERENCES tenants(id),
    company_id uuid NOT NULL,
    code text NOT NULL CHECK (code ~ '^[0-9]{3,10}$'),
    name text CHECK (char_length(btrim(name)) BETWEEN 1 AND 120),
    system_key text CHECK (system_key ~ '^[a-z_]{2,40}$'),
    type text NOT NULL CHECK (type IN ('asset', 'liability', 'equity', 'income', 'expense')),
    parent_id uuid,
    is_group boolean NOT NULL DEFAULT false,
    currency text CHECK (currency IN ('IQD', 'USD')),
    manual_posting boolean NOT NULL DEFAULT true,
    is_active boolean NOT NULL DEFAULT true,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    updated_by uuid,
    UNIQUE (tenant_id, company_id, id),
    CONSTRAINT gl_accounts_code_key UNIQUE (tenant_id, company_id, code),
    CONSTRAINT gl_accounts_named CHECK (name IS NOT NULL OR system_key IS NOT NULL),
    CONSTRAINT gl_accounts_system_active CHECK (is_active OR system_key IS NULL),
    FOREIGN KEY (tenant_id, company_id) REFERENCES companies(tenant_id, id),
    FOREIGN KEY (tenant_id, company_id, parent_id) REFERENCES gl_accounts(tenant_id, company_id, id),
    FOREIGN KEY (tenant_id, updated_by) REFERENCES users(tenant_id, id)
);
CREATE UNIQUE INDEX gl_accounts_system ON gl_accounts (tenant_id, company_id, system_key) WHERE system_key IS NOT NULL;

CREATE TABLE document_counters (
    tenant_id uuid NOT NULL REFERENCES tenants(id),
    company_id uuid NOT NULL,
    kind text NOT NULL CHECK (kind ~ '^[A-Z]{2,5}$'),
    year integer NOT NULL,
    last_number bigint NOT NULL CHECK (last_number > 0),
    PRIMARY KEY (tenant_id, company_id, kind, year),
    FOREIGN KEY (tenant_id, company_id) REFERENCES companies(tenant_id, id)
);

-- lines: [{"accountId", "currency", "debit", "credit", "note"}], amounts in the line's own currency. id is chosen by the client, so sending the same draft twice makes one.
CREATE TABLE journal_drafts (
    id uuid PRIMARY KEY,
    tenant_id uuid NOT NULL REFERENCES tenants(id),
    company_id uuid NOT NULL,
    entry_date date NOT NULL,
    description text CHECK (char_length(description) BETWEEN 1 AND 300),
    reference text CHECK (char_length(reference) BETWEEN 1 AND 80),
    lines jsonb NOT NULL CHECK (jsonb_typeof(lines) = 'array'),
    version integer NOT NULL DEFAULT 1,
    created_by uuid NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    FOREIGN KEY (tenant_id, company_id) REFERENCES companies(tenant_id, id),
    FOREIGN KEY (tenant_id, created_by) REFERENCES users(tenant_id, id)
);
CREATE INDEX journal_drafts_list_idx ON journal_drafts (tenant_id, company_id, entry_date DESC);

ALTER TABLE fiscal_periods ADD CONSTRAINT fiscal_periods_company_key UNIQUE (tenant_id, company_id, id);

-- total and line_count are written with the entry and compared with its lines at the end of the transaction: a line that comes later is refused like a line that is missing.
CREATE TABLE journal_entries (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    seq bigint GENERATED ALWAYS AS IDENTITY,
    tenant_id uuid NOT NULL REFERENCES tenants(id),
    company_id uuid NOT NULL,
    number text NOT NULL,
    kind text NOT NULL CHECK (kind IN ('manual', 'reversal', 'auto', 'opening', 'closing', 'revaluation')),
    entry_date date NOT NULL,
    period_id uuid NOT NULL,
    description text CHECK (char_length(description) BETWEEN 1 AND 300),
    reference text CHECK (char_length(reference) BETWEEN 1 AND 80),
    total numeric(18, 3) NOT NULL CHECK (total > 0),
    line_count integer NOT NULL CHECK (line_count >= 2),
    draft_id uuid,
    reverses_id uuid,
    created_by uuid,
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (tenant_id, company_id, id),
    CONSTRAINT journal_entries_number_key UNIQUE (tenant_id, company_id, number),
    CONSTRAINT journal_entries_draft_key UNIQUE (tenant_id, draft_id),
    CONSTRAINT journal_entries_reverses_key UNIQUE (tenant_id, reverses_id),
    CONSTRAINT journal_entries_reversal CHECK ((kind = 'reversal') = (reverses_id IS NOT NULL)),
    FOREIGN KEY (tenant_id, company_id) REFERENCES companies(tenant_id, id),
    FOREIGN KEY (tenant_id, company_id, period_id) REFERENCES fiscal_periods(tenant_id, company_id, id),
    FOREIGN KEY (tenant_id, company_id, reverses_id) REFERENCES journal_entries(tenant_id, company_id, id),
    FOREIGN KEY (tenant_id, created_by) REFERENCES users(tenant_id, id)
);
CREATE INDEX journal_entries_list_idx ON journal_entries (tenant_id, company_id, entry_date DESC, seq DESC);

CREATE TABLE journal_lines (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    tenant_id uuid NOT NULL REFERENCES tenants(id),
    company_id uuid NOT NULL,
    entry_id uuid NOT NULL,
    line_no integer NOT NULL CHECK (line_no > 0),
    account_id uuid NOT NULL,
    debit numeric(18, 3) NOT NULL DEFAULT 0 CHECK (debit >= 0),
    credit numeric(18, 3) NOT NULL DEFAULT 0 CHECK (credit >= 0),
    currency text NOT NULL CHECK (currency IN ('IQD', 'USD')),
    amount numeric(18, 3) NOT NULL CHECK (amount >= 0),
    rate numeric(24, 8) NOT NULL CHECK (rate > 0),
    party_kind text CHECK (party_kind IN ('customer', 'supplier', 'user')),
    party_id uuid,
    note text CHECK (char_length(note) BETWEEN 1 AND 300),
    UNIQUE (tenant_id, entry_id, line_no),
    CONSTRAINT journal_lines_one_side CHECK ((debit > 0) <> (credit > 0)),
    CONSTRAINT journal_lines_party CHECK ((party_kind IS NULL) = (party_id IS NULL)),
    FOREIGN KEY (tenant_id, company_id, entry_id) REFERENCES journal_entries(tenant_id, company_id, id),
    FOREIGN KEY (tenant_id, company_id, account_id) REFERENCES gl_accounts(tenant_id, company_id, id)
);
CREATE INDEX journal_lines_account_idx ON journal_lines (tenant_id, account_id, entry_id);

ALTER TABLE gl_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE gl_accounts FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_policy ON gl_accounts FOR ALL
    USING (tenant_id = nullif(current_setting('app.current_tenant', true), '')::uuid)
    WITH CHECK (tenant_id = nullif(current_setting('app.current_tenant', true), '')::uuid);
ALTER TABLE document_counters ENABLE ROW LEVEL SECURITY;
ALTER TABLE document_counters FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_policy ON document_counters FOR ALL
    USING (tenant_id = nullif(current_setting('app.current_tenant', true), '')::uuid)
    WITH CHECK (tenant_id = nullif(current_setting('app.current_tenant', true), '')::uuid);
ALTER TABLE journal_drafts ENABLE ROW LEVEL SECURITY;
ALTER TABLE journal_drafts FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_policy ON journal_drafts FOR ALL
    USING (tenant_id = nullif(current_setting('app.current_tenant', true), '')::uuid)
    WITH CHECK (tenant_id = nullif(current_setting('app.current_tenant', true), '')::uuid);
ALTER TABLE journal_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE journal_entries FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_policy ON journal_entries FOR ALL
    USING (tenant_id = nullif(current_setting('app.current_tenant', true), '')::uuid)
    WITH CHECK (tenant_id = nullif(current_setting('app.current_tenant', true), '')::uuid);
ALTER TABLE journal_lines ENABLE ROW LEVEL SECURITY;
ALTER TABLE journal_lines FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_policy ON journal_lines FOR ALL
    USING (tenant_id = nullif(current_setting('app.current_tenant', true), '')::uuid)
    WITH CHECK (tenant_id = nullif(current_setting('app.current_tenant', true), '')::uuid);

-- ---- What the database itself refuses ----
CREATE TRIGGER journal_entries_append_only BEFORE UPDATE OR DELETE ON journal_entries FOR EACH ROW EXECUTE FUNCTION refuse_change();
CREATE TRIGGER journal_lines_append_only BEFORE UPDATE OR DELETE ON journal_lines FOR EACH ROW EXECUTE FUNCTION refuse_change();
CREATE TRIGGER journal_entries_no_truncate BEFORE TRUNCATE ON journal_entries FOR EACH STATEMENT EXECUTE FUNCTION refuse_change();
CREATE TRIGGER journal_lines_no_truncate BEFORE TRUNCATE ON journal_lines FOR EACH STATEMENT EXECUTE FUNCTION refuse_change();

-- The place of an account in the books never changes: only its name and whether it is used. A group stays while something below it is used.
CREATE FUNCTION gl_account_check() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    v_parent gl_accounts;
BEGIN
    IF TG_OP = 'UPDATE' THEN
        IF (NEW.tenant_id, NEW.company_id, NEW.code, NEW.system_key, NEW.type, NEW.parent_id, NEW.is_group, NEW.currency, NEW.manual_posting)
           IS DISTINCT FROM (OLD.tenant_id, OLD.company_id, OLD.code, OLD.system_key, OLD.type, OLD.parent_id, OLD.is_group, OLD.currency, OLD.manual_posting) THEN
            RAISE EXCEPTION 'only the name and the state of an account can change' USING ERRCODE = 'LD103';
        END IF;
        IF NOT NEW.is_active AND OLD.is_active AND EXISTS (SELECT 1 FROM gl_accounts c WHERE c.tenant_id = NEW.tenant_id AND c.parent_id = NEW.id AND c.is_active) THEN
            RAISE EXCEPTION 'a group with active accounts stays active' USING ERRCODE = 'LD103';
        END IF;
    END IF;
    IF NEW.parent_id IS NOT NULL AND NEW.is_active THEN
        SELECT * INTO v_parent FROM gl_accounts WHERE tenant_id = NEW.tenant_id AND id = NEW.parent_id FOR SHARE;
        IF NOT FOUND OR NOT v_parent.is_group OR NOT v_parent.is_active OR v_parent.type <> NEW.type THEN
            RAISE EXCEPTION 'the account above must be an active group of the same type' USING ERRCODE = 'LD103';
        END IF;
    END IF;
    RETURN NEW;
END;
$$;
CREATE TRIGGER gl_accounts_check BEFORE INSERT OR UPDATE ON gl_accounts FOR EACH ROW EXECUTE FUNCTION gl_account_check();

-- The month of an entry is found here and must be open. FOR SHARE: closing a month waits for the entries that are being written in it.
CREATE FUNCTION journal_entry_check() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    v_period fiscal_periods;
BEGIN
    SELECT * INTO v_period FROM fiscal_periods
    WHERE tenant_id = NEW.tenant_id AND company_id = NEW.company_id AND year = extract(year FROM NEW.entry_date)::int AND month = extract(month FROM NEW.entry_date)::int FOR SHARE;
    IF NOT FOUND OR v_period.status <> 'open' THEN
        RAISE EXCEPTION 'no open period for %', NEW.entry_date USING ERRCODE = 'LD101';
    END IF;
    NEW.period_id := v_period.id;
    RETURN NEW;
END;
$$;
CREATE TRIGGER journal_entries_check BEFORE INSERT ON journal_entries FOR EACH ROW EXECUTE FUNCTION journal_entry_check();

CREATE FUNCTION journal_line_check() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM gl_accounts a WHERE a.tenant_id = NEW.tenant_id AND a.company_id = NEW.company_id AND a.id = NEW.account_id AND NOT a.is_group
                   AND (a.currency IS NULL OR a.currency = NEW.currency)) THEN
        RAISE EXCEPTION 'the account takes no entry in this currency' USING ERRCODE = 'LD103';
    END IF;
    RETURN NEW;
END;
$$;
CREATE TRIGGER journal_lines_check BEFORE INSERT ON journal_lines FOR EACH ROW EXECUTE FUNCTION journal_line_check();

-- At the end of the transaction: the lines are the ones the entry was written with, and debit = credit.
CREATE FUNCTION journal_balance_check() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    v_entry uuid := CASE WHEN TG_TABLE_NAME = 'journal_entries' THEN (to_jsonb(NEW) ->> 'id')::uuid ELSE (to_jsonb(NEW) ->> 'entry_id')::uuid END;
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM journal_entries e
        CROSS JOIN LATERAL (SELECT count(*) AS n, sum(l.debit) AS debit, sum(l.credit) AS credit FROM journal_lines l WHERE l.tenant_id = e.tenant_id AND l.entry_id = e.id) s
        WHERE e.tenant_id = NEW.tenant_id AND e.id = v_entry AND s.n = e.line_count AND s.debit = e.total AND s.credit = e.total) THEN
        RAISE EXCEPTION 'journal entry % is not balanced', v_entry USING ERRCODE = 'LD102';
    END IF;
    RETURN NULL;
END;
$$;
CREATE CONSTRAINT TRIGGER journal_entries_balanced AFTER INSERT ON journal_entries DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION journal_balance_check();
CREATE CONSTRAINT TRIGGER journal_lines_balanced AFTER INSERT ON journal_lines DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION journal_balance_check();

-- ---- Writing a document ----
-- PO-2026-00001: from 1 in every year. The row stays locked until the end of the transaction, so this is the last thing a document does before its own insert.
CREATE FUNCTION next_document_number(p_tenant uuid, p_company uuid, p_kind text, p_year integer) RETURNS text LANGUAGE plpgsql AS $$
DECLARE
    v_number bigint;
BEGIN
    INSERT INTO document_counters AS c (tenant_id, company_id, kind, year, last_number) VALUES (p_tenant, p_company, p_kind, p_year, 1)
    ON CONFLICT (tenant_id, company_id, kind, year) DO UPDATE SET last_number = c.last_number + 1
    RETURNING last_number INTO v_number;
    RETURN p_kind || '-' || p_year || '-' || lpad(v_number::text, greatest(5, length(v_number::text)), '0');
END;
$$;

-- The lines of a document in the base currency. The rounding difference of the conversion (below one dinar) goes to the last line in a foreign currency.
CREATE FUNCTION journal_base_lines(p_base text, p_rate numeric, p_lines jsonb)
RETURNS TABLE (line_no integer, account_id uuid, debit numeric, credit numeric, currency text, amount numeric, rate numeric, party_kind text, party_id uuid, note text) LANGUAGE sql STABLE AS $$
    WITH l AS (
        SELECT x.n::int AS n, (x.v ->> 'accountId')::uuid AS account_id, x.v ->> 'currency' AS currency, coalesce((x.v ->> 'debit')::numeric, 0) AS d, coalesce((x.v ->> 'credit')::numeric, 0) AS c,
               x.v ->> 'partyKind' AS party_kind, (x.v ->> 'partyId')::uuid AS party_id, nullif(btrim(x.v ->> 'note'), '') AS note,
               CASE WHEN x.v ->> 'currency' = p_base THEN 1 ELSE p_rate END AS rate
        FROM jsonb_array_elements(p_lines) WITH ORDINALITY AS x(v, n)
    ), b AS (
        SELECT l.*, round(l.d * l.rate, 3) AS bd, round(l.c * l.rate, 3) AS bc FROM l
    ), s AS (
        SELECT sum(b.bd) - sum(b.bc) AS diff, max(b.n) FILTER (WHERE b.currency <> p_base) AS last_foreign FROM b
    )
    SELECT b.n, b.account_id,
           CASE WHEN b.n = s.last_foreign AND abs(s.diff) < 1 AND b.bd > 0 THEN b.bd - s.diff ELSE b.bd END,
           CASE WHEN b.n = s.last_foreign AND abs(s.diff) < 1 AND b.bd = 0 THEN b.bc + s.diff ELSE b.bc END,
           b.currency, b.d + b.c, b.rate, b.party_kind, b.party_id, b.note
    FROM b CROSS JOIN s ORDER BY b.n;
$$;

-- One journal entry with its lines: [{"accountId", "currency", "debit", "credit", "note", "partyKind", "partyId"}], amounts in the line's own currency, converted with the rate of the day.
CREATE FUNCTION post_journal(p_tenant uuid, p_company uuid, p_kind text, p_date date, p_description text, p_reference text, p_actor uuid, p_draft uuid, p_lines jsonb) RETURNS uuid LANGUAGE plpgsql AS $$
DECLARE
    v_base text;
    v_rate numeric;
    v_count integer;
    v_debit numeric;
    v_credit numeric;
    v_id uuid;
BEGIN
    SELECT base_currency INTO STRICT v_base FROM companies WHERE tenant_id = p_tenant AND id = p_company;
    IF EXISTS (SELECT 1 FROM jsonb_array_elements(p_lines) x WHERE x ->> 'currency' <> v_base) THEN
        v_rate := exchange_rate_on(p_tenant, p_company, p_date);
        IF v_rate IS NULL THEN RAISE EXCEPTION 'no exchange rate on or before %', p_date USING ERRCODE = 'LD104'; END IF;
    END IF;
    SELECT count(*), sum(debit), sum(credit) INTO v_count, v_debit, v_credit FROM journal_base_lines(v_base, v_rate, p_lines);
    IF v_count < 2 OR v_debit <> v_credit OR v_debit <= 0 THEN RAISE EXCEPTION 'debit % and credit % are not equal', v_debit, v_credit USING ERRCODE = 'LD102'; END IF;

    INSERT INTO journal_entries (tenant_id, company_id, number, kind, entry_date, description, reference, total, line_count, draft_id, created_by)
    VALUES (p_tenant, p_company, next_document_number(p_tenant, p_company, 'JV', extract(year FROM p_date)::int), p_kind, p_date, nullif(btrim(p_description), ''), nullif(btrim(p_reference), ''), v_debit, v_count, p_draft, p_actor)
    RETURNING id INTO v_id;
    INSERT INTO journal_lines (tenant_id, company_id, entry_id, line_no, account_id, debit, credit, currency, amount, rate, party_kind, party_id, note)
    SELECT p_tenant, p_company, v_id, l.line_no, l.account_id, l.debit, l.credit, l.currency, l.amount, l.rate, l.party_kind, l.party_id, l.note FROM journal_base_lines(v_base, v_rate, p_lines) l;
    RETURN v_id;
END;
$$;

-- The same entry with debit and credit exchanged, the base amounts exactly as they were posted. An entry is reversed once, and a reversal is not reversed.
CREATE FUNCTION reverse_journal(p_tenant uuid, p_entry uuid, p_date date, p_reason text, p_actor uuid) RETURNS uuid LANGUAGE plpgsql AS $$
DECLARE
    v_old journal_entries;
    v_id uuid;
BEGIN
    SELECT * INTO v_old FROM journal_entries WHERE tenant_id = p_tenant AND id = p_entry;
    IF NOT FOUND OR v_old.kind = 'reversal' OR p_date < v_old.entry_date THEN RAISE EXCEPTION 'the entry cannot be reversed on %', p_date USING ERRCODE = 'LD105'; END IF;
    INSERT INTO journal_entries (tenant_id, company_id, number, kind, entry_date, description, reference, total, line_count, reverses_id, created_by)
    VALUES (p_tenant, v_old.company_id, next_document_number(p_tenant, v_old.company_id, 'JV', extract(year FROM p_date)::int), 'reversal', p_date, nullif(btrim(p_reason), ''), v_old.number, v_old.total, v_old.line_count, v_old.id, p_actor)
    RETURNING id INTO v_id;
    INSERT INTO journal_lines (tenant_id, company_id, entry_id, line_no, account_id, debit, credit, currency, amount, rate, party_kind, party_id, note)
    SELECT p_tenant, l.company_id, v_id, l.line_no, l.account_id, l.credit, l.debit, l.currency, l.amount, l.rate, l.party_kind, l.party_id, l.note
    FROM journal_lines l WHERE l.tenant_id = p_tenant AND l.entry_id = p_entry ORDER BY l.line_no;
    RETURN v_id;
END;
$$;

-- ---- The chart every company starts with (codes: docs/ERP-DESIGN.md, section 4) ----
CREATE FUNCTION seed_gl_accounts(p_tenant uuid, p_company uuid) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
    INSERT INTO gl_accounts (tenant_id, company_id, code, system_key, type, is_group)
    SELECT p_tenant, p_company, g.code, g.key, g.type, true
    FROM (VALUES ('1000', 'assets', 'asset'), ('2000', 'liabilities', 'liability'), ('3000', 'equity', 'equity'), ('4000', 'income', 'income'), ('5000', 'cost_of_sales', 'expense'), ('6000', 'expenses', 'expense')) g(code, key, type)
    ON CONFLICT DO NOTHING;
    INSERT INTO gl_accounts (tenant_id, company_id, code, system_key, type, parent_id, is_group, manual_posting)
    SELECT p_tenant, p_company, a.code, a.key, p.type, p.id, a.is_group, a.manual
    FROM (VALUES
        ('1100', 'cash', 'assets', true, true), ('1150', 'bank', 'assets', true, true), ('1190', 'cash_with_reps', 'assets', false, false), ('1200', 'receivable', 'assets', false, false),
        ('1300', 'inventory', 'assets', false, false), ('1310', 'stock_in_transit', 'assets', false, false), ('1320', 'stock_with_driver', 'assets', false, false),
        ('2100', 'payable', 'liabilities', false, false), ('2200', 'received_not_billed', 'liabilities', false, false), ('2300', 'undelivered_sales', 'liabilities', false, false), ('2400', 'tax_payable', 'liabilities', false, true),
        ('3100', 'capital', 'equity', false, true), ('3200', 'retained_earnings', 'equity', false, true),
        ('4100', 'sales', 'income', false, true), ('4200', 'sales_returns', 'income', false, true),
        ('5100', 'cost_of_goods', 'cost_of_sales', false, true), ('5120', 'bonus_cost', 'cost_of_sales', false, true), ('5200', 'stock_loss', 'cost_of_sales', false, true),
        ('5300', 'purchase_variance', 'cost_of_sales', false, true), ('5400', 'exchange_difference', 'cost_of_sales', false, true),
        ('6100', 'salaries', 'expenses', false, true), ('6200', 'rent', 'expenses', false, true), ('6300', 'transport', 'expenses', false, true), ('6400', 'marketing', 'expenses', false, true), ('6900', 'other_expenses', 'expenses', false, true)
    ) a(code, key, parent, is_group, manual)
    JOIN gl_accounts p ON p.tenant_id = p_tenant AND p.company_id = p_company AND p.system_key = a.parent
    ON CONFLICT DO NOTHING;
END;
$$;

-- As in 0102, and the company gets its chart of accounts.
CREATE OR REPLACE FUNCTION default_company(p_tenant uuid) RETURNS uuid LANGUAGE plpgsql AS $$
DECLARE
    v_id uuid;
BEGIN
    SELECT id INTO v_id FROM companies WHERE tenant_id = p_tenant AND is_default;
    IF v_id IS NULL THEN
        INSERT INTO companies (tenant_id, legal_name, is_default)
        SELECT t.id, left(coalesce(nullif(btrim(t.name), ''), t.code), 200), true FROM tenants t WHERE t.id = p_tenant
        ON CONFLICT (tenant_id) WHERE is_default DO NOTHING;
        SELECT id INTO v_id FROM companies WHERE tenant_id = p_tenant AND is_default;
        INSERT INTO accounting_settings (tenant_id, company_id) VALUES (p_tenant, v_id) ON CONFLICT DO NOTHING;
        PERFORM seed_gl_accounts(p_tenant, v_id);
    END IF;
    RETURN v_id;
END;
$$;

-- As in 0102, and finance.post: writing, posting and reversing vouchers.
CREATE OR REPLACE FUNCTION seed_erp_permissions(p_tenant uuid) RETURNS void LANGUAGE sql AS $$
    INSERT INTO role_permissions (tenant_id, role_id, permission_key)
    SELECT p_tenant, r.id, g.permission_key
    FROM (VALUES ('FinanceManager', 'finance.read'), ('FinanceManager', 'finance.manage'), ('FinanceManager', 'finance.post'), ('CompanyManager', 'finance.read')) AS g(role_name, permission_key)
    JOIN roles r ON r.tenant_id = p_tenant AND r.name = g.role_name
    ON CONFLICT DO NOTHING;
$$;

-- The companies that exist already: their chart and the new permission only (what an owner took away since 0102 does not come back).
DO $$
DECLARE
    t record;
BEGIN
    FOR t IN SELECT id FROM tenants LOOP
        PERFORM set_config('app.current_tenant', t.id::text, true);
        PERFORM seed_gl_accounts(t.id, default_company(t.id));
        INSERT INTO role_permissions (tenant_id, role_id, permission_key)
        SELECT t.id, r.id, 'finance.post' FROM roles r WHERE r.tenant_id = t.id AND r.name = 'FinanceManager' ON CONFLICT DO NOTHING;
    END LOOP;
    PERFORM set_config('app.current_tenant', '', true);
END
$$;
