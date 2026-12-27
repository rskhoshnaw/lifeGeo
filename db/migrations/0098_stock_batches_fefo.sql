-- Plan step 5.132 (owner 2026-12-27: stock history and batches from every warehouse operation; goods leave by first-expiry-first, FEFO).
--   1. Existing counted stock becomes one batch per product and warehouse: batch 'NOBATCH' with expiry 9999-12-31, so FEFO sends it last.
--      Each such row gets one opening 'count' movement, so the history adds up to warehouse_stock from the start.
--   2. stock_move(): the only way the code changes counted stock from now on. It changes warehouse_stock and the batches in one step and writes
--      one stock_movements row per batch it touches, with the balance after it.
--        delta > 0 : the goods go into one batch (p_batch / p_expiry, else NOBATCH).
--        delta < 0 : the goods leave from the batches with the earliest expiry_date first (then batch_number); never more than the stock held.
--      It returns the signed quantity really moved, so the caller can refuse a shortage. p_create = true creates the stock row when missing (a count or a
--      transfer in); false leaves a warehouse that does not count the product alone (returns and hand-overs did that before).
--   SECURITY INVOKER (default): row-level security of the caller's tenant applies. Grants: the table grants in lifedrop_app_grants.sql already cover it.

INSERT INTO stock_batches (tenant_id, warehouse_id, product_id, batch_number, expiry_date, quantity)
SELECT s.tenant_id, s.warehouse_id, s.product_id, 'NOBATCH', DATE '9999-12-31', s.quantity
FROM warehouse_stock s WHERE s.quantity > 0;

INSERT INTO stock_movements (tenant_id, warehouse_id, product_id, kind, quantity, balance_after, batch_number, expiry_date, note)
SELECT s.tenant_id, s.warehouse_id, s.product_id, 'count', s.quantity, s.quantity, 'NOBATCH', DATE '9999-12-31', 'opening balance (migration 0098)'
FROM warehouse_stock s WHERE s.quantity > 0;

CREATE FUNCTION stock_move(
    p_tenant uuid, p_warehouse uuid, p_product uuid, p_delta numeric, p_kind text, p_actor uuid,
    p_ref_type text, p_ref_id uuid, p_batch text, p_expiry date, p_create boolean, p_note text)
RETURNS numeric
LANGUAGE plpgsql
AS $$
DECLARE
    v_before numeric;
    v_untracked numeric;
    v_running numeric;
    v_moved numeric := 0;
    v_left numeric;
    v_piece numeric;
    v_row record;
BEGIN
    IF p_delta IS NULL THEN
        RETURN 0;
    END IF;
    IF p_create THEN
        INSERT INTO warehouse_stock (tenant_id, warehouse_id, product_id, quantity, updated_by)
        VALUES (p_tenant, p_warehouse, p_product, 0, p_actor)
        ON CONFLICT (tenant_id, warehouse_id, product_id) DO NOTHING;
    END IF;
    SELECT quantity INTO v_before FROM warehouse_stock
    WHERE tenant_id = p_tenant AND warehouse_id = p_warehouse AND product_id = p_product FOR UPDATE;
    IF NOT FOUND OR p_delta = 0 THEN
        RETURN 0;
    END IF;
    -- Counted stock that no batch covers (a row written without batches) is first recorded as a NOBATCH batch with an 'adjust' movement,
    -- so the same rules apply and the history adds up to the balance again.
    SELECT v_before - coalesce(sum(b.quantity), 0) INTO v_untracked FROM stock_batches b
    WHERE b.tenant_id = p_tenant AND b.warehouse_id = p_warehouse AND b.product_id = p_product;
    IF v_untracked > 0 THEN
        INSERT INTO stock_batches (tenant_id, warehouse_id, product_id, batch_number, expiry_date, quantity)
        VALUES (p_tenant, p_warehouse, p_product, 'NOBATCH', DATE '9999-12-31', v_untracked)
        ON CONFLICT (tenant_id, warehouse_id, product_id, batch_number, expiry_date)
        DO UPDATE SET quantity = stock_batches.quantity + EXCLUDED.quantity, updated_at = now();
        INSERT INTO stock_movements (tenant_id, warehouse_id, product_id, kind, quantity, balance_after, batch_number, expiry_date, note, actor_id)
        VALUES (p_tenant, p_warehouse, p_product, 'adjust', v_untracked, v_before, 'NOBATCH', DATE '9999-12-31',
                'counted stock without a batch recorded as NOBATCH (migration 0098)', p_actor);
    END IF;
    v_running := v_before;

    IF p_delta > 0 THEN
        INSERT INTO stock_batches (tenant_id, warehouse_id, product_id, batch_number, expiry_date, quantity)
        VALUES (p_tenant, p_warehouse, p_product, coalesce(p_batch, 'NOBATCH'), coalesce(p_expiry, DATE '9999-12-31'), p_delta)
        ON CONFLICT (tenant_id, warehouse_id, product_id, batch_number, expiry_date)
        DO UPDATE SET quantity = stock_batches.quantity + EXCLUDED.quantity, updated_at = now();
        v_running := v_running + p_delta;
        INSERT INTO stock_movements (tenant_id, warehouse_id, product_id, kind, quantity, balance_after, batch_number, expiry_date, ref_type, ref_id, note, actor_id)
        VALUES (p_tenant, p_warehouse, p_product, p_kind, p_delta, v_running, coalesce(p_batch, 'NOBATCH'), coalesce(p_expiry, DATE '9999-12-31'), p_ref_type, p_ref_id, p_note, p_actor);
        v_moved := p_delta;
    ELSE
        v_left := least(-p_delta, v_before);
        FOR v_row IN
            SELECT b.batch_number, b.expiry_date, b.quantity FROM stock_batches b
            WHERE b.tenant_id = p_tenant AND b.warehouse_id = p_warehouse AND b.product_id = p_product AND b.quantity > 0
            ORDER BY b.expiry_date ASC, b.batch_number ASC
            FOR UPDATE
        LOOP
            EXIT WHEN v_left <= 0;
            v_piece := least(v_left, v_row.quantity);
            UPDATE stock_batches SET quantity = quantity - v_piece, updated_at = now()
            WHERE tenant_id = p_tenant AND warehouse_id = p_warehouse AND product_id = p_product
              AND batch_number = v_row.batch_number AND expiry_date = v_row.expiry_date;
            v_running := v_running - v_piece;
            INSERT INTO stock_movements (tenant_id, warehouse_id, product_id, kind, quantity, balance_after, batch_number, expiry_date, ref_type, ref_id, note, actor_id)
            VALUES (p_tenant, p_warehouse, p_product, p_kind, -v_piece, v_running, v_row.batch_number, v_row.expiry_date, p_ref_type, p_ref_id, p_note, p_actor);
            v_left := v_left - v_piece;
            v_moved := v_moved - v_piece;
        END LOOP;
    END IF;

    UPDATE warehouse_stock SET quantity = quantity + v_moved, updated_at = now(), updated_by = p_actor
    WHERE tenant_id = p_tenant AND warehouse_id = p_warehouse AND product_id = p_product;
    RETURN v_moved;
END;
$$;
