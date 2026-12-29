-- Plan step 5.170 (docs/ERP-DESIGN.md, section 12): who has to agree to a voucher, a discount, a correction of the stock, goods without a batch and the start of the accounting. Everything is off or as before
-- until somebody sets it in the system settings, so nothing changes by this migration.
--   work_rules      : per kind: is an approval needed, and from which value (null = always; a discount in percent, a voucher in IQD). Goods without a batch and the start always need one.
--   work_rule_roles : the roles that may approve this kind. None chosen = the permissions as before (work_permissions).
--   work_requests   : what somebody asked for, with everything that is needed to do it when it is approved. Closed once; nothing else of it changes.
--   accounting_settings.planned_start : the first day of the month the accounting is planned to start in.
CREATE TABLE work_rules (
    tenant_id uuid NOT NULL REFERENCES tenants(id),
    company_id uuid NOT NULL,
    kind text NOT NULL CHECK (kind IN ('journal_voucher', 'order_discount', 'stock_correction', 'unbatched_handover', 'accounting_start')),
    required boolean NOT NULL DEFAULT false,
    above numeric(18, 3) CHECK (above > 0),
    updated_by uuid NOT NULL,
    updated_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (tenant_id, company_id, kind),
    CONSTRAINT work_rules_value CHECK (above IS NULL OR kind IN ('journal_voucher', 'order_discount')),
    FOREIGN KEY (tenant_id, company_id) REFERENCES companies(tenant_id, id),
    FOREIGN KEY (tenant_id, updated_by) REFERENCES users(tenant_id, id)
);
CREATE TABLE work_rule_roles (
    tenant_id uuid NOT NULL REFERENCES tenants(id),
    company_id uuid NOT NULL,
    kind text NOT NULL,
    role_id uuid NOT NULL,
    PRIMARY KEY (tenant_id, company_id, kind, role_id),
    FOREIGN KEY (tenant_id, company_id, kind) REFERENCES work_rules(tenant_id, company_id, kind),
    FOREIGN KEY (tenant_id, role_id) REFERENCES roles(tenant_id, id) ON DELETE CASCADE
);
-- draft_id has no foreign key: a draft is gone once it is posted or thrown away, and the request stays as history.
CREATE TABLE work_requests (
    id uuid PRIMARY KEY,
    seq bigint GENERATED ALWAYS AS IDENTITY,
    tenant_id uuid NOT NULL REFERENCES tenants(id),
    company_id uuid NOT NULL,
    kind text NOT NULL CHECK (kind IN ('journal_voucher', 'order_discount', 'stock_correction', 'unbatched_handover')),
    order_id uuid,
    draft_id uuid,
    warehouse_id uuid,
    product_id uuid,
    title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 300),
    amount numeric(18, 3),
    currency text CHECK (currency IN ('IQD', 'USD')),
    payload jsonb NOT NULL CHECK (jsonb_typeof(payload) = 'object'),
    reason text CHECK (char_length(reason) BETWEEN 1 AND 500),
    status text NOT NULL DEFAULT 'submitted' CHECK (status IN ('submitted', 'approved', 'rejected', 'cancelled')),
    requested_by uuid NOT NULL,
    requested_at timestamptz NOT NULL DEFAULT now(),
    decided_by uuid,
    decided_at timestamptz,
    decision_note text CHECK (char_length(decision_note) BETWEEN 1 AND 500),
    UNIQUE (tenant_id, id),
    CONSTRAINT work_requests_subject CHECK (CASE kind WHEN 'journal_voucher' THEN draft_id IS NOT NULL AND order_id IS NULL AND warehouse_id IS NULL AND product_id IS NULL
        WHEN 'stock_correction' THEN warehouse_id IS NOT NULL AND product_id IS NOT NULL AND order_id IS NULL AND draft_id IS NULL ELSE order_id IS NOT NULL AND draft_id IS NULL AND warehouse_id IS NULL AND product_id IS NULL END),
    CONSTRAINT work_requests_decided CHECK ((status IN ('approved', 'rejected')) = (decided_by IS NOT NULL) AND (status = 'submitted') = (decided_at IS NULL)),
    FOREIGN KEY (tenant_id, company_id) REFERENCES companies(tenant_id, id),
    FOREIGN KEY (tenant_id, order_id) REFERENCES orders(tenant_id, id),
    FOREIGN KEY (tenant_id, warehouse_id) REFERENCES warehouses(tenant_id, id),
    FOREIGN KEY (tenant_id, product_id) REFERENCES products(tenant_id, id),
    FOREIGN KEY (tenant_id, requested_by) REFERENCES users(tenant_id, id),
    FOREIGN KEY (tenant_id, decided_by) REFERENCES users(tenant_id, id)
);
CREATE UNIQUE INDEX work_requests_open_key ON work_requests (tenant_id, kind, coalesce(order_id, draft_id, warehouse_id), coalesce(product_id, '00000000-0000-0000-0000-000000000000')) WHERE status = 'submitted';
CREATE INDEX work_requests_list_idx ON work_requests (tenant_id, status, seq DESC);
CREATE INDEX work_requests_order_idx ON work_requests (tenant_id, order_id) WHERE order_id IS NOT NULL;

