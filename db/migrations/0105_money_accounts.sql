-- Plan step 5.150 (docs/ERP-DESIGN.md, section 3): where the company keeps its money. Only new tables; nothing that exists is changed.
--   money_accounts         : a cash box, a bank account or a wallet (FastPay, FIB), in one currency. Each has its own account in the chart, made here below "cash" or "bank".
--   money_account_defaults : the account that the money of a payment method in a currency goes to (used by the automatic postings, step 5.158).
--   money_transfers        : money moved between two of them, with its journal entry. Rows are only added; a mistake is moved back once by a second transfer.
-- A balance is not stored: it is the sum of the entries of the account, in its own currency. The opening balances come with the opening entry (step 5.160) or a voucher.
-- LD107: the document is not valid (accounts, amounts); LD108: it was reversed before; LD109: it is still used.
CREATE TABLE money_accounts (
    id uuid PRIMARY KEY,
    tenant_id uuid NOT NULL REFERENCES tenants(id),
    company_id uuid NOT NULL,
    kind text NOT NULL CHECK (kind IN ('cash', 'bank', 'wallet')),
    name text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 100),
    institution text CHECK (char_length(institution) BETWEEN 1 AND 100),
    account_number text CHECK (char_length(account_number) BETWEEN 1 AND 60),
    currency text NOT NULL CHECK (currency IN ('IQD', 'USD')),
    gl_account_id uuid NOT NULL,
    is_active boolean NOT NULL DEFAULT true,
    created_by uuid NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (tenant_id, company_id, id, currency),
    UNIQUE (tenant_id, company_id, id),
    UNIQUE (tenant_id, gl_account_id),
    FOREIGN KEY (tenant_id, company_id) REFERENCES companies(tenant_id, id),
    FOREIGN KEY (tenant_id, company_id, gl_account_id) REFERENCES gl_accounts(tenant_id, company_id, id),
    FOREIGN KEY (tenant_id, created_by) REFERENCES users(tenant_id, id)
);
CREATE UNIQUE INDEX money_accounts_name_key ON money_accounts (tenant_id, company_id, lower(btrim(name)));

CREATE TABLE money_account_defaults (
    tenant_id uuid NOT NULL REFERENCES tenants(id),
    company_id uuid NOT NULL,
    method text NOT NULL CHECK (method IN ('cash', 'fastpay', 'fib', 'other')),
    currency text NOT NULL CHECK (currency IN ('IQD', 'USD')),
    account_id uuid NOT NULL,
    PRIMARY KEY (tenant_id, company_id, method, currency),
    FOREIGN KEY (tenant_id, company_id, account_id, currency) REFERENCES money_accounts(tenant_id, company_id, id, currency)
);

CREATE TABLE money_transfers (
    id uuid PRIMARY KEY,
    seq bigint GENERATED ALWAYS AS IDENTITY,
    tenant_id uuid NOT NULL REFERENCES tenants(id),
    company_id uuid NOT NULL,
    number text NOT NULL,
    transfer_date date NOT NULL,
    from_account_id uuid NOT NULL,
    to_account_id uuid NOT NULL,
    amount_out numeric(18, 3) NOT NULL CHECK (amount_out > 0),
    amount_in numeric(18, 3) NOT NULL CHECK (amount_in > 0),
    note text CHECK (char_length(note) BETWEEN 1 AND 300),
    entry_id uuid NOT NULL,
    reverses_id uuid,
    created_by uuid NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (tenant_id, company_id, id),
    UNIQUE (tenant_id, company_id, number),
    CONSTRAINT money_transfers_reverses_key UNIQUE (tenant_id, reverses_id),
    CONSTRAINT money_transfers_two_accounts CHECK (from_account_id <> to_account_id),
    FOREIGN KEY (tenant_id, company_id, from_account_id) REFERENCES money_accounts(tenant_id, company_id, id),
    FOREIGN KEY (tenant_id, company_id, to_account_id) REFERENCES money_accounts(tenant_id, company_id, id),
    FOREIGN KEY (tenant_id, company_id, entry_id) REFERENCES journal_entries(tenant_id, company_id, id),
    FOREIGN KEY (tenant_id, company_id, reverses_id) REFERENCES money_transfers(tenant_id, company_id, id),
    FOREIGN KEY (tenant_id, created_by) REFERENCES users(tenant_id, id)
);
CREATE INDEX money_transfers_list_idx ON money_transfers (tenant_id, company_id, seq DESC);
CREATE TRIGGER money_transfers_append_only BEFORE UPDATE OR DELETE ON money_transfers FOR EACH ROW EXECUTE FUNCTION refuse_change();
CREATE TRIGGER money_transfers_no_truncate BEFORE TRUNCATE ON money_transfers FOR EACH STATEMENT EXECUTE FUNCTION refuse_change();

DO $$
DECLARE
    v_table text;
