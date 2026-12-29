-- Plan step 5.160 (docs/ERP-DESIGN.md, sections 5 and 8): the day the accounting starts, and the report that compares the books with the lists of the program.
--   books_targets()    : what every account that only the program writes must hold, counted from the lists of the program. The opening entry brings the books there; the report compares them later.
--   opening_problems() : what has to be put right first (blocking) and what the owner should know.
--   start_accounting() : one opening entry and the switch on, in one transaction. Work that is being saved at that moment is either in the opening entry or gets its own entry, never both.
--   stop_accounting()  : for an emergency; nothing is posted until it is started again, and the next opening entry brings in what happened meanwhile.
CREATE TABLE accounting_starts (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    tenant_id uuid NOT NULL REFERENCES tenants(id),
    company_id uuid NOT NULL,
    action text NOT NULL CHECK (action IN ('started', 'stopped')),
    entry_id uuid,
    reason text CHECK (char_length(reason) BETWEEN 1 AND 300),
    actor_id uuid NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT accounting_starts_reason CHECK (action = 'started' OR reason IS NOT NULL),
    FOREIGN KEY (tenant_id, company_id) REFERENCES companies(tenant_id, id),
    FOREIGN KEY (tenant_id, company_id, entry_id) REFERENCES journal_entries(tenant_id, company_id, id),
    FOREIGN KEY (tenant_id, actor_id) REFERENCES users(tenant_id, id)
);
CREATE INDEX accounting_starts_company_idx ON accounting_starts (tenant_id, company_id, id DESC);
ALTER TABLE accounting_starts ENABLE ROW LEVEL SECURITY;
ALTER TABLE accounting_starts FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_policy ON accounting_starts FOR ALL
    USING (tenant_id = nullif(current_setting('app.current_tenant', true), '')::uuid)
    WITH CHECK (tenant_id = nullif(current_setting('app.current_tenant', true), '')::uuid);
CREATE TRIGGER accounting_starts_append_only BEFORE UPDATE OR DELETE ON accounting_starts FOR EACH ROW EXECUTE FUNCTION refuse_change();
CREATE TRIGGER accounting_starts_no_truncate BEFORE TRUNCATE ON accounting_starts FOR EACH STATEMENT EXECUTE FUNCTION refuse_change();

-- Payments that are confirmed but still stand with the person who took them, because their method had no account at that moment.
CREATE FUNCTION waiting_payments(p_tenant uuid, p_company uuid) RETURNS SETOF payments LANGUAGE sql STABLE AS $$
    SELECT p.* FROM payments p
    WHERE p.tenant_id = p_tenant AND p.status = 'confirmed' AND NOT EXISTS (SELECT 1 FROM gl_postings g WHERE g.tenant_id = p_tenant AND g.source = 'payment_confirmed' AND g.source_id = p.id)
      AND EXISTS (SELECT 1 FROM customer_ledger c JOIN gl_postings g ON g.tenant_id = c.tenant_id AND g.source = 'customer_ledger' AND g.source_id = c.id JOIN journal_lines l ON l.tenant_id = g.tenant_id AND l.entry_id = g.entry_id
                  WHERE c.tenant_id = p_tenant AND c.payment_id = p.id AND l.account_id = gl_system_account(p_tenant, p_company, 'cash_with_reps'));
$$;
-- They go to the box or bank as soon as one is chosen.
CREATE FUNCTION post_waiting_payments() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    v_company uuid := open_books(NEW.tenant_id);
    v_payment payments;
BEGIN
    IF v_company IS NULL THEN RETURN NULL; END IF;
    FOR v_payment IN SELECT * FROM waiting_payments(NEW.tenant_id, v_company) w WHERE w.method = NEW.method AND w.currency = NEW.currency ORDER BY w.number LOOP
        PERFORM post_payment_to_account(v_payment, v_company);
    END LOOP;
    RETURN NULL;
END;
$$;
CREATE CONSTRAINT TRIGGER money_account_defaults_post AFTER INSERT OR UPDATE ON money_account_defaults DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION post_waiting_payments();

