-- Plan step 5.165 (docs/ERP-DESIGN.md, section 4): closing a month writes the dollar balances at the rate of its last day, and closing December moves the profit of the year to the retained earnings.
-- Both only in a company whose accounting is started. Closing again after a reopening writes only what changed since, so nothing has to be taken back. The statements themselves are only read.

-- One entry whose lines have a value in the base currency that is not amount x rate. p_lines: [{"accountId", "currency", "amount", "base"}]; base above zero = debit.
CREATE FUNCTION post_base_entry(p_tenant uuid, p_company uuid, p_kind text, p_date date, p_event text, p_actor uuid, p_rate numeric, p_lines jsonb) RETURNS uuid LANGUAGE plpgsql AS $$
DECLARE
    v_id uuid;
    v_total numeric;
    v_count integer;
BEGIN
    SELECT sum(greatest((x ->> 'base')::numeric, 0)), count(*) INTO v_total, v_count FROM jsonb_array_elements(p_lines) x;
    INSERT INTO journal_entries (tenant_id, company_id, number, kind, entry_date, total, line_count, created_by)
    VALUES (p_tenant, p_company, next_document_number(p_tenant, p_company, 'JV', extract(year FROM p_date)::int), p_kind, p_date, v_total, v_count, p_actor) RETURNING id INTO v_id;
    INSERT INTO journal_lines (tenant_id, company_id, entry_id, line_no, account_id, debit, credit, currency, amount, rate)
    SELECT p_tenant, p_company, v_id, x.n, (x.v ->> 'accountId')::uuid, greatest((x.v ->> 'base')::numeric, 0), greatest(-(x.v ->> 'base')::numeric, 0), x.v ->> 'currency',
           CASE WHEN x.v ->> 'currency' = 'IQD' THEN abs((x.v ->> 'base')::numeric) ELSE (x.v ->> 'amount')::numeric END, CASE WHEN x.v ->> 'currency' = 'IQD' THEN 1 ELSE p_rate END
    FROM jsonb_array_elements(p_lines) WITH ORDINALITY x(v, n);
    -- As the entry of a document: it is not taken back by hand.
    INSERT INTO gl_postings (tenant_id, company_id, source, source_id, event, entry_id) VALUES (p_tenant, p_company, 'fiscal_periods', v_id, p_event, v_id);
    RETURN v_id;
END;
$$;

-- What we have and owe in dollars at the end of a day: in the books, and at the rate of that day. An account without dollars left but with a rest in dinars is here too.
CREATE FUNCTION revaluation_lines(p_tenant uuid, p_company uuid, p_day date) RETURNS TABLE (account_id uuid, currency text, amount numeric, base numeric, difference numeric) LANGUAGE sql STABLE AS $$
    SELECT h.account_id, h.currency, h.amount, h.base, round(h.amount * exchange_rate_on(p_tenant, p_company, p_day), 3) - h.base
    FROM (SELECT l.account_id, l.currency, sum(CASE WHEN l.debit > 0 THEN l.amount ELSE -l.amount END) AS amount, sum(l.debit - l.credit) AS base
          FROM journal_lines l JOIN journal_entries e ON e.tenant_id = l.tenant_id AND e.id = l.entry_id JOIN gl_accounts a ON a.tenant_id = l.tenant_id AND a.id = l.account_id
          WHERE l.tenant_id = p_tenant AND l.company_id = p_company AND l.currency <> 'IQD' AND e.entry_date <= p_day AND a.type IN ('asset', 'liability') GROUP BY 1, 2) h
    WHERE h.amount <> 0 OR h.base <> 0;
$$;

-- What stands on the income and expense accounts at the end of a day (the years before are at nothing once they are closed).
CREATE FUNCTION result_lines(p_tenant uuid, p_company uuid, p_day date) RETURNS TABLE (account_id uuid, currency text, base numeric) LANGUAGE sql STABLE AS $$
    SELECT l.account_id, l.currency, sum(l.debit - l.credit) FROM journal_lines l JOIN journal_entries e ON e.tenant_id = l.tenant_id AND e.id = l.entry_id JOIN gl_accounts a ON a.tenant_id = l.tenant_id AND a.id = l.account_id
    WHERE l.tenant_id = p_tenant AND l.company_id = p_company AND e.entry_date <= p_day AND a.type IN ('income', 'expense') GROUP BY 1, 2 HAVING sum(l.debit - l.credit) <> 0;
$$;

CREATE FUNCTION close_books(p_tenant uuid, p_company uuid, p_period fiscal_periods, p_actor uuid) RETURNS void LANGUAGE plpgsql AS $$
DECLARE
    v_rate numeric := exchange_rate_on(p_tenant, p_company, p_period.ends_on);
    v_lines jsonb;
    v_sum numeric;
