-- Provinces (plan step 5.78, owner request 2026-11-29): a province groups cities, for statistics and work. ADDITIVE and deliberately NOT a level of the places tree: cities stay the roots of the
-- tree (city -> neighbourhood -> street -> alley), so nothing that reads, picks, imports or exports places changes. A province is its own small list, and a city may point to one province
-- (places.province_id, only for places of kind city, empty until the sales manager assigns it). The province of a customer is the province of his city.
CREATE TABLE provinces (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id uuid NOT NULL REFERENCES tenants(id),
    name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 160),
    name_ckb text CHECK (char_length(name_ckb) <= 160),
    name_ar text CHECK (char_length(name_ar) <= 160),
    name_en text CHECK (char_length(name_en) <= 160),
    created_by uuid,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (tenant_id, id)
);
CREATE UNIQUE INDEX provinces_name_unique ON provinces (tenant_id, lower(btrim(name)));

ALTER TABLE provinces ENABLE ROW LEVEL SECURITY;
ALTER TABLE provinces FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_policy ON provinces
    FOR ALL
    USING (tenant_id = nullif(current_setting('app.current_tenant', true), '')::uuid)
    WITH CHECK (tenant_id = nullif(current_setting('app.current_tenant', true), '')::uuid);

ALTER TABLE places ADD COLUMN province_id uuid;
ALTER TABLE places ADD CONSTRAINT places_province_fk FOREIGN KEY (tenant_id, province_id) REFERENCES provinces(tenant_id, id);
ALTER TABLE places ADD CONSTRAINT places_province_only_for_a_city CHECK (province_id IS NULL OR kind = 'city');
CREATE INDEX places_province_idx ON places (tenant_id, province_id) WHERE province_id IS NOT NULL;
