-- Plan steps 5.172-5.176: what was still missing on the site.
--   products.pack_size   : what is in one unit, as on the package.
--   order_drafts         : an order somebody has not sent yet; only he sees it.
--   saved_views          : the filters of a list under a name; only their owner sees them.
--   notification_mutes   : a kind of notification that is not sent to somebody's phone or Telegram. It still stands in his list.
--   commission_rates     : the commission of the sellers from a month on; no user = everybody without a rate of his own. Reported only, never posted.
--   delivery_signatures  : the signature of whoever took the goods. Added once with the delivery, never changed.
ALTER TABLE products ADD COLUMN pack_size text CHECK (char_length(pack_size) BETWEEN 1 AND 60);

-- The last ten digits of a phone number: the same phone written with 0, 00964 or +964.
CREATE FUNCTION phone_key(p_phone text) RETURNS text LANGUAGE sql IMMUTABLE AS $$
    SELECT CASE WHEN length(regexp_replace(p_phone, '[^0-9]', '', 'g')) >= 7 THEN right(regexp_replace(p_phone, '[^0-9]', '', 'g'), 10) END;
$$;

CREATE TABLE order_drafts (
    id uuid PRIMARY KEY,
    tenant_id uuid NOT NULL REFERENCES tenants(id),
    user_id uuid NOT NULL,
    customer_id uuid,
    body jsonb NOT NULL CHECK (octet_length(body::text) <= 60000),
    updated_at timestamptz NOT NULL DEFAULT now(),
    FOREIGN KEY (tenant_id, user_id) REFERENCES users(tenant_id, id),
    FOREIGN KEY (tenant_id, customer_id) REFERENCES customers(tenant_id, id)
);
CREATE INDEX order_drafts_user_idx ON order_drafts (tenant_id, user_id, updated_at DESC);

CREATE TABLE saved_views (
    id uuid PRIMARY KEY,
    tenant_id uuid NOT NULL REFERENCES tenants(id),
    user_id uuid NOT NULL,
    page text NOT NULL CHECK (page ~ '^[a-zA-Z]{2,40}$'),
    name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 60),
    filters jsonb NOT NULL CHECK (jsonb_typeof(filters) = 'object' AND octet_length(filters::text) <= 8000),
    created_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT saved_views_name_key UNIQUE (tenant_id, user_id, page, name),
    FOREIGN KEY (tenant_id, user_id) REFERENCES users(tenant_id, id)
);

CREATE TABLE notification_mutes (
    tenant_id uuid NOT NULL REFERENCES tenants(id),
    user_id uuid NOT NULL,
    kind text NOT NULL CHECK (char_length(kind) BETWEEN 3 AND 60),
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (tenant_id, user_id, kind),
    FOREIGN KEY (tenant_id, user_id) REFERENCES users(tenant_id, id)
);

CREATE TABLE commission_rates (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id uuid NOT NULL REFERENCES tenants(id),
    company_id uuid NOT NULL,
    user_id uuid,
    basis text NOT NULL CHECK (basis IN ('sales', 'collected')),
    percent numeric(5, 2) NOT NULL CHECK (percent BETWEEN 0 AND 100),
    valid_from date NOT NULL CHECK (extract(day FROM valid_from) = 1),
    set_by uuid NOT NULL,
    set_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT commission_rates_key UNIQUE NULLS NOT DISTINCT (tenant_id, company_id, user_id, valid_from),
    FOREIGN KEY (tenant_id, company_id) REFERENCES companies(tenant_id, id),
    FOREIGN KEY (tenant_id, user_id) REFERENCES users(tenant_id, id),
    FOREIGN KEY (tenant_id, set_by) REFERENCES users(tenant_id, id)
);

CREATE TABLE delivery_signatures (
    order_id uuid PRIMARY KEY,
    tenant_id uuid NOT NULL REFERENCES tenants(id),
    image bytea NOT NULL CHECK (octet_length(image) BETWEEN 60 AND 100000 AND substring(image FROM 1 FOR 8) = '\x89504e470d0a1a0a'::bytea),
    taken_by uuid NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    FOREIGN KEY (tenant_id, order_id) REFERENCES orders(tenant_id, id),
    FOREIGN KEY (tenant_id, taken_by) REFERENCES users(tenant_id, id)
);

DO $$
DECLARE
    v_table text;
BEGIN
    FOREACH v_table IN ARRAY ARRAY['order_drafts', 'saved_views', 'notification_mutes', 'commission_rates', 'delivery_signatures'] LOOP
        EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', v_table);
        EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', v_table);
        EXECUTE format('CREATE POLICY tenant_isolation_policy ON %I FOR ALL USING (tenant_id = nullif(current_setting(''app.current_tenant'', true), '''')::uuid) WITH CHECK (tenant_id = nullif(current_setting(''app.current_tenant'', true), '''')::uuid)', v_table);
    END LOOP;
END;
$$;
CREATE TRIGGER delivery_signatures_append_only BEFORE UPDATE OR DELETE ON delivery_signatures FOR EACH ROW EXECUTE FUNCTION refuse_change();