BEGIN
    IF NOT EXISTS (SELECT 1 FROM accounting_settings WHERE tenant_id = p_tenant AND company_id = p_company AND posting_enabled AND start_date <= p_period.ends_on) THEN RETURN; END IF;
    IF v_rate IS NULL AND EXISTS (SELECT 1 FROM revaluation_lines(p_tenant, p_company, p_period.ends_on)) THEN RAISE EXCEPTION 'no exchange rate on or before %', p_period.ends_on USING ERRCODE = 'LD104'; END IF;
    SELECT jsonb_agg(jsonb_build_object('accountId', r.account_id, 'currency', r.currency, 'amount', 0, 'base', r.difference) ORDER BY r.account_id), sum(r.difference) INTO v_lines, v_sum
    FROM revaluation_lines(p_tenant, p_company, p_period.ends_on) r WHERE r.difference <> 0;
    IF v_lines IS NOT NULL THEN
        IF v_sum <> 0 THEN v_lines := v_lines || jsonb_build_array(jsonb_build_object('accountId', gl_system_account(p_tenant, p_company, 'exchange_difference'), 'currency', 'IQD', 'base', -v_sum)); END IF;
        PERFORM post_base_entry(p_tenant, p_company, 'revaluation', p_period.ends_on, 'revaluation', p_actor, v_rate, v_lines);
    END IF;
    IF p_period.month < 12 THEN RETURN; END IF;
    SELECT jsonb_agg(jsonb_build_object('accountId', r.account_id, 'currency', r.currency, 'amount', 0, 'base', -r.base) ORDER BY r.account_id, r.currency), sum(r.base) INTO v_lines, v_sum FROM result_lines(p_tenant, p_company, p_period.ends_on) r;
    IF v_lines IS NULL THEN RETURN; END IF;
    IF v_sum <> 0 THEN v_lines := v_lines || jsonb_build_array(jsonb_build_object('accountId', gl_system_account(p_tenant, p_company, 'retained_earnings'), 'currency', 'IQD', 'base', v_sum)); END IF;
    PERFORM post_base_entry(p_tenant, p_company, 'closing', p_period.ends_on, 'year_closed', p_actor, coalesce(v_rate, 1), v_lines);
END;
$$;

-- As in 0104, with the entries of the closing written before the month is shut.
CREATE OR REPLACE FUNCTION set_period_status(p_tenant uuid, p_period uuid, p_status text, p_reason text, p_actor uuid) RETURNS boolean LANGUAGE plpgsql AS $$
DECLARE
    v_period fiscal_periods;
BEGIN
    SELECT * INTO v_period FROM fiscal_periods WHERE tenant_id = p_tenant AND id = p_period;
    IF NOT FOUND THEN RETURN NULL; END IF;
    PERFORM pg_advisory_xact_lock(hashtextextended('fiscal_periods:' || v_period.company_id, 0));
    -- Waits for the entries that are being written in this month: they hold the row with FOR SHARE.
    SELECT * INTO v_period FROM fiscal_periods WHERE tenant_id = p_tenant AND id = p_period FOR UPDATE;
    IF v_period.status = p_status THEN RETURN false; END IF;
    IF EXISTS (SELECT 1 FROM fiscal_periods o WHERE o.tenant_id = p_tenant AND o.company_id = v_period.company_id AND o.status <> p_status
               AND CASE WHEN p_status = 'closed' THEN o.starts_on < v_period.starts_on ELSE o.starts_on > v_period.starts_on END) THEN
        RAISE EXCEPTION 'months are closed in order and reopened from the last one' USING ERRCODE = 'LD106';
    END IF;
    IF p_status = 'closed' THEN PERFORM close_books(p_tenant, v_period.company_id, v_period, p_actor); END IF;
    UPDATE fiscal_periods SET status = p_status WHERE tenant_id = p_tenant AND id = p_period;
    INSERT INTO fiscal_period_events (tenant_id, company_id, period_id, action, reason, actor_id)
    VALUES (p_tenant, v_period.company_id, p_period, CASE WHEN p_status = 'closed' THEN 'closed' ELSE 'reopened' END, btrim(p_reason), p_actor);
    RETURN true;
END;
$$;

