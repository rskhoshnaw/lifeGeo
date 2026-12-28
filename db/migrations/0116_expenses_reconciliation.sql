-- Plan step 5.161 (docs/ERP-DESIGN.md, section 3): expenses paid from a box or bank, and the comparison of a money account with the statement of the bank. Only new tables.
--   expenses              : rent, fuel, salaries … each with its journal entry. Rows are only added; a mistake is taken back once by a second row.
--   bank_reconciliations  : on this day the bank (or the counted box) said this balance, and these lines of our books were on its statement. It is saved only when the two agree;
--                           what the bank took and we did not know is first written as an expense. Only the last one of an account can be cancelled, then its lines are open again.
-- Both work whether the automatic entries are on or not: they are documents of the accounting itself.
-- LD107: not valid; LD102: the statement and the lines do not agree; LD108: taken back before; LD109: not the last one.
CREATE TABLE expenses (
    id uuid PRIMARY KEY,
    seq bigint GENERATED ALWAYS AS IDENTITY,
    tenant_id uuid NOT NULL REFERENCES tenants(id),
    company_id uuid NOT NULL,
    number text NOT NULL,
    expense_date date NOT NULL,
    account_id uuid NOT NULL,
    money_account_id uuid NOT NULL,
    currency text NOT NULL,
    amount numeric(18, 3) NOT NULL CHECK (amount > 0),
    receipt_number text CHECK (char_length(receipt_number) BETWEEN 1 AND 80),
    note text CHECK (char_length(note) BETWEEN 1 AND 300),
    entry_id uuid NOT NULL,
    reverses_id uuid,
    created_by uuid NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (tenant_id, company_id, id),
    UNIQUE (tenant_id, company_id, number),
    UNIQUE (tenant_id, entry_id),
    CONSTRAINT expenses_reverses_key UNIQUE (tenant_id, reverses_id),
    FOREIGN KEY (tenant_id, company_id, account_id) REFERENCES gl_accounts(tenant_id, company_id, id),
    FOREIGN KEY (tenant_id, company_id, money_account_id, currency) REFERENCES money_accounts(tenant_id, company_id, id, currency),
    FOREIGN KEY (tenant_id, company_id, entry_id) REFERENCES journal_entries(tenant_id, company_id, id),
    FOREIGN KEY (tenant_id, company_id, reverses_id) REFERENCES expenses(tenant_id, company_id, id),
    FOREIGN KEY (tenant_id, created_by) REFERENCES users(tenant_id, id)
);
CREATE INDEX expenses_list_idx ON expenses (tenant_id, company_id, seq DESC);
CREATE TRIGGER expenses_append_only BEFORE UPDATE OR DELETE ON expenses FOR EACH ROW EXECUTE FUNCTION refuse_change();
CREATE TRIGGER expenses_no_truncate BEFORE TRUNCATE ON expenses FOR EACH STATEMENT EXECUTE FUNCTION refuse_change();
CREATE INDEX money_transfers_entry_idx ON money_transfers (tenant_id, entry_id);