ALTER TABLE accounting_settings ADD COLUMN planned_start date CHECK (extract(day FROM planned_start) = 1);
ALTER TABLE notifications DROP CONSTRAINT notifications_kind_check;
ALTER TABLE notifications ADD CONSTRAINT notifications_kind_check CHECK (kind IN ('customer.profile_changed', 'customer.location_changed', 'manager.message', 'tracking.stopped', 'feedback.new', 'feedback.reply', 'customer.owner_changed', 'team.shift_stopped', 'return.new', 'return.decided', 'transfer.sent', 'transfer.received', 'transfer.cancelled', 'approval.new', 'approval.decided'));

DO $$
DECLARE
    v_table text;
BEGIN
    FOREACH v_table IN ARRAY ARRAY['work_rules', 'work_rule_roles', 'work_requests'] LOOP
        EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', v_table);
        EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', v_table);
        EXECUTE format('CREATE POLICY tenant_isolation_policy ON %I FOR ALL USING (tenant_id = nullif(current_setting(''app.current_tenant'', true), '''')::uuid) WITH CHECK (tenant_id = nullif(current_setting(''app.current_tenant'', true), '''')::uuid)', v_table);
    END LOOP;
END
$$;
CREATE TRIGGER work_requests_no_delete BEFORE DELETE ON work_requests FOR EACH ROW EXECUTE FUNCTION refuse_change();
CREATE TRIGGER work_requests_no_truncate BEFORE TRUNCATE ON work_requests FOR EACH STATEMENT EXECUTE FUNCTION refuse_change();
CREATE FUNCTION work_request_check() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF OLD.status <> 'submitted' OR NEW.status = 'submitted' OR (to_jsonb(NEW) - ARRAY['status', 'decided_by', 'decided_at', 'decision_note']) <> (to_jsonb(OLD) - ARRAY['status', 'decided_by', 'decided_at', 'decision_note']) THEN
        RAISE EXCEPTION 'the request cannot be changed like this' USING ERRCODE = 'LD110';
    END IF;
    RETURN NEW;
END;
$$;
CREATE TRIGGER work_requests_check BEFORE UPDATE ON work_requests FOR EACH ROW EXECUTE FUNCTION work_request_check();

-- Who may approve a kind as long as no roles are chosen: whoever could do it alone before.
CREATE FUNCTION work_permissions(p_kind text) RETURNS text[] LANGUAGE sql IMMUTABLE AS $$
    SELECT CASE p_kind WHEN 'journal_voucher' THEN ARRAY['finance.approve'] WHEN 'order_discount' THEN ARRAY['finance.approve'] WHEN 'stock_correction' THEN ARRAY['warehouses.manage']
                       WHEN 'unbatched_handover' THEN ARRAY['warehouses.manage', 'orders.anywarehouse'] WHEN 'accounting_start' THEN ARRAY['finance.manage'] ELSE ARRAY[]::text[] END;
$$;
CREATE FUNCTION work_approvers(p_tenant uuid, p_kind text) RETURNS TABLE (user_id uuid) LANGUAGE sql STABLE AS $$
    SELECT DISTINCT ur.user_id FROM user_roles ur JOIN roles r ON r.tenant_id = ur.tenant_id AND r.id = ur.role_id JOIN users u ON u.tenant_id = ur.tenant_id AND u.id = ur.user_id AND u.is_active
    WHERE ur.tenant_id = p_tenant AND CASE WHEN EXISTS (SELECT 1 FROM work_rule_roles w WHERE w.tenant_id = p_tenant AND w.kind = p_kind) THEN EXISTS (SELECT 1 FROM work_rule_roles w WHERE w.tenant_id = p_tenant AND w.kind = p_kind AND w.role_id = r.id)
        ELSE (r.data_scope = 'tenant' OR p_kind = 'unbatched_handover') AND EXISTS (SELECT 1 FROM role_permissions p WHERE p.tenant_id = r.tenant_id AND p.role_id = r.id AND p.permission_key = ANY (work_permissions(p_kind))) END;
