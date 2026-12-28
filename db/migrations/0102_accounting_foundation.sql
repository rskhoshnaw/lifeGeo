-- Plan step 5.147 (docs/ERP-DESIGN.md, owner decisions 2026-12-28): the foundation of the accounting. Only new tables; nothing that exists is changed.
--   companies           : the legal company behind the accounts. One default row per tenant today; every financial table carries company_id, so a second company needs no rewrite.
--                         The books are kept in base_currency (IQD); each document keeps its own currency and the rate of its day.
--   accounting_settings : the switch of the automatic postings (OFF until the owner starts the accounting, step 5.160) and of the tax (off, no rate assumed).
--   exchange_rates      : dinars for one dollar, typed by the finance manager with a date. Rows are only added: a correction is a new row of the same day, the last one counts.
--   fiscal_periods      : the twelve months of a financial year (1 January - 31 December). Closing and reopening come in step 5.149.
-- Permissions: finance.read (finance and company manager), finance.manage (finance manager). The defaults of the ERP stand in their own function seed_erp_permissions, called by
-- seed_default_roles, so the next steps replace the small function only.
CREATE TABLE companies (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id uuid NOT NULL REFERENCES tenants(id),
    legal_name text NOT NULL CHECK (char_length(btrim(legal_name)) BETWEEN 1 AND 200),
    phone text CHECK (char_length(phone) BETWEEN 1 AND 60),
    city text CHECK (char_length(city) BETWEEN 1 AND 80),
    address text CHECK (char_length(address) BETWEEN 1 AND 200),
    tax_number text CHECK (char_length(tax_number) BETWEEN 1 AND 60),
    base_currency text NOT NULL DEFAULT 'IQD' CHECK (base_currency IN ('IQD', 'USD')),
    is_default boolean NOT NULL DEFAULT false,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    updated_by uuid,
    UNIQUE (tenant_id, id),
    FOREIGN KEY (tenant_id, updated_by) REFERENCES users(tenant_id, id)
);
CREATE UNIQUE INDEX companies_one_default ON companies (tenant_id) WHERE is_default;

CREATE TABLE accounting_settings (
    tenant_id uuid NOT NULL REFERENCES tenants(id),
    company_id uuid NOT NULL,
    posting_enabled boolean NOT NULL DEFAULT false,
    start_date date,
    tax_enabled boolean NOT NULL DEFAULT false,
    PRIMARY KEY (tenant_id, company_id),
    CONSTRAINT accounting_settings_start CHECK (NOT posting_enabled OR start_date IS NOT NULL),
    FOREIGN KEY (tenant_id, company_id) REFERENCES companies(tenant_id, id)
);

CREATE TABLE exchange_rates (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    tenant_id uuid NOT NULL REFERENCES tenants(id),
    company_id uuid NOT NULL,
    currency text NOT NULL DEFAULT 'USD' CHECK (currency = 'USD'),
    rate_date date NOT NULL,
    rate numeric(24, 8) NOT NULL CHECK (rate > 0),
    note text CHECK (char_length(note) BETWEEN 1 AND 200),
    created_by uuid NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    FOREIGN KEY (tenant_id, company_id) REFERENCES companies(tenant_id, id),
    FOREIGN KEY (tenant_id, created_by) REFERENCES users(tenant_id, id)
);
CREATE INDEX exchange_rates_day_idx ON exchange_rates (tenant_id, company_id, rate_date DESC, id DESC);

CREATE TABLE fiscal_periods (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id uuid NOT NULL REFERENCES tenants(id),
    company_id uuid NOT NULL,
    year integer NOT NULL CHECK (year BETWEEN 2020 AND 2200),
    month integer NOT NULL CHECK (month BETWEEN 1 AND 12),
    starts_on date NOT NULL,
    ends_on date NOT NULL,
    status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed')),
    UNIQUE (tenant_id, id),
    UNIQUE (tenant_id, company_id, year, month),
    CONSTRAINT fiscal_periods_days CHECK (starts_on = make_date(year, month, 1) AND ends_on = (make_date(year, month, 1) + interval '1 month' - interval '1 day')::date),
    FOREIGN KEY (tenant_id, company_id) REFERENCES companies(tenant_id, id)
);