BEGIN
    FOREACH v_table IN ARRAY ARRAY['money_accounts', 'money_account_defaults', 'money_transfers'] LOOP
        EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', v_table);
        EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', v_table);
        EXECUTE format('CREATE POLICY tenant_isolation_policy ON %I FOR ALL USING (tenant_id = nullif(current_setting(''app.current_tenant'', true), '''')::uuid) WITH CHECK (tenant_id = nullif(current_setting(''app.current_tenant'', true), '''')::uuid)', v_table);
    END LOOP;
END
$$;

-- The account of the program with this key.
CREATE FUNCTION gl_system_account(p_tenant uuid, p_company uuid, p_key text) RETURNS uuid LANGUAGE sql STABLE AS $$
    SELECT id FROM gl_accounts WHERE tenant_id = p_tenant AND company_id = p_company AND system_key = p_key;
$$;

-- A document that is sent twice, also at the same moment, waits here and then finds the first one.
CREATE FUNCTION lock_document(p_id uuid) RETURNS void LANGUAGE sql AS $$
    SELECT pg_advisory_xact_lock(hashtextextended('document:' || p_id, 0));
$$;

-- False: it exists already (the same request again). Codes: cash 1101-1149, bank and wallet 1151-1189, then five digits.
CREATE FUNCTION create_money_account(p_tenant uuid, p_company uuid, p_id uuid, p_kind text, p_name text, p_institution text, p_number text, p_currency text, p_actor uuid) RETURNS boolean LANGUAGE plpgsql AS $$
DECLARE
    v_group gl_accounts;
    v_code text;
    v_account uuid;
BEGIN
    PERFORM lock_document(p_company);
    IF EXISTS (SELECT 1 FROM money_accounts WHERE tenant_id = p_tenant AND id = p_id) THEN RETURN false; END IF;
    SELECT * INTO STRICT v_group FROM gl_accounts WHERE tenant_id = p_tenant AND company_id = p_company AND system_key = CASE WHEN p_kind = 'cash' THEN 'cash' ELSE 'bank' END;
    SELECT c.code::text INTO v_code
    FROM (SELECT generate_series(1101, 1149) AS code, 'cash' AS g UNION ALL SELECT generate_series(11000, 11499), 'cash' UNION ALL SELECT generate_series(1151, 1189), 'bank' UNION ALL SELECT generate_series(11500, 11899), 'bank') c
    WHERE c.g = v_group.system_key AND NOT EXISTS (SELECT 1 FROM gl_accounts a WHERE a.tenant_id = p_tenant AND a.company_id = p_company AND a.code = c.code::text)
    ORDER BY c.code LIMIT 1;
    INSERT INTO gl_accounts (tenant_id, company_id, code, name, type, parent_id, currency, updated_by) VALUES (p_tenant, p_company, v_code, btrim(p_name), v_group.type, v_group.id, p_currency, p_actor) RETURNING id INTO v_account;
    INSERT INTO money_accounts (id, tenant_id, company_id, kind, name, institution, account_number, currency, gl_account_id, created_by)
    VALUES (p_id, p_tenant, p_company, p_kind, btrim(p_name), p_institution, p_number, p_currency, v_account, p_actor);
    RETURN true;
END;
$$;

-- What stands on a money account now, in its own currency.
CREATE FUNCTION money_balance(p_tenant uuid, p_gl_account uuid) RETURNS numeric LANGUAGE sql STABLE AS $$
    SELECT coalesce(sum(CASE WHEN debit > 0 THEN amount ELSE -amount END), 0) FROM journal_lines WHERE tenant_id = p_tenant AND account_id = p_gl_account;
$$;

-- An account is put out of use only when it is empty and no payment method points at it.
CREATE FUNCTION money_account_check() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF (NEW.id, NEW.tenant_id, NEW.company_id, NEW.kind, NEW.currency, NEW.gl_account_id) IS DISTINCT FROM (OLD.id, OLD.tenant_id, OLD.company_id, OLD.kind, OLD.currency, OLD.gl_account_id) THEN
        RAISE EXCEPTION 'the kind and the currency of an account do not change' USING ERRCODE = 'LD107';
    END IF;
    IF OLD.is_active AND NOT NEW.is_active AND (money_balance(NEW.tenant_id, NEW.gl_account_id) <> 0
        OR EXISTS (SELECT 1 FROM money_account_defaults d WHERE d.tenant_id = NEW.tenant_id AND d.account_id = NEW.id)) THEN
        RAISE EXCEPTION 'the account is not empty or a payment method uses it' USING ERRCODE = 'LD109';
    END IF;
    UPDATE gl_accounts SET name = btrim(NEW.name), is_active = NEW.is_active, updated_at = now() WHERE tenant_id = NEW.tenant_id AND id = NEW.gl_account_id;
    RETURN NEW;
END;
$$;
CREATE TRIGGER money_accounts_check BEFORE UPDATE ON money_accounts FOR EACH ROW EXECUTE FUNCTION money_account_check();

-- Money from one account to another. Between two currencies both amounts are typed; what they differ by at the rate of the day goes to "exchange difference".
CREATE FUNCTION post_money_transfer(p_tenant uuid, p_company uuid, p_id uuid, p_date date, p_from uuid, p_to uuid, p_out numeric, p_in numeric, p_note text, p_actor uuid) RETURNS uuid LANGUAGE plpgsql AS $$
DECLARE
    v_from money_accounts;
    v_to money_accounts;
    v_rate numeric;
    v_diff numeric := 0;
    v_lines jsonb;
    v_entry uuid;
