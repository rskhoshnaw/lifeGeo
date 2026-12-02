-- Plan step 5.111 (owner request 2026-12-02): every customer of type Wholesaler is a place orders can go to, without anybody creating a warehouse for it.
-- The warehouse of kind 'wholesaler' (migration 0082 links it to the customer) is now made and kept up to date by the database itself:
--   * a customer of type Wholesaler gets a wholesaler warehouse (code MZ-<customer code>) with the customer's name, city (the place of kind city at or above his place),
--     address and phone; when the customer changes, the warehouse follows;
--   * an archived customer, or one whose type is no longer Wholesaler, makes the warehouse inactive; it becomes active again with the customer.
-- Warehouses that were made by hand keep their code; only name, city (when the customer has one), address, phone and status follow the customer.
CREATE OR REPLACE FUNCTION sync_wholesaler_warehouse() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    v_city uuid;
    v_warehouse uuid;
    v_code text;
    v_active boolean := NEW.type = 'Wholesaler' AND NEW.archived_at IS NULL;
BEGIN
    SELECT id INTO v_warehouse FROM warehouses WHERE tenant_id = NEW.tenant_id AND customer_id = NEW.id;
    IF v_warehouse IS NULL AND NOT v_active THEN
        RETURN NEW;
    END IF;

    WITH RECURSIVE up AS (
        SELECT p.id, p.parent_id, p.kind FROM places p WHERE p.tenant_id = NEW.tenant_id AND p.id = NEW.place_id
        UNION ALL
        SELECT p.id, p.parent_id, p.kind FROM places p JOIN up ON p.tenant_id = NEW.tenant_id AND p.id = up.parent_id)
    SELECT id INTO v_city FROM up WHERE kind = 'city' LIMIT 1;

    IF v_warehouse IS NULL THEN
        v_code := left('MZ-' || NEW.code, 40);
        IF EXISTS (SELECT 1 FROM warehouses WHERE tenant_id = NEW.tenant_id AND code = v_code) THEN
            v_code := left('MZ-' || NEW.code, 31) || '-' || left(NEW.id::text, 8);
        END IF;
        INSERT INTO warehouses (tenant_id, code, name, kind, customer_id, city_id, address, phone, status)
        VALUES (NEW.tenant_id, v_code, left(btrim(NEW.name), 160), 'wholesaler', NEW.id, v_city,
                nullif(left(btrim(NEW.address), 300), ''), nullif(left(btrim(NEW.phone), 40), ''), 'active');
    ELSE
        UPDATE warehouses SET
            name = left(btrim(NEW.name), 160),
            city_id = coalesce(v_city, city_id),
            address = coalesce(nullif(left(btrim(NEW.address), 300), ''), address),
            phone = coalesce(nullif(left(btrim(NEW.phone), 40), ''), phone),
            status = CASE WHEN v_active THEN 'active' ELSE 'inactive' END,
            updated_at = now()
        WHERE tenant_id = NEW.tenant_id AND id = v_warehouse;
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER customers_sync_wholesaler_warehouse
    AFTER INSERT OR UPDATE OF type, name, place_id, phone, address, archived_at ON customers
    FOR EACH ROW EXECUTE FUNCTION sync_wholesaler_warehouse();

-- The wholesalers that are in the customer list already.
UPDATE customers SET type = type WHERE type = 'Wholesaler';