$$;
CREATE FUNCTION may_approve_work(p_tenant uuid, p_kind text, p_user uuid) RETURNS boolean LANGUAGE sql STABLE AS $$
    SELECT EXISTS (SELECT 1 FROM work_approvers(p_tenant, p_kind) a WHERE a.user_id = p_user);
$$;
-- Whether this person has to ask first. p_value: the percent of a discount, the total of a voucher in IQD (null when it is not known: then it has to be asked).
CREATE FUNCTION work_needs_approval(p_tenant uuid, p_kind text, p_value numeric, p_user uuid) RETURNS boolean LANGUAGE sql STABLE AS $$
    SELECT EXISTS (SELECT 1 FROM work_rules w WHERE w.tenant_id = p_tenant AND w.kind = p_kind AND w.required AND (w.above IS NULL OR p_value IS NULL OR p_value > w.above)) AND NOT may_approve_work(p_tenant, p_kind, p_user);
$$;
-- True: closed now. False: it was closed before, or this person may not decide it. Waits for another decision of the same request.
CREATE FUNCTION close_work_request(p_tenant uuid, p_id uuid, p_status text, p_note text, p_actor uuid) RETURNS boolean LANGUAGE plpgsql AS $$
DECLARE
    v_request work_requests;
BEGIN
    SELECT * INTO v_request FROM work_requests WHERE tenant_id = p_tenant AND id = p_id FOR UPDATE;
    IF NOT FOUND OR v_request.status <> 'submitted' OR NOT (CASE p_status WHEN 'cancelled' THEN v_request.requested_by = p_actor ELSE may_approve_work(p_tenant, v_request.kind, p_actor) END) THEN RETURN false; END IF;
    UPDATE work_requests SET status = p_status, decided_by = CASE WHEN p_status <> 'cancelled' THEN p_actor END, decided_at = now(), decision_note = p_note WHERE tenant_id = p_tenant AND id = p_id;
    IF p_status <> 'cancelled' AND v_request.requested_by <> p_actor THEN
        INSERT INTO notifications (tenant_id, user_id, kind, entity_id, actor_id) VALUES (p_tenant, v_request.requested_by, 'approval.decided', p_id::text, p_actor);
    END IF;
    RETURN true;
END;
$$;
CREATE FUNCTION tell_work_approvers() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    INSERT INTO notifications (tenant_id, user_id, kind, entity_id, actor_id) SELECT NEW.tenant_id, a.user_id, 'approval.new', NEW.id::text, NEW.requested_by FROM work_approvers(NEW.tenant_id, NEW.kind) a WHERE a.user_id <> NEW.requested_by;
    RETURN NULL;
END;
$$;
CREATE TRIGGER work_requests_tell AFTER INSERT ON work_requests FOR EACH ROW EXECUTE FUNCTION tell_work_approvers();

-- What was asked for no longer fits: the draft was changed or thrown away, the order went on or was cancelled. An approved request is closed before its work is done, so it is not touched here.
CREATE FUNCTION cancel_draft_requests() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    UPDATE work_requests SET status = 'cancelled', decided_at = now() WHERE tenant_id = OLD.tenant_id AND kind = 'journal_voucher' AND draft_id = OLD.id AND status = 'submitted';
    RETURN NULL;
END;
$$;
CREATE TRIGGER journal_drafts_requests AFTER UPDATE OR DELETE ON journal_drafts FOR EACH ROW EXECUTE FUNCTION cancel_draft_requests();
CREATE FUNCTION cancel_order_requests() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    UPDATE work_requests SET status = 'cancelled', decided_at = now() WHERE tenant_id = NEW.tenant_id AND order_id = NEW.id AND status = 'submitted'
       AND (NEW.status NOT IN ('placed', 'preparing') AND kind = 'order_discount' OR NEW.status <> 'ready' AND kind = 'unbatched_handover');
    RETURN NULL;
END;
$$;
CREATE TRIGGER orders_requests AFTER UPDATE OF status ON orders FOR EACH ROW WHEN (OLD.status <> NEW.status) EXECUTE FUNCTION cancel_order_requests();

-- The total of a draft in IQD with the rate of its day; null when that rate is not known.
CREATE FUNCTION journal_draft_total(p_tenant uuid, p_draft uuid) RETURNS numeric LANGUAGE sql STABLE AS $$
    SELECT CASE WHEN bool_or(l.debit IS NULL) THEN NULL ELSE sum(l.debit) END
    FROM journal_drafts d CROSS JOIN LATERAL journal_base_lines('IQD', exchange_rate_on(d.tenant_id, d.company_id, d.entry_date), d.lines) l WHERE d.tenant_id = p_tenant AND d.id = p_draft;
$$;