CREATE FUNCTION books_targets(p_tenant uuid, p_company uuid) RETURNS TABLE (system_key text, currency text, amount numeric) LANGUAGE sql STABLE AS $$
    SELECT 'receivable', l.currency, sum(l.amount) FROM customer_ledger l LEFT JOIN orders o ON o.tenant_id = l.tenant_id AND o.id = l.order_id LEFT JOIN warehouses w ON w.tenant_id = o.tenant_id AND w.id = o.warehouse_id
    WHERE l.tenant_id = p_tenant AND (l.payment_id IS NOT NULL OR w.kind IS DISTINCT FROM 'wholesaler') GROUP BY 2
    UNION ALL
    SELECT 'undelivered_sales', l.currency, -sum(l.amount) FROM customer_ledger l JOIN orders o ON o.tenant_id = l.tenant_id AND o.id = l.order_id JOIN warehouses w ON w.tenant_id = o.tenant_id AND w.id = o.warehouse_id AND w.kind = 'company'
    WHERE l.tenant_id = p_tenant AND l.payment_id IS NULL AND l.entry_kind IN ('invoice', 'adjustment') AND o.status NOT IN ('delivered', 'delivery_failed') GROUP BY 2
    UNION ALL
    SELECT 'payable', s.currency, -sum(s.amount) FROM supplier_ledger s WHERE s.tenant_id = p_tenant AND s.company_id = p_company GROUP BY 2
    UNION ALL
    SELECT 'cash_with_reps', p.currency, sum(CASE WHEN p.direction = 'out' THEN -p.amount ELSE p.amount END)
    FROM (SELECT currency, direction, amount FROM payments WHERE tenant_id = p_tenant AND status = 'collected' UNION ALL SELECT w.currency, w.direction, w.amount FROM waiting_payments(p_tenant, p_company) w) p GROUP BY 2
    UNION ALL
    SELECT 'inventory', 'IQD', coalesce(sum(c.value), 0) FROM product_costs c WHERE c.tenant_id = p_tenant AND c.company_id = p_company
    UNION ALL
    SELECT 'stock_with_driver', 'IQD', coalesce(-sum(v.value), 0) FROM orders o JOIN stock_movements m ON m.tenant_id = o.tenant_id AND m.ref_id = o.id AND m.ref_type = 'order' JOIN stock_movement_values v ON v.tenant_id = m.tenant_id AND v.movement_id = m.id
    WHERE o.tenant_id = p_tenant AND o.status IN ('handed_over', 'picked_up', 'on_the_way')
    UNION ALL
    SELECT 'stock_in_transit', 'IQD', coalesce(-sum(v.value), 0) FROM stock_transfers t JOIN stock_movements m ON m.tenant_id = t.tenant_id AND m.ref_id = t.id AND m.ref_type = 'transfer' JOIN stock_movement_values v ON v.tenant_id = m.tenant_id AND v.movement_id = m.id
    WHERE t.tenant_id = p_tenant AND t.status = 'sent'
    UNION ALL
    SELECT 'received_not_billed', 'IQD', coalesce(-sum(round(billable_quantity(i.tenant_id, i.id) * i.unit_cost, 3)), 0) FROM goods_receipt_items i JOIN goods_receipts r ON r.tenant_id = i.tenant_id AND r.id = i.receipt_id
    WHERE r.tenant_id = p_tenant AND r.company_id = p_company AND r.reverses_id IS NULL AND NOT EXISTS (SELECT 1 FROM goods_receipts x WHERE x.tenant_id = p_tenant AND x.reverses_id = r.id);
$$;

-- What the books hold now, by account and currency; base: in the currency of the books.
CREATE FUNCTION books_held(p_tenant uuid, p_company uuid) RETURNS TABLE (account_id uuid, currency text, amount numeric, base numeric) LANGUAGE sql STABLE AS $$
    SELECT l.account_id, l.currency, sum(CASE WHEN l.debit > 0 THEN l.amount ELSE -l.amount END), sum(l.debit - l.credit) FROM journal_lines l WHERE l.tenant_id = p_tenant AND l.company_id = p_company GROUP BY 1, 2;
$$;

