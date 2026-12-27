-- Plan step 5.101 (INVOICES-PLAN, owner 2026-11-30 / 2026-12-27): at finalizing, the warehouse manager enters for every line the batch (دسته)
-- and its expiry day, the order gets its payment type (cash or credit) and an invoice number. The number is given once, at the first finalizing,
-- and never changes: one series per warehouse and per year, starting at 10000 (invoice_counters: last_number is the number last given).
-- A re-finalizing keeps the number. Nothing here changes stock or accounting (the bonus leaves the warehouse at the hand-over, as before).
ALTER TABLE order_items
    ADD COLUMN batch_number text CHECK (batch_number IS NULL OR char_length(btrim(batch_number)) BETWEEN 1 AND 40),
    ADD COLUMN expiry_date date;

ALTER TABLE orders
    ADD COLUMN payment_type text NOT NULL DEFAULT 'credit' CHECK (payment_type IN ('cash', 'credit')),
    ADD COLUMN invoice_year integer CHECK (invoice_year IS NULL OR invoice_year BETWEEN 2000 AND 2200),
    ADD COLUMN invoice_number bigint CHECK (invoice_number IS NULL OR invoice_number >= 10000);

CREATE TABLE invoice_counters (
    tenant_id uuid NOT NULL REFERENCES tenants(id),
    warehouse_id uuid NOT NULL,
    year integer NOT NULL,
    last_number bigint NOT NULL,
    PRIMARY KEY (tenant_id, warehouse_id, year),
    FOREIGN KEY (tenant_id, warehouse_id) REFERENCES warehouses(tenant_id, id)
);

ALTER TABLE invoice_counters ENABLE ROW LEVEL SECURITY;
ALTER TABLE invoice_counters FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_policy ON invoice_counters FOR ALL
    USING (tenant_id = nullif(current_setting('app.current_tenant', true), '')::uuid)
    WITH CHECK (tenant_id = nullif(current_setting('app.current_tenant', true), '')::uuid);
