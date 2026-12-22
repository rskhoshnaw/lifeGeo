-- Stock shortages seen in the field (plan step 5.94, from the research ideas of 2026-11-30): while visiting a pharmacy or a wholesaler a visitor notes that a product is out of stock there.
-- The managers see, for a number of days, which products are missing most often and in how many customers (a hint for what to bring and for the warehouse). Additive: nothing else changes.
-- A report is never edited; a manager may mark it as solved (resolved_at), and it then leaves the open list.
CREATE TABLE stock_shortages (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id uuid NOT NULL REFERENCES tenants(id),
    customer_id uuid NOT NULL,
    product_id uuid NOT NULL,
    visit_id uuid,
    reported_by uuid NOT NULL,
    note text CHECK (note IS NULL OR char_length(note) BETWEEN 1 AND 300),
    created_at timestamptz NOT NULL DEFAULT now(),
    resolved_at timestamptz,
    resolved_by uuid,
    FOREIGN KEY (tenant_id, customer_id) REFERENCES customers(tenant_id, id),
    FOREIGN KEY (tenant_id, product_id) REFERENCES products(tenant_id, id),
    FOREIGN KEY (tenant_id, reported_by) REFERENCES users(tenant_id, id),
    FOREIGN KEY (tenant_id, resolved_by) REFERENCES users(tenant_id, id)
);
-- One open report per customer and product: reporting the same shortage again only repeats it.
CREATE UNIQUE INDEX stock_shortages_open_unique ON stock_shortages (tenant_id, customer_id, product_id) WHERE resolved_at IS NULL;
CREATE INDEX stock_shortages_created_idx ON stock_shortages (tenant_id, created_at);

ALTER TABLE stock_shortages ENABLE ROW LEVEL SECURITY;
ALTER TABLE stock_shortages FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_policy ON stock_shortages
    FOR ALL
    USING (tenant_id = nullif(current_setting('app.current_tenant', true), '')::uuid)
    WITH CHECK (tenant_id = nullif(current_setting('app.current_tenant', true), '')::uuid);