-- p_money: [{"accountId", "balance"}], what was counted in the boxes and read from the bank. An account that is left out stays as the books have it.
CREATE FUNCTION opening_lines(p_tenant uuid, p_company uuid, p_money jsonb) RETURNS TABLE (account_id uuid, currency text, amount numeric) LANGUAGE sql STABLE AS $$
    WITH wanted AS (
        SELECT gl_system_account(p_tenant, p_company, t.system_key) AS account_id, t.currency, t.amount FROM books_targets(p_tenant, p_company) t
        UNION ALL SELECT a.gl_account_id, a.currency, (m ->> 'balance')::numeric FROM jsonb_array_elements(p_money) m JOIN money_accounts a ON a.tenant_id = p_tenant AND a.company_id = p_company AND a.id = (m ->> 'accountId')::uuid
    )
    SELECT coalesce(w.account_id, h.account_id), coalesce(w.currency, h.currency), coalesce(w.amount, 0) - coalesce(h.amount, 0)
    FROM wanted w FULL JOIN (SELECT * FROM books_held(p_tenant, p_company) x WHERE x.account_id IN (SELECT gl_system_account(p_tenant, p_company, k) FROM unnest(ARRAY['receivable', 'undelivered_sales', 'payable', 'cash_with_reps', 'inventory', 'stock_with_driver', 'stock_in_transit', 'received_not_billed']) k)
                                      OR x.account_id IN (SELECT w2.account_id FROM wanted w2)) h ON h.account_id = w.account_id AND h.currency = w.currency
    WHERE coalesce(w.amount, 0) <> coalesce(h.amount, 0);
$$;

CREATE FUNCTION opening_problems(p_tenant uuid, p_company uuid, p_money jsonb) RETURNS TABLE (key text, blocking boolean, count bigint, detail text) LANGUAGE sql STABLE AS $$
    SELECT 'started', true, 1::bigint, start_date::text FROM accounting_settings WHERE tenant_id = p_tenant AND company_id = p_company AND posting_enabled
    UNION ALL SELECT 'no_rate', true, 1, NULL WHERE exchange_rate_on(p_tenant, p_company, baghdad_today()) IS NULL
    UNION ALL SELECT 'month_closed', true, 1, NULL FROM fiscal_periods WHERE tenant_id = p_tenant AND company_id = p_company AND starts_on <= baghdad_today() AND ends_on >= baghdad_today() AND status <> 'open'
    UNION ALL SELECT 'no_account_for_method', true, count(*), string_agg(x.method || ' ' || x.currency, ', ' ORDER BY x.method, x.currency) FROM (SELECT DISTINCT p.method, p.currency FROM payments p WHERE p.tenant_id = p_tenant AND p.created_at > now() - interval '180 days') x
        WHERE NOT EXISTS (SELECT 1 FROM money_account_defaults d WHERE d.tenant_id = p_tenant AND d.company_id = p_company AND d.method = x.method AND d.currency = x.currency) HAVING count(*) > 0
    UNION ALL SELECT 'old_rate', false, baghdad_today() - max(rate_date), max(rate_date)::text FROM exchange_rates WHERE tenant_id = p_tenant AND company_id = p_company AND rate_date <= baghdad_today() HAVING max(rate_date) < baghdad_today() - 3
    UNION ALL SELECT 'no_cost', false, count(*), NULL FROM product_costs WHERE tenant_id = p_tenant AND company_id = p_company AND average IS NULL AND quantity > 0 HAVING count(*) > 0
    UNION ALL SELECT 'not_first_day', false, 1, NULL WHERE extract(day FROM baghdad_today()) <> 1
    UNION ALL SELECT 'money_not_counted', false, count(*), string_agg(a.name, ', ' ORDER BY a.name) FROM money_accounts a WHERE a.tenant_id = p_tenant AND a.company_id = p_company AND a.is_active
        AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(p_money) m WHERE (m ->> 'accountId')::uuid = a.id) HAVING count(*) > 0;
$$;

-- The entry of the opening, or null when there is nothing to write (a company without any balance).
CREATE FUNCTION start_accounting(p_tenant uuid, p_company uuid, p_money jsonb, p_actor uuid) RETURNS uuid LANGUAGE plpgsql AS $$
DECLARE
    v_day date := baghdad_today();
    v_rate numeric;
    v_lines jsonb;
    v_rest numeric;
    v_entry uuid;