CREATE TABLE bank_reconciliations (
    id uuid PRIMARY KEY,
    seq bigint GENERATED ALWAYS AS IDENTITY,
    tenant_id uuid NOT NULL REFERENCES tenants(id),
    company_id uuid NOT NULL,
    money_account_id uuid NOT NULL,
    statement_date date NOT NULL,
    statement_balance numeric(18, 3) NOT NULL,
    note text CHECK (char_length(note) BETWEEN 1 AND 300),
    created_by uuid NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    cancelled_by uuid,
    cancelled_at timestamptz,
    cancel_reason text CHECK (char_length(cancel_reason) BETWEEN 1 AND 300),
    UNIQUE (tenant_id, company_id, id),
    CONSTRAINT bank_reconciliations_cancelled CHECK ((cancelled_at IS NULL) = (cancelled_by IS NULL) AND (cancelled_at IS NULL) = (cancel_reason IS NULL)),
    FOREIGN KEY (tenant_id, company_id, money_account_id) REFERENCES money_accounts(tenant_id, company_id, id),
    FOREIGN KEY (tenant_id, created_by) REFERENCES users(tenant_id, id),
    FOREIGN KEY (tenant_id, cancelled_by) REFERENCES users(tenant_id, id)
);
CREATE INDEX bank_reconciliations_account_idx ON bank_reconciliations (tenant_id, money_account_id, seq DESC);
CREATE TABLE bank_reconciliation_lines (
    tenant_id uuid NOT NULL REFERENCES tenants(id),
    company_id uuid NOT NULL,
    reconciliation_id uuid NOT NULL,
    entry_id uuid NOT NULL,
    line_no integer NOT NULL,
    PRIMARY KEY (tenant_id, reconciliation_id, entry_id, line_no),
    FOREIGN KEY (tenant_id, company_id, reconciliation_id) REFERENCES bank_reconciliations(tenant_id, company_id, id),
    FOREIGN KEY (tenant_id, entry_id, line_no) REFERENCES journal_lines(tenant_id, entry_id, line_no)
);
CREATE INDEX bank_reconciliation_lines_line_idx ON bank_reconciliation_lines (tenant_id, entry_id, line_no);
CREATE TRIGGER bank_reconciliation_lines_append_only BEFORE UPDATE OR DELETE ON bank_reconciliation_lines FOR EACH ROW EXECUTE FUNCTION refuse_change();
CREATE TRIGGER bank_reconciliation_lines_no_truncate BEFORE TRUNCATE ON bank_reconciliation_lines FOR EACH STATEMENT EXECUTE FUNCTION refuse_change();
CREATE TRIGGER bank_reconciliations_no_delete BEFORE DELETE ON bank_reconciliations FOR EACH ROW EXECUTE FUNCTION refuse_change();
CREATE TRIGGER bank_reconciliations_no_truncate BEFORE TRUNCATE ON bank_reconciliations FOR EACH STATEMENT EXECUTE FUNCTION refuse_change();
-- The only change: it is cancelled once.
CREATE FUNCTION bank_reconciliation_check() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF OLD.cancelled_at IS NOT NULL OR NEW.cancelled_at IS NULL
       OR to_jsonb(NEW) - ARRAY['cancelled_by', 'cancelled_at', 'cancel_reason'] IS DISTINCT FROM to_jsonb(OLD) - ARRAY['cancelled_by', 'cancelled_at', 'cancel_reason'] THEN
        RAISE EXCEPTION 'a reconciliation is not changed' USING ERRCODE = '23001';
    END IF;
    RETURN NEW;
END;
$$;
CREATE TRIGGER bank_reconciliations_check BEFORE UPDATE ON bank_reconciliations FOR EACH ROW EXECUTE FUNCTION bank_reconciliation_check();

DO $$
DECLARE
    v_table text;
BEGIN
    FOREACH v_table IN ARRAY ARRAY['expenses', 'bank_reconciliations', 'bank_reconciliation_lines'] LOOP
        EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', v_table);
        EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', v_table);
        EXECUTE format('CREATE POLICY tenant_isolation_policy ON %I FOR ALL USING (tenant_id = nullif(current_setting(''app.current_tenant'', true), '''')::uuid) WITH CHECK (tenant_id = nullif(current_setting(''app.current_tenant'', true), '''')::uuid)', v_table);
    END LOOP;
END
$$;

CREATE FUNCTION post_expense(p_tenant uuid, p_company uuid, p_id uuid, p_date date, p_account uuid, p_money uuid, p_amount numeric, p_receipt text, p_note text, p_actor uuid) RETURNS uuid LANGUAGE plpgsql AS $$
DECLARE
    v_money money_accounts;
    v_entry uuid;
BEGIN
    PERFORM lock_document(p_id);
    IF EXISTS (SELECT 1 FROM expenses WHERE tenant_id = p_tenant AND id = p_id) THEN RETURN p_id; END IF;
    SELECT * INTO v_money FROM money_accounts WHERE tenant_id = p_tenant AND company_id = p_company AND id = p_money AND is_active FOR SHARE;
    IF v_money.id IS NULL OR NOT EXISTS (SELECT 1 FROM gl_accounts WHERE tenant_id = p_tenant AND company_id = p_company AND id = p_account AND type = 'expense' AND NOT is_group AND is_active AND manual_posting) THEN
        RAISE EXCEPTION 'the expense is not valid' USING ERRCODE = 'LD107';
    END IF;
    v_entry := post_journal(p_tenant, p_company, 'auto', p_date, p_note, p_receipt, p_actor, NULL,
        jsonb_build_array(jsonb_build_object('accountId', p_account, 'currency', v_money.currency, 'debit', p_amount, 'credit', 0), jsonb_build_object('accountId', v_money.gl_account_id, 'currency', v_money.currency, 'debit', 0, 'credit', p_amount)));
    INSERT INTO expenses (id, tenant_id, company_id, number, expense_date, account_id, money_account_id, currency, amount, receipt_number, note, entry_id, created_by)
    VALUES (p_id, p_tenant, p_company, next_document_number(p_tenant, p_company, 'EX', extract(year FROM p_date)::int), p_date, p_account, p_money, v_money.currency, p_amount, p_receipt, p_note, v_entry, p_actor);
    RETURN p_id;
