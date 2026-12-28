-- Plan step 5.151 (docs/ERP-DESIGN.md, sections 3 and 6): suppliers and what we owe them, and the permissions of purchasing. Only new tables; nothing that exists is changed except
-- seed_erp_permissions (the new defaults).
--   suppliers       : who we buy from.
--   supplier_ledger : like customer_ledger, in each currency apart: above zero = we owe the supplier. Rows are only added; a mistake is corrected by another row.
CREATE TABLE suppliers (
    id uuid PRIMARY KEY,
    tenant_id uuid NOT NULL REFERENCES tenants(id),
    company_id uuid NOT NULL,
    name text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 160),
    phone text CHECK (char_length(phone) BETWEEN 1 AND 40),
    city text CHECK (char_length(city) BETWEEN 1 AND 100),
    address text CHECK (char_length(address) BETWEEN 1 AND 300),
    tax_number text CHECK (char_length(tax_number) BETWEEN 1 AND 60),
    payment_days integer CHECK (payment_days BETWEEN 0 AND 365),
    currency text NOT NULL CHECK (currency IN ('IQD', 'USD')),
    note text CHECK (char_length(note) BETWEEN 1 AND 500),
    is_active boolean NOT NULL DEFAULT true,
    created_by uuid NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    updated_by uuid,
    UNIQUE (tenant_id, company_id, id),
    FOREIGN KEY (tenant_id, company_id) REFERENCES companies(tenant_id, id),
    FOREIGN KEY (tenant_id, created_by) REFERENCES users(tenant_id, id),
    FOREIGN KEY (tenant_id, updated_by) REFERENCES users(tenant_id, id)
);
CREATE UNIQUE INDEX suppliers_name_key ON suppliers (tenant_id, company_id, lower(btrim(name)));

-- ref_type and ref_id: the document that made the row, once for each kind.
CREATE TABLE supplier_ledger (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    seq bigint GENERATED ALWAYS AS IDENTITY,
    tenant_id uuid NOT NULL REFERENCES tenants(id),
    company_id uuid NOT NULL,
    supplier_id uuid NOT NULL,
    currency text NOT NULL CHECK (currency IN ('IQD', 'USD')),
    entry_kind text NOT NULL CHECK (entry_kind IN ('opening', 'bill', 'payment', 'return', 'adjustment')),
    amount numeric(18, 3) NOT NULL CHECK (amount <> 0),
    entry_date date NOT NULL,
    ref_type text NOT NULL CHECK (char_length(ref_type) BETWEEN 1 AND 40),
    ref_id uuid NOT NULL,
    note text CHECK (char_length(note) BETWEEN 1 AND 500),
    created_by uuid NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT supplier_ledger_document_key UNIQUE (tenant_id, ref_type, ref_id, entry_kind),
    FOREIGN KEY (tenant_id, company_id, supplier_id) REFERENCES suppliers(tenant_id, company_id, id),
    FOREIGN KEY (tenant_id, created_by) REFERENCES users(tenant_id, id)
);
CREATE INDEX supplier_ledger_supplier_idx ON supplier_ledger (tenant_id, supplier_id, currency, seq);
CREATE TRIGGER supplier_ledger_append_only BEFORE UPDATE OR DELETE ON supplier_ledger FOR EACH ROW EXECUTE FUNCTION refuse_change();
CREATE TRIGGER supplier_ledger_no_truncate BEFORE TRUNCATE ON supplier_ledger FOR EACH STATEMENT EXECUTE FUNCTION refuse_change();

DO $$
DECLARE
    v_table text;
BEGIN
    FOREACH v_table IN ARRAY ARRAY['suppliers', 'supplier_ledger'] LOOP
        EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', v_table);
        EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', v_table);
        EXECUTE format('CREATE POLICY tenant_isolation_policy ON %I FOR ALL USING (tenant_id = nullif(current_setting(''app.current_tenant'', true), '''')::uuid) WITH CHECK (tenant_id = nullif(current_setting(''app.current_tenant'', true), '''')::uuid)', v_table);
    END LOOP;
END
$$;

-- As in 0103, and purchasing, prices of purchase and approvals.
CREATE OR REPLACE FUNCTION seed_erp_permissions(p_tenant uuid) RETURNS void LANGUAGE sql AS $$
    INSERT INTO role_permissions (tenant_id, role_id, permission_key)
    SELECT p_tenant, r.id, g.permission_key
    FROM (VALUES ('FinanceManager', 'finance.read'), ('FinanceManager', 'finance.manage'), ('FinanceManager', 'finance.post'), ('CompanyManager', 'finance.read'),
                 ('FinanceManager', 'costs.read'), ('CompanyManager', 'costs.read'), ('FinanceManager', 'finance.approve'), ('FinanceManager', 'purchasing.bills'),
                 ('FinanceManager', 'purchasing.read'), ('CompanyManager', 'purchasing.read'), ('CentralWarehouse', 'purchasing.read'), ('WarehouseManager', 'purchasing.read'),
                 ('FinanceManager', 'purchasing.manage'), ('CentralWarehouse', 'purchasing.manage'), ('CentralWarehouse', 'purchasing.receive'), ('WarehouseManager', 'purchasing.receive')) AS g(role_name, permission_key)
    JOIN roles r ON r.tenant_id = p_tenant AND r.name = g.role_name
    ON CONFLICT DO NOTHING;
$$;

-- The companies that exist already get the new permissions only (what an owner took away since 0102 does not come back).
DO $$
DECLARE
    t record;
BEGIN
    FOR t IN SELECT id FROM tenants LOOP
        PERFORM set_config('app.current_tenant', t.id::text, true);
        INSERT INTO role_permissions (tenant_id, role_id, permission_key)
        SELECT t.id, r.id, g.permission_key
        FROM (VALUES ('FinanceManager', 'costs.read'), ('CompanyManager', 'costs.read'), ('FinanceManager', 'finance.approve'), ('FinanceManager', 'purchasing.bills'),
                     ('FinanceManager', 'purchasing.read'), ('CompanyManager', 'purchasing.read'), ('CentralWarehouse', 'purchasing.read'), ('WarehouseManager', 'purchasing.read'),
                     ('FinanceManager', 'purchasing.manage'), ('CentralWarehouse', 'purchasing.manage'), ('CentralWarehouse', 'purchasing.receive'), ('WarehouseManager', 'purchasing.receive')) AS g(role_name, permission_key)
        JOIN roles r ON r.tenant_id = t.id AND r.name = g.role_name ON CONFLICT DO NOTHING;
    END LOOP;
    PERFORM set_config('app.current_tenant', '', true);
END
$$;