BEGIN
    PERFORM pg_advisory_xact_lock(hashtextextended('books:' || p_tenant, 0));   -- waits for the work that is being saved
    IF EXISTS (SELECT 1 FROM opening_problems(p_tenant, p_company, p_money) WHERE key = 'started') THEN RAISE EXCEPTION 'the accounting is started' USING ERRCODE = 'LD110'; END IF;
    IF EXISTS (SELECT 1 FROM opening_problems(p_tenant, p_company, p_money) WHERE blocking) THEN RAISE EXCEPTION 'something has to be put right first' USING ERRCODE = 'LD107'; END IF;
    IF EXISTS (SELECT 1 FROM jsonb_array_elements(p_money) m WHERE NOT EXISTS (SELECT 1 FROM money_accounts a WHERE a.tenant_id = p_tenant AND a.company_id = p_company AND a.is_active AND a.id = (m ->> 'accountId')::uuid)) THEN
        RAISE EXCEPTION 'no such account' USING ERRCODE = 'LD107';
    END IF;
    PERFORM ensure_fiscal_year(p_tenant, p_company, v_day);
    v_rate := exchange_rate_on(p_tenant, p_company, v_day);
    SELECT jsonb_agg(jsonb_build_object('accountId', l.account_id, 'currency', l.currency, 'debit', greatest(l.amount, 0), 'credit', greatest(-l.amount, 0)) ORDER BY a.code, l.currency),
           sum(sign(l.amount) * CASE WHEN l.currency = 'IQD' THEN abs(l.amount) ELSE round(abs(l.amount) * v_rate, 3) END)
    INTO v_lines, v_rest FROM opening_lines(p_tenant, p_company, p_money) l JOIN gl_accounts a ON a.tenant_id = p_tenant AND a.id = l.account_id;
    IF v_lines IS NOT NULL THEN
        IF v_rest <> 0 THEN v_lines := v_lines || jsonb_build_array(jsonb_build_object('accountId', gl_system_account(p_tenant, p_company, 'capital'), 'currency', 'IQD', 'debit', greatest(-v_rest, 0), 'credit', greatest(v_rest, 0))); END IF;
        v_entry := post_journal_at(p_tenant, p_company, 'opening', v_day, NULL, NULL, p_actor, NULL, v_rate, v_lines);
    END IF;
    UPDATE accounting_settings SET posting_enabled = true, start_date = v_day WHERE tenant_id = p_tenant AND company_id = p_company;
    INSERT INTO accounting_starts (tenant_id, company_id, action, entry_id, actor_id) VALUES (p_tenant, p_company, 'started', v_entry, p_actor);
    RETURN v_entry;
END;
$$;

CREATE FUNCTION stop_accounting(p_tenant uuid, p_company uuid, p_reason text, p_actor uuid) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
    PERFORM pg_advisory_xact_lock(hashtextextended('books:' || p_tenant, 0));
    UPDATE accounting_settings SET posting_enabled = false WHERE tenant_id = p_tenant AND company_id = p_company AND posting_enabled;
    IF NOT FOUND THEN RAISE EXCEPTION 'the accounting is not started' USING ERRCODE = 'LD110'; END IF;
    INSERT INTO accounting_starts (tenant_id, company_id, action, reason, actor_id) VALUES (p_tenant, p_company, 'stopped', p_reason, p_actor);
END;
$$;

-- Books against lists. A difference of up to one dinar comes from rounding a bill that was sent in parts.
CREATE FUNCTION books_compared(p_tenant uuid, p_company uuid) RETURNS TABLE (system_key text, currency text, program numeric, books numeric) LANGUAGE sql STABLE AS $$
    SELECT coalesce(t.system_key, h.system_key), coalesce(t.currency, h.currency), coalesce(t.amount, 0), coalesce(h.amount, 0)
    FROM books_targets(p_tenant, p_company) t
    FULL JOIN (SELECT a.system_key, b.currency, b.amount FROM books_held(p_tenant, p_company) b JOIN gl_accounts a ON a.tenant_id = p_tenant AND a.id = b.account_id
               WHERE a.system_key IN ('receivable', 'undelivered_sales', 'payable', 'cash_with_reps', 'inventory', 'stock_with_driver', 'stock_in_transit', 'received_not_billed')) h
      ON h.system_key = t.system_key AND h.currency = t.currency
    WHERE t.system_key IS NOT NULL OR h.amount <> 0;