END;
$$;

-- The money is back in the account; the numbers are those of the first row.
CREATE FUNCTION reverse_expense(p_tenant uuid, p_id uuid, p_expense uuid, p_date date, p_reason text, p_actor uuid) RETURNS uuid LANGUAGE plpgsql AS $$
DECLARE
    v_old expenses;
    v_entry uuid;
BEGIN
    PERFORM lock_document(p_expense);
    IF EXISTS (SELECT 1 FROM expenses WHERE tenant_id = p_tenant AND id = p_id AND reverses_id = p_expense) THEN RETURN p_id; END IF;
    SELECT * INTO v_old FROM expenses WHERE tenant_id = p_tenant AND id = p_expense;
    IF NOT FOUND THEN RETURN NULL; END IF;
    IF EXISTS (SELECT 1 FROM expenses WHERE tenant_id = p_tenant AND reverses_id = p_expense) THEN RAISE EXCEPTION 'reversed before' USING ERRCODE = 'LD108'; END IF;
    IF v_old.reverses_id IS NOT NULL OR p_date < v_old.expense_date OR NOT EXISTS (SELECT 1 FROM money_accounts WHERE tenant_id = p_tenant AND id = v_old.money_account_id AND is_active) THEN
        RAISE EXCEPTION 'cannot be reversed' USING ERRCODE = 'LD107';
    END IF;
    v_entry := reverse_journal(p_tenant, v_old.entry_id, p_date, p_reason, p_actor);
    INSERT INTO expenses (id, tenant_id, company_id, number, expense_date, account_id, money_account_id, currency, amount, receipt_number, note, entry_id, reverses_id, created_by)
    VALUES (p_id, p_tenant, v_old.company_id, next_document_number(p_tenant, v_old.company_id, 'EX', extract(year FROM p_date)::int), p_date, v_old.account_id, v_old.money_account_id, v_old.currency, v_old.amount, v_old.receipt_number, p_reason, v_entry, p_expense, p_actor);
    RETURN p_id;
END;
$$;

-- The lines of a money account up to a day that were on no statement yet; above zero = money that came in.
CREATE FUNCTION open_statement_lines(p_tenant uuid, p_money uuid, p_day date) RETURNS TABLE (entry_id uuid, line_no integer, entry_date date, amount numeric) LANGUAGE sql STABLE AS $$
    SELECT l.entry_id, l.line_no, e.entry_date, CASE WHEN l.debit > 0 THEN l.amount ELSE -l.amount END
    FROM money_accounts m JOIN journal_lines l ON l.tenant_id = m.tenant_id AND l.account_id = m.gl_account_id JOIN journal_entries e ON e.tenant_id = l.tenant_id AND e.id = l.entry_id
    WHERE m.tenant_id = p_tenant AND m.id = p_money AND e.entry_date <= p_day
      AND NOT EXISTS (SELECT 1 FROM bank_reconciliation_lines x JOIN bank_reconciliations r ON r.tenant_id = x.tenant_id AND r.id = x.reconciliation_id AND r.cancelled_at IS NULL WHERE x.tenant_id = p_tenant AND x.entry_id = l.entry_id AND x.line_no = l.line_no);
$$;
-- What the last statement ended with: the sum of all lines that were on a statement.
CREATE FUNCTION reconciled_balance(p_tenant uuid, p_money uuid) RETURNS numeric LANGUAGE sql STABLE AS $$
    SELECT coalesce((SELECT statement_balance FROM bank_reconciliations WHERE tenant_id = p_tenant AND money_account_id = p_money AND cancelled_at IS NULL ORDER BY seq DESC LIMIT 1), 0);
$$;

