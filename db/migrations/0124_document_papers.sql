-- Plan step 5.171: how the papers of the company look, the QR code on them, and sending them.
--   document_templates : what stands on every paper (kind 'all': name, address, logo, footer) and what is different for one kind of paper. An empty value of a kind takes the one of 'all'.
--   document_checks    : the secret in the QR code of one record. Whoever scans it sees only the number, day, amount and state of that record, as they are now.
--   document_shares    : a paper that was sent: the paper as it was then, to whom, and until when the link opens. Only the hash of the secret is kept, so a link is shown once and cannot be read back.
CREATE TABLE document_templates (
    tenant_id uuid NOT NULL REFERENCES tenants(id),
    company_id uuid NOT NULL,
    kind text NOT NULL CHECK (kind IN ('all', 'invoice', 'delivery', 'payment', 'statement', 'credit', 'order', 'receipt', 'supplierPayment', 'supplierStatement', 'debit', 'journal')),
    title text CHECK (char_length(title) BETWEEN 1 AND 80),
    legal_name text CHECK (char_length(legal_name) BETWEEN 1 AND 160),
    address text CHECK (char_length(address) BETWEEN 1 AND 300),
    phone text CHECK (char_length(phone) BETWEEN 1 AND 60),
    email text CHECK (char_length(email) BETWEEN 3 AND 160),
    tax_number text CHECK (char_length(tax_number) BETWEEN 1 AND 60),
    footer text CHECK (char_length(footer) BETWEEN 1 AND 600),
    logo text CHECK (octet_length(logo) BETWEEN 30 AND 280000 AND logo ~ '^data:image/(png|jpeg|webp);base64,[A-Za-z0-9+/]+=*$'),
    show_logo boolean,
    show_qr boolean,
    show_signatures boolean,
    updated_by uuid NOT NULL,
    updated_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (tenant_id, company_id, kind),
    FOREIGN KEY (tenant_id, company_id) REFERENCES companies(tenant_id, id),
    FOREIGN KEY (tenant_id, updated_by) REFERENCES users(tenant_id, id)
);
CREATE TABLE document_checks (
    tenant_id uuid NOT NULL REFERENCES tenants(id),
    company_id uuid NOT NULL,
    kind text NOT NULL CHECK (kind IN ('invoice', 'delivery', 'payment', 'credit', 'order', 'receipt', 'supplierPayment', 'debit', 'journal')),
    record_id uuid NOT NULL,
    secret text NOT NULL CHECK (secret ~ '^[A-Za-z0-9_-]{22}$'),
    created_by uuid NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (tenant_id, kind, record_id),
    UNIQUE (tenant_id, secret),
    FOREIGN KEY (tenant_id, company_id) REFERENCES companies(tenant_id, id),
    FOREIGN KEY (tenant_id, created_by) REFERENCES users(tenant_id, id)
);
CREATE TABLE document_shares (
    id uuid PRIMARY KEY,
    seq bigint GENERATED ALWAYS AS IDENTITY,
    tenant_id uuid NOT NULL REFERENCES tenants(id),
    company_id uuid NOT NULL,
    kind text NOT NULL CHECK (kind IN ('invoice', 'delivery', 'payment', 'statement', 'credit', 'order', 'receipt', 'supplierPayment', 'supplierStatement', 'debit', 'journal')),
    record_id uuid NOT NULL,
    title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 160),
    number text NOT NULL CHECK (char_length(number) <= 80),
    paper jsonb NOT NULL,
    channel text NOT NULL CHECK (channel IN ('whatsapp', 'email', 'link')),
    sent_to text CHECK (char_length(sent_to) BETWEEN 1 AND 160),
    secret_hash bytea NOT NULL CHECK (octet_length(secret_hash) = 32),
    expires_at timestamptz NOT NULL,
    opened int NOT NULL DEFAULT 0,
    last_opened_at timestamptz,
    revoked_by uuid,
    revoked_at timestamptz,
    created_by uuid NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT document_shares_revoked CHECK ((revoked_by IS NULL) = (revoked_at IS NULL)),
    CONSTRAINT document_shares_expires CHECK (expires_at > created_at AND expires_at <= created_at + interval '91 days'),
    UNIQUE (tenant_id, secret_hash),
    FOREIGN KEY (tenant_id, company_id) REFERENCES companies(tenant_id, id),
    FOREIGN KEY (tenant_id, created_by) REFERENCES users(tenant_id, id),
    FOREIGN KEY (tenant_id, revoked_by) REFERENCES users(tenant_id, id)
);
CREATE INDEX document_shares_list_idx ON document_shares (tenant_id, company_id, seq DESC);

DO $$
DECLARE
    v_table text;
BEGIN
    FOREACH v_table IN ARRAY ARRAY['document_templates', 'document_checks', 'document_shares'] LOOP
        EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', v_table);
        EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', v_table);
        EXECUTE format('CREATE POLICY tenant_isolation_policy ON %I FOR ALL USING (tenant_id = nullif(current_setting(''app.current_tenant'', true), '''')::uuid) WITH CHECK (tenant_id = nullif(current_setting(''app.current_tenant'', true), '''')::uuid)', v_table);
    END LOOP;