$$;
-- Things that are right in the books but want a look.
CREATE FUNCTION books_notes(p_tenant uuid, p_company uuid) RETURNS TABLE (key text, currency text, count bigint, amount numeric) LANGUAGE sql STABLE AS $$
    SELECT 'wholesale_orders', l.currency, count(DISTINCT o.id), sum(l.amount) FROM customer_ledger l JOIN orders o ON o.tenant_id = l.tenant_id AND o.id = l.order_id JOIN warehouses w ON w.tenant_id = o.tenant_id AND w.id = o.warehouse_id AND w.kind = 'wholesaler'
    WHERE l.tenant_id = p_tenant AND l.payment_id IS NULL GROUP BY 2 HAVING sum(l.amount) <> 0
    UNION ALL SELECT 'payments_without_account', w.currency, count(*), sum(CASE WHEN w.direction = 'out' THEN -w.amount ELSE w.amount END) FROM waiting_payments(p_tenant, p_company) w GROUP BY 2
    UNION ALL SELECT 'goods_without_cost', NULL, count(*), NULL FROM product_costs WHERE tenant_id = p_tenant AND company_id = p_company AND average IS NULL AND quantity > 0 HAVING count(*) > 0
    UNION ALL SELECT 'count_surplus', 'IQD', count(*), sum(v.value) FROM stock_movements m JOIN stock_movement_values v ON v.tenant_id = m.tenant_id AND v.movement_id = m.id JOIN accounting_settings s ON s.tenant_id = p_tenant AND s.company_id = p_company AND s.posting_enabled
        WHERE m.tenant_id = p_tenant AND m.kind IN ('count', 'adjust') AND v.value > 0 AND m.created_at >= s.start_date::timestamp AT TIME ZONE 'Asia/Baghdad' HAVING count(*) > 0
    UNION ALL SELECT 'stock_not_equal', NULL, count(*), NULL FROM product_costs c WHERE c.tenant_id = p_tenant AND c.company_id = p_company AND c.quantity <> (SELECT coalesce(sum(b.quantity), 0) FROM stock_batches b JOIN warehouses w ON w.tenant_id = b.tenant_id AND w.id = b.warehouse_id
        WHERE b.tenant_id = p_tenant AND b.product_id = c.product_id AND w.kind = 'company') HAVING count(*) > 0
    UNION ALL SELECT 'unbalanced_entries', NULL, count(*), NULL FROM (SELECT 1 FROM journal_lines WHERE tenant_id = p_tenant AND company_id = p_company GROUP BY entry_id HAVING sum(debit) <> sum(credit)) x HAVING count(*) > 0
    UNION ALL SELECT 'old_rate', NULL, baghdad_today() - max(rate_date), NULL FROM exchange_rates WHERE tenant_id = p_tenant AND company_id = p_company AND rate_date <= baghdad_today() HAVING max(rate_date) < baghdad_today() - 3;
$$;

-- What was owed to a supplier (or paid to him before) when the books began: the balance as it should stand. A correction adds only the difference, so nothing written is changed.
CREATE FUNCTION set_supplier_opening(p_tenant uuid, p_company uuid, p_supplier uuid, p_currency text, p_amount numeric, p_actor uuid) RETURNS numeric LANGUAGE plpgsql AS $$
DECLARE
    v_change numeric;
BEGIN
    PERFORM 1 FROM suppliers WHERE tenant_id = p_tenant AND company_id = p_company AND id = p_supplier FOR UPDATE;
    IF NOT FOUND THEN RETURN NULL; END IF;
    v_change := p_amount - coalesce((SELECT sum(amount) FROM supplier_ledger WHERE tenant_id = p_tenant AND supplier_id = p_supplier AND currency = p_currency AND entry_kind = 'opening'), 0);
    IF v_change <> 0 THEN
        INSERT INTO supplier_ledger (tenant_id, company_id, supplier_id, currency, entry_kind, amount, entry_date, ref_type, ref_id, created_by)
        VALUES (p_tenant, p_company, p_supplier, p_currency, 'opening', v_change, baghdad_today(), 'supplier_opening', gen_random_uuid(), p_actor);
    END IF;
    RETURN v_change;
END;
$$;
