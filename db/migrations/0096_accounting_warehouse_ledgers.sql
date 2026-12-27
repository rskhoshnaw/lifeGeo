-- Plan step 5.128 (owner 2026-12-27: build the accounting and warehouse tables and relations before the next features).
-- Three new ledgers. Nothing reads or writes them yet: the next steps fill them (see docs/ERP-SCHEMA.md). Existing tables are not changed.
--   stock_movements : every change of a warehouse's counted stock, with the balance after it (the history behind warehouse_stock).
--   stock_batches   : the batches (دسته) of a product in a warehouse, each with its expiry day; FEFO picking and expiry alerts read it.
--   customer_ledger : the customer's account in one currency: invoices (debit), payments and returns (credit), refunds and adjustments.
-- Amounts: positive = more stock in / customer owes more (debit); negative = out / customer credited.

CREATE TABLE stock_movements (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id uuid NOT NULL REFERENCES tenants(id),
    warehouse_id uuid NOT NULL,
    product_id uuid NOT NULL,
    kind text NOT NULL CHECK (kind IN ('count', 'receive', 'issue', 'transfer_out', 'transfer_in', 'return_in', 'damage', 'writeoff', 'adjust', 'bonus_out', 'delivery_back')),
    quantity numeric(18, 3) NOT NULL CHECK (quantity <> 0),
    balance_after numeric(18, 3) NOT NULL CHECK (balance_after >= 0),
    batch_number text CHECK (batch_number IS NULL OR char_length(btrim(batch_number)) BETWEEN 1 AND 40),
    expiry_date date,
    ref_type text CHECK (ref_type IS NULL OR char_length(ref_type) <= 40),
    ref_id uuid,
    note text CHECK (char_length(note) <= 500),
    actor_id uuid,
    created_at timestamptz NOT NULL DEFAULT now(),
    FOREIGN KEY (tenant_id, warehouse_id) REFERENCES warehouses(tenant_id, id),
    FOREIGN KEY (tenant_id, product_id) REFERENCES products(tenant_id, id)
);
CREATE INDEX stock_movements_product_idx ON stock_movements (tenant_id, warehouse_id, product_id, created_at);

CREATE TABLE stock_batches (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id uuid NOT NULL REFERENCES tenants(id),
    warehouse_id uuid NOT NULL,
    product_id uuid NOT NULL,
    batch_number text NOT NULL CHECK (char_length(btrim(batch_number)) BETWEEN 1 AND 40),
    expiry_date date NOT NULL,
    quantity numeric(18, 3) NOT NULL CHECK (quantity >= 0),
    updated_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (tenant_id, warehouse_id, product_id, batch_number, expiry_date),
    FOREIGN KEY (tenant_id, warehouse_id) REFERENCES warehouses(tenant_id, id),
    FOREIGN KEY (tenant_id, product_id) REFERENCES products(tenant_id, id)
);

CREATE TABLE customer_ledger (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id uuid NOT NULL REFERENCES tenants(id),
    customer_id uuid NOT NULL,
    currency text NOT NULL CHECK (currency IN ('IQD', 'USD')),
    entry_kind text NOT NULL CHECK (entry_kind IN ('invoice', 'payment', 'return_credit', 'refund', 'adjustment')),
    amount numeric(18, 3) NOT NULL CHECK (amount <> 0),
    order_id uuid,
    payment_id uuid,
    note text CHECK (char_length(note) <= 500),
    created_by uuid,
    created_at timestamptz NOT NULL DEFAULT now(),
    FOREIGN KEY (tenant_id, customer_id) REFERENCES customers(tenant_id, id)
);
CREATE INDEX customer_ledger_customer_idx ON customer_ledger (tenant_id, customer_id, currency, created_at);

ALTER TABLE stock_movements ENABLE ROW LEVEL SECURITY;
ALTER TABLE stock_movements FORCE ROW LEVEL SECURITY;
ALTER TABLE stock_batches ENABLE ROW LEVEL SECURITY;
ALTER TABLE stock_batches FORCE ROW LEVEL SECURITY;
ALTER TABLE customer_ledger ENABLE ROW LEVEL SECURITY;
ALTER TABLE customer_ledger FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_policy ON stock_movements FOR ALL
    USING (tenant_id = nullif(current_setting('app.current_tenant', true), '')::uuid)
    WITH CHECK (tenant_id = nullif(current_setting('app.current_tenant', true), '')::uuid);
CREATE POLICY tenant_isolation_policy ON stock_batches FOR ALL
    USING (tenant_id = nullif(current_setting('app.current_tenant', true), '')::uuid)
    WITH CHECK (tenant_id = nullif(current_setting('app.current_tenant', true), '')::uuid);
CREATE POLICY tenant_isolation_policy ON customer_ledger FOR ALL
    USING (tenant_id = nullif(current_setting('app.current_tenant', true), '')::uuid)
    WITH CHECK (tenant_id = nullif(current_setting('app.current_tenant', true), '')::uuid);