ALTER TABLE companies ENABLE ROW LEVEL SECURITY;
ALTER TABLE companies FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_policy ON companies FOR ALL
    USING (tenant_id = nullif(current_setting('app.current_tenant', true), '')::uuid)
    WITH CHECK (tenant_id = nullif(current_setting('app.current_tenant', true), '')::uuid);
ALTER TABLE accounting_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE accounting_settings FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_policy ON accounting_settings FOR ALL
    USING (tenant_id = nullif(current_setting('app.current_tenant', true), '')::uuid)
    WITH CHECK (tenant_id = nullif(current_setting('app.current_tenant', true), '')::uuid);
ALTER TABLE exchange_rates ENABLE ROW LEVEL SECURITY;
ALTER TABLE exchange_rates FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_policy ON exchange_rates FOR ALL
    USING (tenant_id = nullif(current_setting('app.current_tenant', true), '')::uuid)
    WITH CHECK (tenant_id = nullif(current_setting('app.current_tenant', true), '')::uuid);
ALTER TABLE fiscal_periods ENABLE ROW LEVEL SECURITY;
ALTER TABLE fiscal_periods FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_policy ON fiscal_periods FOR ALL
    USING (tenant_id = nullif(current_setting('app.current_tenant', true), '')::uuid)
    WITH CHECK (tenant_id = nullif(current_setting('app.current_tenant', true), '')::uuid);

-- A row that is history is never changed or removed, not even by the owner of the table. Used by the next steps too (journal entries, movement values).
CREATE FUNCTION refuse_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    RAISE EXCEPTION '% rows are only added, never changed or removed', TG_TABLE_NAME USING ERRCODE = 'restrict_violation';
END;
$$;
CREATE TRIGGER exchange_rates_append_only BEFORE UPDATE OR DELETE ON exchange_rates FOR EACH ROW EXECUTE FUNCTION refuse_change();

-- The company of a tenant, made with its settings the first time it is needed (a tenant created later needs nothing special). The caller has set app.current_tenant.
CREATE FUNCTION default_company(p_tenant uuid) RETURNS uuid LANGUAGE plpgsql AS $$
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
    END IF;
    RETURN v_id;
END;
$$;

-- Dinars for one dollar on a day: the last rate typed for that day, else for the nearest earlier day; null when there is none.
CREATE FUNCTION exchange_rate_on(p_tenant uuid, p_company uuid, p_day date) RETURNS numeric LANGUAGE sql STABLE AS $$
    SELECT rate FROM exchange_rates WHERE tenant_id = p_tenant AND company_id = p_company AND rate_date <= p_day ORDER BY rate_date DESC, id DESC LIMIT 1;
$$;

CREATE FUNCTION seed_erp_permissions(p_tenant uuid) RETURNS void LANGUAGE sql AS $$
    INSERT INTO role_permissions (tenant_id, role_id, permission_key)
    SELECT p_tenant, r.id, g.permission_key
    FROM (VALUES ('FinanceManager', 'finance.read'), ('FinanceManager', 'finance.manage'), ('CompanyManager', 'finance.read')) AS g(role_name, permission_key)
    JOIN roles r ON r.tenant_id = p_tenant AND r.name = g.role_name
    ON CONFLICT DO NOTHING;
$$;

