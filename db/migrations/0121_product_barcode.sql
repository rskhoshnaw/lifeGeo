-- Plan step 5.168: the barcode that is printed on the package. One product has at most one, and two products of a company never the same.
ALTER TABLE products ADD COLUMN barcode text CHECK (barcode ~ '^[0-9A-Za-z.-]{4,40}$');
CREATE UNIQUE INDEX products_barcode_key ON products (tenant_id, barcode) WHERE barcode IS NOT NULL;