BEGIN
    PERFORM lock_document(p_id);
    IF EXISTS (SELECT 1 FROM money_transfers WHERE tenant_id = p_tenant AND id = p_id) THEN RETURN p_id; END IF;
    PERFORM 1 FROM money_accounts WHERE tenant_id = p_tenant AND company_id = p_company AND id IN (p_from, p_to) ORDER BY id FOR SHARE;
    SELECT * INTO v_from FROM money_accounts WHERE tenant_id = p_tenant AND company_id = p_company AND id = p_from AND is_active;
    SELECT * INTO v_to FROM money_accounts WHERE tenant_id = p_tenant AND company_id = p_company AND id = p_to AND is_active;
    IF v_from.id IS NULL OR v_to.id IS NULL OR p_from = p_to OR p_out <= 0 OR p_in <= 0 OR (v_from.currency = v_to.currency AND p_out <> p_in) THEN
        RAISE EXCEPTION 'the transfer is not valid' USING ERRCODE = 'LD107';
    END IF;
    v_lines := jsonb_build_array(jsonb_build_object('accountId', v_to.gl_account_id, 'currency', v_to.currency, 'debit', p_in, 'credit', 0),
                                 jsonb_build_object('accountId', v_from.gl_account_id, 'currency', v_from.currency, 'debit', 0, 'credit', p_out));
    IF v_from.currency <> v_to.currency THEN
        v_rate := exchange_rate_on(p_tenant, p_company, p_date);
        IF v_rate IS NULL THEN RAISE EXCEPTION 'no exchange rate' USING ERRCODE = 'LD104'; END IF;
        v_diff := round(p_in * CASE WHEN v_to.currency = 'IQD' THEN 1 ELSE v_rate END, 3) - round(p_out * CASE WHEN v_from.currency = 'IQD' THEN 1 ELSE v_rate END, 3);
        IF v_diff <> 0 THEN
            v_lines := v_lines || jsonb_build_object('accountId', gl_system_account(p_tenant, p_company, 'exchange_difference'), 'currency', 'IQD', 'debit', greatest(-v_diff, 0), 'credit', greatest(v_diff, 0));
        END IF;
    END IF;
    v_entry := post_journal(p_tenant, p_company, 'auto', p_date, p_note, NULL, p_actor, NULL, v_lines);
    INSERT INTO money_transfers (id, tenant_id, company_id, number, transfer_date, from_account_id, to_account_id, amount_out, amount_in, note, entry_id, created_by)
    VALUES (p_id, p_tenant, p_company, next_document_number(p_tenant, p_company, 'TR', extract(year FROM p_date)::int), p_date, p_from, p_to, p_out, p_in, p_note, v_entry, p_actor);
    RETURN p_id;
END;
$$;

-- The money goes back, with the amounts and the rate of the first transfer.
CREATE FUNCTION reverse_money_transfer(p_tenant uuid, p_id uuid, p_transfer uuid, p_date date, p_reason text, p_actor uuid) RETURNS uuid LANGUAGE plpgsql AS $$
DECLARE
    v_old money_transfers;
    v_entry uuid;
BEGIN
    PERFORM lock_document(p_transfer);
    IF EXISTS (SELECT 1 FROM money_transfers WHERE tenant_id = p_tenant AND id = p_id AND reverses_id = p_transfer) THEN RETURN p_id; END IF;
    SELECT * INTO v_old FROM money_transfers WHERE tenant_id = p_tenant AND id = p_transfer;
    IF NOT FOUND THEN RETURN NULL; END IF;
    IF EXISTS (SELECT 1 FROM money_transfers WHERE tenant_id = p_tenant AND reverses_id = p_transfer) THEN RAISE EXCEPTION 'reversed before' USING ERRCODE = 'LD108'; END IF;
    IF v_old.reverses_id IS NOT NULL OR p_date < v_old.transfer_date
       OR (SELECT count(*) FROM money_accounts WHERE tenant_id = p_tenant AND id IN (v_old.from_account_id, v_old.to_account_id) AND is_active) <> 2 THEN RAISE EXCEPTION 'cannot be reversed' USING ERRCODE = 'LD107'; END IF;
    v_entry := reverse_journal(p_tenant, v_old.entry_id, p_date, p_reason, p_actor);
    INSERT INTO money_transfers (id, tenant_id, company_id, number, transfer_date, from_account_id, to_account_id, amount_out, amount_in, note, entry_id, reverses_id, created_by)
    VALUES (p_id, p_tenant, v_old.company_id, next_document_number(p_tenant, v_old.company_id, 'TR', extract(year FROM p_date)::int), p_date, v_old.to_account_id, v_old.from_account_id, v_old.amount_in, v_old.amount_out, p_reason, v_entry, p_transfer, p_actor);
    RETURN p_id;
END;
$$;
