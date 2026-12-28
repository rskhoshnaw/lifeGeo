-- Plan step 5.138 (docs/LEGACY-IMPORT.md): old payments and invoices imported from a file into the customer ledger.
-- A row that came from the old program carries its source id (the document number there). The same file can be sent again:
-- a source id that is already in the ledger is skipped. Such a row has no order and no payment of ours behind it.
ALTER TABLE customer_ledger ADD COLUMN legacy_source_id text CHECK (char_length(legacy_source_id) BETWEEN 1 AND 60);
ALTER TABLE customer_ledger ADD CONSTRAINT customer_ledger_legacy_rule CHECK (legacy_source_id IS NULL OR (order_id IS NULL AND payment_id IS NULL));
CREATE UNIQUE INDEX customer_ledger_legacy_source_uniq ON customer_ledger (tenant_id, legacy_source_id) WHERE legacy_source_id IS NOT NULL;
