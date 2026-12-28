-- The office for the load test with accounting (plan step 5.169): run after seed-load.sql, on the same THROW-AWAY database.
\set ON_ERROR_STOP on
CREATE FUNCTION pg_temp.lid(kind int, n int) RETURNS uuid LANGUAGE sql IMMUTABLE AS $$ SELECT ('00000000-0000-4000-' || lpad(kind::text, 4, '0') || '-' || lpad(to_hex(n), 12, '0'))::uuid $$;
SELECT set_config('app.current_tenant', pg_temp.lid(1, 1)::text, false);

-- 4 finance manager, 5 keeper of the central warehouse who is also sales manager (goods without a batch need both permissions), 6 driver, each signed in on an approved device
INSERT INTO users (id, tenant_id) SELECT pg_temp.lid(2, n), pg_temp.lid(1, 1) FROM generate_series(4, 6) n;
INSERT INTO user_roles (tenant_id, user_id, role_id)
SELECT pg_temp.lid(1, 1), pg_temp.lid(2, x.n), r.id FROM (VALUES (4, 'FinanceManager'), (5, 'CentralWarehouse'), (5, 'SalesManager'), (6, 'Driver')) x(n, role) JOIN roles r ON r.tenant_id = pg_temp.lid(1, 1) AND r.name = x.role;
INSERT INTO warehouse_staff (tenant_id, warehouse_id, user_id) VALUES (pg_temp.lid(1, 1), pg_temp.lid(12, 1), pg_temp.lid(2, 5));
INSERT INTO devices (id, tenant_id, user_id, device_label, platform, install_id, app_version, secret_hash, status, approved_at)
SELECT pg_temp.lid(4, 100000 + n), pg_temp.lid(1, 1), pg_temp.lid(2, n), 'Office ' || n, 'android', 'office-' || n, '1.0.0', decode(md5('office' || n), 'hex'), 'approved', now() FROM generate_series(4, 6) n;
INSERT INTO refresh_tokens (id, family_id, tenant_id, user_id, device_id, token_hash, expires_at)
SELECT pg_temp.lid(6, 100000 + n), pg_temp.lid(5, 100000 + n), pg_temp.lid(1, 1), pg_temp.lid(2, n), pg_temp.lid(4, 100000 + n), decode(md5('officetoken' || n), 'hex'), now() + interval '30 days' FROM generate_series(4, 6) n;