END
$$;
CREATE TRIGGER document_checks_append_only BEFORE UPDATE OR DELETE ON document_checks FOR EACH ROW EXECUTE FUNCTION refuse_change();
CREATE TRIGGER document_shares_no_delete BEFORE DELETE ON document_shares FOR EACH ROW EXECUTE FUNCTION refuse_change();
CREATE TRIGGER document_shares_no_truncate BEFORE TRUNCATE ON document_shares FOR EACH STATEMENT EXECUTE FUNCTION refuse_change();
-- What was sent stays as it was; a closed link is not opened again.
CREATE FUNCTION document_share_check() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF (to_jsonb(NEW) - ARRAY['opened', 'last_opened_at', 'revoked_by', 'revoked_at']) <> (to_jsonb(OLD) - ARRAY['opened', 'last_opened_at', 'revoked_by', 'revoked_at'])
       OR NEW.opened < OLD.opened OR (OLD.revoked_at IS NOT NULL AND (NEW.revoked_at, NEW.revoked_by, NEW.opened) IS DISTINCT FROM (OLD.revoked_at, OLD.revoked_by, OLD.opened)) THEN
        RAISE EXCEPTION 'a sent paper cannot be changed' USING ERRCODE = 'LD110';
    END IF;
    RETURN NEW;
END;
$$;
CREATE TRIGGER document_shares_check BEFORE UPDATE ON document_shares FOR EACH ROW EXECUTE FUNCTION document_share_check();

-- What the QR code tells about a record, as it is now. state: valid, waiting (not final yet) or cancelled (cancelled, refused, voided or taken back). An amount only where the paper is about money.
CREATE FUNCTION document_facts(p_tenant uuid, p_company uuid, p_kind text, p_id uuid) RETURNS TABLE (number text, day date, currency text, amount numeric, state text) LANGUAGE sql STABLE AS $$
    SELECT coalesce(o.invoice_number || ' / ' || o.invoice_year, 'O-' || lpad(o.number::text, greatest(6, length(o.number::text)), '0')), (coalesce(o.finalized_at, o.created_at) AT TIME ZONE 'Asia/Baghdad')::date, o.currency, o.total,
           CASE WHEN o.status = 'cancelled' THEN 'cancelled' WHEN o.invoice_number IS NULL THEN 'waiting' ELSE 'valid' END
      FROM orders o WHERE p_kind = 'invoice' AND o.tenant_id = p_tenant AND o.id = p_id
    UNION ALL
    SELECT 'O-' || lpad(o.number::text, greatest(6, length(o.number::text)), '0'), (o.created_at AT TIME ZONE 'Asia/Baghdad')::date, NULL, NULL, CASE WHEN o.status IN ('cancelled', 'delivery_failed') THEN 'cancelled' WHEN o.status = 'delivered' THEN 'valid' ELSE 'waiting' END
      FROM orders o WHERE p_kind = 'delivery' AND o.tenant_id = p_tenant AND o.id = p_id
    UNION ALL
    SELECT 'P-' || lpad(p.number::text, greatest(6, length(p.number::text)), '0'), (p.created_at AT TIME ZONE 'Asia/Baghdad')::date, p.currency, p.amount, CASE p.status WHEN 'confirmed' THEN 'valid' WHEN 'collected' THEN 'waiting' ELSE 'cancelled' END
      FROM payments p WHERE p_kind = 'payment' AND p.tenant_id = p_tenant AND p.id = p_id
    UNION ALL
    SELECT 'R-' || lpad(r.number::text, greatest(6, length(r.number::text)), '0'), (r.created_at AT TIME ZONE 'Asia/Baghdad')::date, r.currency, r.total, CASE r.status WHEN 'approved' THEN 'valid' WHEN 'requested' THEN 'waiting' ELSE 'cancelled' END
      FROM returns r WHERE p_kind = 'credit' AND r.tenant_id = p_tenant AND r.id = p_id
    UNION ALL
    SELECT o.number, o.order_date, NULL, NULL, CASE WHEN o.status IN ('approved', 'closed') THEN 'valid' WHEN o.status IN ('draft', 'submitted') THEN 'waiting' ELSE 'cancelled' END
      FROM purchase_orders o WHERE p_kind = 'order' AND o.tenant_id = p_tenant AND o.company_id = p_company AND o.id = p_id
    UNION ALL
    SELECT g.number, g.receipt_date, NULL, NULL, CASE WHEN EXISTS (SELECT 1 FROM goods_receipts x WHERE x.tenant_id = g.tenant_id AND x.reverses_id = g.id) THEN 'cancelled' ELSE 'valid' END
      FROM goods_receipts g WHERE p_kind = 'receipt' AND g.tenant_id = p_tenant AND g.company_id = p_company AND g.id = p_id
    UNION ALL
    SELECT p.number, p.payment_date, p.currency, p.amount, CASE WHEN p.status = 'submitted' THEN 'waiting' WHEN p.status <> 'approved' OR EXISTS (SELECT 1 FROM supplier_payments x WHERE x.tenant_id = p.tenant_id AND x.reverses_id = p.id) THEN 'cancelled' ELSE 'valid' END
      FROM supplier_payments p WHERE p_kind = 'supplierPayment' AND p.tenant_id = p_tenant AND p.company_id = p_company AND p.id = p_id
    UNION ALL
    SELECT r.number, r.return_date, r.currency, r.total, CASE WHEN EXISTS (SELECT 1 FROM supplier_returns x WHERE x.tenant_id = r.tenant_id AND x.reverses_id = r.id) THEN 'cancelled' ELSE 'valid' END
      FROM supplier_returns r WHERE p_kind = 'debit' AND r.tenant_id = p_tenant AND r.company_id = p_company AND r.id = p_id
    UNION ALL
    SELECT e.number, e.entry_date, NULL, NULL, CASE WHEN EXISTS (SELECT 1 FROM journal_entries x WHERE x.tenant_id = e.tenant_id AND x.reverses_id = e.id) THEN 'cancelled' ELSE 'valid' END
      FROM journal_entries e WHERE p_kind = 'journal' AND e.tenant_id = p_tenant AND e.company_id = p_company AND e.id = p_id;
$$;