-- p_lines: [{"entryId", "lineNo"}].
CREATE FUNCTION post_reconciliation(p_tenant uuid, p_company uuid, p_id uuid, p_money uuid, p_day date, p_balance numeric, p_note text, p_lines jsonb, p_actor uuid) RETURNS uuid LANGUAGE plpgsql AS $$
DECLARE
    v_wanted bigint := jsonb_array_length(p_lines);
    v_found bigint;
    v_sum numeric;
BEGIN
    PERFORM lock_document(p_money);
    IF EXISTS (SELECT 1 FROM bank_reconciliations WHERE tenant_id = p_tenant AND id = p_id) THEN RETURN p_id; END IF;
    IF NOT EXISTS (SELECT 1 FROM money_accounts WHERE tenant_id = p_tenant AND company_id = p_company AND id = p_money)
       OR p_day < (SELECT max(statement_date) FROM bank_reconciliations WHERE tenant_id = p_tenant AND money_account_id = p_money AND cancelled_at IS NULL) THEN RAISE EXCEPTION 'the statement is not valid' USING ERRCODE = 'LD107'; END IF;
    SELECT count(*), coalesce(sum(o.amount), 0) INTO v_found, v_sum
    FROM (SELECT DISTINCT (x ->> 'entryId')::uuid AS entry_id, (x ->> 'lineNo')::int AS line_no FROM jsonb_array_elements(p_lines) x) w JOIN open_statement_lines(p_tenant, p_money, p_day) o USING (entry_id, line_no);
    IF v_found <> v_wanted THEN RAISE EXCEPTION 'a line is not open' USING ERRCODE = 'LD107'; END IF;
    IF reconciled_balance(p_tenant, p_money) + v_sum <> p_balance THEN RAISE EXCEPTION 'the statement says % and the lines %', p_balance, reconciled_balance(p_tenant, p_money) + v_sum USING ERRCODE = 'LD102'; END IF;
    INSERT INTO bank_reconciliations (id, tenant_id, company_id, money_account_id, statement_date, statement_balance, note, created_by) VALUES (p_id, p_tenant, p_company, p_money, p_day, p_balance, p_note, p_actor);
    INSERT INTO bank_reconciliation_lines (tenant_id, company_id, reconciliation_id, entry_id, line_no) SELECT p_tenant, p_company, p_id, (x ->> 'entryId')::uuid, (x ->> 'lineNo')::int FROM jsonb_array_elements(p_lines) x;
    RETURN p_id;
END;
$$;

CREATE FUNCTION cancel_reconciliation(p_tenant uuid, p_id uuid, p_reason text, p_actor uuid) RETURNS uuid LANGUAGE plpgsql AS $$
DECLARE
    v_old bank_reconciliations;
BEGIN
    SELECT * INTO v_old FROM bank_reconciliations WHERE tenant_id = p_tenant AND id = p_id;
    IF NOT FOUND THEN RETURN NULL; END IF;
    PERFORM lock_document(v_old.money_account_id);
    IF (SELECT cancelled_at FROM bank_reconciliations WHERE tenant_id = p_tenant AND id = p_id) IS NOT NULL THEN RAISE EXCEPTION 'cancelled before' USING ERRCODE = 'LD108'; END IF;
    IF EXISTS (SELECT 1 FROM bank_reconciliations WHERE tenant_id = p_tenant AND money_account_id = v_old.money_account_id AND seq > v_old.seq AND cancelled_at IS NULL) THEN RAISE EXCEPTION 'a later one stands on it' USING ERRCODE = 'LD109'; END IF;
    UPDATE bank_reconciliations SET cancelled_by = p_actor, cancelled_at = now(), cancel_reason = p_reason WHERE tenant_id = p_tenant AND id = p_id;
    RETURN p_id;
END;
$$;

-- What wrote an entry, for the lists of vouchers; null for a voucher by hand.
CREATE FUNCTION entry_event(p_tenant uuid, p_entry uuid) RETURNS text LANGUAGE sql STABLE AS $$
    SELECT coalesce((SELECT event FROM gl_postings WHERE tenant_id = p_tenant AND entry_id = p_entry LIMIT 1),
                    (SELECT CASE WHEN reverses_id IS NULL THEN 'expense' ELSE 'expense_taken_back' END FROM expenses WHERE tenant_id = p_tenant AND entry_id = p_entry),
                    (SELECT CASE WHEN reverses_id IS NULL THEN 'money_moved' ELSE 'money_moved_back' END FROM money_transfers WHERE tenant_id = p_tenant AND entry_id = p_entry LIMIT 1));
$$;
