-- Plan step 5.149 (docs/ERP-DESIGN.md, sections 3 and 8): closing and reopening a month. One new table; nothing that exists is changed.
--   fiscal_period_events : who closed or reopened a month, when and why. Rows are only added.
-- Months are closed in their order and reopened from the last one back, so the opening balance of a closed month cannot move. Whether the month is over is checked by the program, which
-- knows the day in Iraq. That a closed month takes no entry is kept by the trigger of 0103 (LD101); closing waits for the entries that are being written in the month.
-- For the same reason no month can be added before a closed one. Closing, reopening and adding a year wait for each other (one advisory lock for each company).
-- The program knows this error: LD106 an earlier month is still open (closing), or a later one is closed (reopening, or adding a year).
CREATE TABLE fiscal_period_events (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    tenant_id uuid NOT NULL REFERENCES tenants(id),
    company_id uuid NOT NULL,
    period_id uuid NOT NULL,
    action text NOT NULL CHECK (action IN ('closed', 'reopened')),
    reason text NOT NULL CHECK (char_length(btrim(reason)) BETWEEN 1 AND 300),
    actor_id uuid NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    FOREIGN KEY (tenant_id, company_id, period_id) REFERENCES fiscal_periods(tenant_id, company_id, id),
    FOREIGN KEY (tenant_id, actor_id) REFERENCES users(tenant_id, id)
);
CREATE INDEX fiscal_period_events_period_idx ON fiscal_period_events (tenant_id, period_id, id);
ALTER TABLE fiscal_period_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE fiscal_period_events FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_policy ON fiscal_period_events FOR ALL
    USING (tenant_id = nullif(current_setting('app.current_tenant', true), '')::uuid)
    WITH CHECK (tenant_id = nullif(current_setting('app.current_tenant', true), '')::uuid);
CREATE TRIGGER fiscal_period_events_append_only BEFORE UPDATE OR DELETE ON fiscal_period_events FOR EACH ROW EXECUTE FUNCTION refuse_change();
CREATE TRIGGER fiscal_period_events_no_truncate BEFORE TRUNCATE ON fiscal_period_events FOR EACH STATEMENT EXECUTE FUNCTION refuse_change();

-- True when the state changed; false when the month is in that state already (a repeated request), which writes no second event. NULL: no such month.
CREATE FUNCTION set_period_status(p_tenant uuid, p_period uuid, p_status text, p_reason text, p_actor uuid) RETURNS boolean LANGUAGE plpgsql AS $$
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
    UPDATE fiscal_periods SET status = p_status WHERE tenant_id = p_tenant AND id = p_period;
    INSERT INTO fiscal_period_events (tenant_id, company_id, period_id, action, reason, actor_id)
    VALUES (p_tenant, v_period.company_id, p_period, CASE WHEN p_status = 'closed' THEN 'closed' ELSE 'reopened' END, btrim(p_reason), p_actor);
    RETURN true;
END;
$$;

-- AFTER INSERT, so asking again for a year that exists (ON CONFLICT DO NOTHING) is still no error.
CREATE FUNCTION fiscal_period_order_check() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    PERFORM pg_advisory_xact_lock(hashtextextended('fiscal_periods:' || NEW.company_id, 0));
    IF EXISTS (SELECT 1 FROM fiscal_periods o WHERE o.tenant_id = NEW.tenant_id AND o.company_id = NEW.company_id AND o.status = 'closed' AND o.starts_on > NEW.starts_on) THEN
        RAISE EXCEPTION 'a later month is closed' USING ERRCODE = 'LD106';
    END IF;
    RETURN NULL;
END;
$$;
CREATE TRIGGER fiscal_periods_order_check AFTER INSERT ON fiscal_periods FOR EACH ROW EXECUTE FUNCTION fiscal_period_order_check();