-- ---- Statements ----
-- Money from customers, to suppliers and so on: every entry that touches a box, a bank account or the money with the sales people, by what stands on its other side. The parts add up to the change of the money.
CREATE FUNCTION cash_flow_parts(p_tenant uuid, p_company uuid, p_from date, p_to date) RETURNS TABLE (part text, amount numeric) LANGUAGE sql STABLE AS $$
    WITH RECURSIVE cash AS (
        SELECT id FROM gl_accounts WHERE tenant_id = p_tenant AND company_id = p_company AND system_key IN ('cash', 'bank', 'cash_with_reps')
        UNION ALL SELECT c.id FROM gl_accounts c JOIN cash p ON c.parent_id = p.id WHERE c.tenant_id = p_tenant
    ), moved AS (
        SELECT DISTINCT e.id, e.kind FROM journal_entries e JOIN journal_lines l ON l.tenant_id = e.tenant_id AND l.entry_id = e.id
        WHERE e.tenant_id = p_tenant AND e.company_id = p_company AND e.entry_date BETWEEN p_from AND p_to AND l.account_id IN (SELECT id FROM cash)
    )
    SELECT CASE WHEN m.kind = 'opening' THEN 'opening' WHEN m.kind = 'revaluation' OR a.system_key = 'exchange_difference' THEN 'exchange'
                WHEN a.system_key IN ('receivable', 'undelivered_sales') OR a.type = 'income' THEN 'customers' WHEN a.system_key IN ('payable', 'received_not_billed') THEN 'suppliers'
                WHEN a.type = 'expense' THEN 'expenses' WHEN a.type = 'equity' OR (a.type = 'liability' AND a.system_key IS NULL) THEN 'financing' WHEN a.type = 'asset' AND a.system_key IS NULL THEN 'investing' ELSE 'other' END,
           sum(l.credit - l.debit)
    FROM moved m JOIN journal_lines l ON l.tenant_id = p_tenant AND l.entry_id = m.id JOIN gl_accounts a ON a.tenant_id = p_tenant AND a.id = l.account_id
    WHERE l.account_id NOT IN (SELECT id FROM cash) GROUP BY 1 HAVING sum(l.credit - l.debit) <> 0;
$$;

-- In dinars: the money itself, the account of the customers and so on at the end of a day.
CREATE FUNCTION cash_held(p_tenant uuid, p_company uuid, p_day date) RETURNS numeric LANGUAGE sql STABLE AS $$
    WITH RECURSIVE cash AS (
        SELECT id FROM gl_accounts WHERE tenant_id = p_tenant AND company_id = p_company AND system_key IN ('cash', 'bank', 'cash_with_reps')
        UNION ALL SELECT c.id FROM gl_accounts c JOIN cash p ON c.parent_id = p.id WHERE c.tenant_id = p_tenant
    )
    SELECT coalesce(sum(l.debit - l.credit), 0) FROM journal_lines l JOIN journal_entries e ON e.tenant_id = l.tenant_id AND e.id = l.entry_id WHERE l.tenant_id = p_tenant AND l.account_id IN (SELECT id FROM cash) AND e.entry_date <= p_day;
$$;

-- Income and expenses of a time without the closing of the year; income above zero, costs below. section: income, cost, expense, or other for the exchange difference.
CREATE FUNCTION profit_lines(p_tenant uuid, p_company uuid, p_from date, p_to date) RETURNS TABLE (account_id uuid, section text, amount numeric) LANGUAGE sql STABLE AS $$
    WITH RECURSIVE tree AS (
        SELECT id, CASE system_key WHEN 'income' THEN 'income' WHEN 'cost_of_sales' THEN 'cost' WHEN 'expenses' THEN 'expense' ELSE CASE type WHEN 'income' THEN 'income' ELSE 'expense' END END AS section
        FROM gl_accounts WHERE tenant_id = p_tenant AND company_id = p_company AND parent_id IS NULL AND type IN ('income', 'expense')
        UNION ALL SELECT c.id, CASE WHEN c.system_key = 'exchange_difference' THEN 'other' ELSE t.section END FROM gl_accounts c JOIN tree t ON c.parent_id = t.id WHERE c.tenant_id = p_tenant
    )
    SELECT t.id, t.section, sum(l.credit - l.debit) FROM tree t JOIN journal_lines l ON l.tenant_id = p_tenant AND l.account_id = t.id JOIN journal_entries e ON e.tenant_id = p_tenant AND e.id = l.entry_id
    WHERE e.entry_date BETWEEN p_from AND p_to AND e.kind <> 'closing' GROUP BY 1, 2 HAVING sum(l.credit - l.debit) <> 0;
$$;

-- Goods that went to customers in this time without a known purchase price: the profit is shown too high by their cost.
CREATE FUNCTION sold_without_cost(p_tenant uuid, p_company uuid, p_from date, p_to date) RETURNS bigint LANGUAGE sql STABLE AS $$
    SELECT count(DISTINCT m.product_id) FROM accounting_settings s JOIN stock_movements m ON m.tenant_id = s.tenant_id AND m.ref_type = 'order' JOIN warehouses w ON w.tenant_id = m.tenant_id AND w.id = m.warehouse_id AND w.kind = 'company'
    WHERE s.tenant_id = p_tenant AND s.company_id = p_company AND (m.created_at AT TIME ZONE 'Asia/Baghdad')::date BETWEEN greatest(p_from, s.start_date) AND p_to
      AND NOT EXISTS (SELECT 1 FROM stock_movement_values v WHERE v.tenant_id = m.tenant_id AND v.movement_id = m.id);
$$;