-- The latest version (0090) with one line more at the end: the defaults of the ERP.
CREATE OR REPLACE FUNCTION seed_default_roles(p_tenant uuid) RETURNS void LANGUAGE sql AS $$
    WITH defaults(name, data_scope, requires_device_binding) AS (
        VALUES ('CompanyManager', 'tenant', false),
               ('SalesManager', 'tenant', false),
               ('Supervisor', 'region', false),
               ('FinanceManager', 'tenant', false),
               ('SalesRep', 'region', true),
               ('ScientificRep', 'own', true),
               ('WarehouseManager', 'own', false),
               ('Driver', 'own', true),
               ('WholesalerOfficer', 'own', true),
               ('CentralWarehouse', 'own', false),
               ('TvDisplay', 'tenant', false)
    )
    INSERT INTO roles (id, tenant_id, name, data_scope, requires_device_binding)
    SELECT gen_random_uuid(), p_tenant, d.name, d.data_scope, d.requires_device_binding FROM defaults d
    ON CONFLICT (tenant_id, name) DO NOTHING;

    WITH grants(role_name, permission_key) AS (
        VALUES ('CompanyManager', 'customers.read'), ('CompanyManager', 'audit.read'), ('CompanyManager', 'regions.read'), ('CompanyManager', 'teams.read'),
               ('SalesManager', 'customers.read'), ('SalesManager', 'customers.write'), ('SalesManager', 'customers.location.write'), ('SalesManager', 'customers.geofence.write'), ('SalesManager', 'visits.write'), ('SalesManager', 'visits.cancel'), ('SalesManager', 'customers.approve'),
               ('SalesManager', 'regions.read'), ('SalesManager', 'regions.manage'),
               ('SalesManager', 'teams.read'), ('SalesManager', 'teams.manage'),
               ('SalesManager', 'tracking.read'), ('SalesManager', 'places.manage'),
               ('SalesManager', 'device.approve'), ('SalesManager', 'user.manageroles'), ('SalesManager', 'sessions.kill'), ('SalesManager', 'audit.read'),
               ('Supervisor', 'customers.read'), ('Supervisor', 'customers.write'), ('Supervisor', 'customers.location.write'), ('Supervisor', 'customers.geofence.write'), ('Supervisor', 'visits.write'), ('Supervisor', 'visits.cancel'), ('Supervisor', 'customers.approve'),
               ('Supervisor', 'regions.read'), ('Supervisor', 'teams.read'), ('Supervisor', 'tracking.read'), ('Supervisor', 'places.manage'),
               ('FinanceManager', 'customers.read'), ('FinanceManager', 'audit.read'), ('FinanceManager', 'tracking.summary'),
               ('WarehouseManager', 'warehouse.work'),
               ('Driver', 'delivery.work'),
               ('FinanceManager', 'payments.record'), ('FinanceManager', 'payments.manage'), ('FinanceManager', 'payments.read'),
               ('SalesRep', 'payments.record'), ('CompanyManager', 'payments.read'), ('SalesManager', 'payments.read'), ('Supervisor', 'payments.read'),
               ('ScientificRep', 'samples.record'), ('SalesRep', 'samples.record'), ('SalesManager', 'samples.read'), ('SalesManager', 'samples.manage'),
               ('SalesRep', 'followups.create'), ('ScientificRep', 'followups.create'), ('SalesManager', 'followups.create'), ('Supervisor', 'followups.create'),
               ('SalesManager', 'followups.manage'), ('Supervisor', 'followups.manage'),
               ('SalesManager', 'followups.read'), ('Supervisor', 'followups.read'), ('CompanyManager', 'followups.read'),
               ('SalesManager', 'alerts.read'), ('Supervisor', 'alerts.read'), ('CompanyManager', 'alerts.read'),
               ('SalesManager', 'alerts.security.read'), ('CompanyManager', 'alerts.security.read'),
               ('SalesManager', 'alerts.handle'), ('Supervisor', 'alerts.handle'),
               ('CompanyManager', 'reports.read'), ('SalesManager', 'reports.read'), ('Supervisor', 'reports.read'),
               ('CompanyManager', 'samples.read'), ('Supervisor', 'samples.read'),
               ('SalesManager', 'orders.create'), ('SalesManager', 'orders.read'), ('SalesManager', 'orders.cancel'), ('SalesManager', 'warehouses.manage'),
               ('Supervisor', 'orders.create'), ('Supervisor', 'orders.read'), ('Supervisor', 'orders.cancel'),
               ('SalesRep', 'orders.create'), ('SalesRep', 'orders.read'),
               ('FinanceManager', 'orders.read'), ('CompanyManager', 'orders.read'),
               ('SalesManager', 'catalog.read'), ('SalesManager', 'catalog.manage'), ('Supervisor', 'catalog.read'), ('FinanceManager', 'catalog.read'), ('CompanyManager', 'catalog.read'),
               ('SalesRep', 'catalog.read'), ('ScientificRep', 'catalog.read'),
               ('SalesRep', 'customers.read'), ('SalesRep', 'customers.write'), ('SalesRep', 'customers.location.write'), ('SalesRep', 'visits.fail'), ('SalesRep', 'visits.create_unplanned'), ('SalesRep', 'visits.plan'),
               ('ScientificRep', 'customers.read'), ('ScientificRep', 'visits.fail'), ('ScientificRep', 'visits.create_unplanned'), ('ScientificRep', 'visits.plan'),
               ('SalesManager', 'forms.manage'), ('CompanyManager', 'forms.manage'),
               ('SalesManager', 'samples.record'),
               ('SalesManager', 'notifications.send'), ('Supervisor', 'notifications.send'),
               ('CompanyManager', 'customers.doctors.read'), ('SalesManager', 'customers.doctors.read'), ('Supervisor', 'customers.doctors.read'), ('FinanceManager', 'customers.doctors.read'), ('ScientificRep', 'customers.doctors.read'),
               ('ScientificRep', 'customers.write'), ('ScientificRep', 'customers.location.write'), ('ScientificRep', 'customers.doctors.only'),
               ('SalesRep', 'catalog.prices.restricted'), ('ScientificRep', 'catalog.prices.restricted'),
               ('SalesManager', 'targets.manage'), ('SalesManager', 'targets.read'), ('Supervisor', 'targets.manage'), ('Supervisor', 'targets.read'),
               ('CompanyManager', 'targets.read'), ('FinanceManager', 'targets.read'),
               ('WholesalerOfficer', 'wholesaler.work'),
               ('SalesManager', 'marketing.use'), ('Supervisor', 'marketing.use'), ('SalesRep', 'marketing.use'), ('ScientificRep', 'marketing.use'),
               ('SalesManager', 'marketing.manage'),
               ('CompanyManager', 'client_errors.read'), ('SalesManager', 'client_errors.read'),
               ('CompanyManager', 'feedback.manage'), ('SalesManager', 'feedback.manage'), ('Supervisor', 'feedback.manage'),
               ('SalesRep', 'returns.create'), ('SalesManager', 'returns.create'), ('Supervisor', 'returns.create'),
               ('SalesManager', 'returns.read'), ('CompanyManager', 'returns.read'), ('FinanceManager', 'returns.read'), ('Supervisor', 'returns.read'),
               ('SalesManager', 'returns.approve'),
               ('SalesManager', 'orders.anywarehouse'),
               ('CentralWarehouse', 'warehouse.work'), ('CentralWarehouse', 'warehouse.central'), ('CentralWarehouse', 'orders.read'), ('CentralWarehouse', 'catalog.read'), ('CentralWarehouse', 'customers.read'),
               ('SalesManager', 'orders.finalize'), ('FinanceManager', 'orders.finalize'), ('CentralWarehouse', 'orders.finalize'),
               ('TvDisplay', 'tracking.read')
    )
    INSERT INTO role_permissions (tenant_id, role_id, permission_key)
    SELECT p_tenant, r.id, g.permission_key
    FROM grants g
    JOIN roles r ON r.tenant_id = p_tenant AND r.name = g.role_name
    ON CONFLICT DO NOTHING;

    SELECT seed_erp_permissions(p_tenant);
$$;

-- The companies that exist already: their company row and the new permissions.
DO $$
DECLARE
    t record;
BEGIN
    FOR t IN SELECT id FROM tenants LOOP
        PERFORM set_config('app.current_tenant', t.id::text, true);
        PERFORM default_company(t.id);
        PERFORM seed_erp_permissions(t.id);
    END LOOP;
    PERFORM set_config('app.current_tenant', '', true);
END
$$;
