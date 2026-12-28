-- Plan step 5.166 (docs/ERP-DESIGN.md): what was earned on every product of every delivered order and approved return, in the base currency at the rate of that day. Only reading.
-- Goods that came back broken keep their cost, because they were lost. missing: the purchase price or the rate is not known, so cost (or sales) is too low.
CREATE FUNCTION sale_lines(p_tenant uuid, p_company uuid, p_from date, p_to date)
RETURNS TABLE (order_id uuid, product_id uuid, customer_id uuid, seller_id uuid, warehouse_id uuid, day date, quantity numeric, sales numeric, cost numeric, missing boolean) LANGUAGE sql STABLE AS $$
    WITH sold AS (
        SELECT o.id, o.customer_id, o.created_by, o.warehouse_id, o.currency, (h.at AT TIME ZONE 'Asia/Baghdad')::date AS day
        FROM (SELECT x.order_id, min(x.occurred_at) AS at FROM order_status_history x WHERE x.tenant_id = p_tenant AND x.status = 'delivered' GROUP BY 1) h
        JOIN orders o ON o.tenant_id = p_tenant AND o.id = h.order_id AND o.status = 'delivered' JOIN warehouses w ON w.tenant_id = p_tenant AND w.id = o.warehouse_id AND w.kind = 'company'
        WHERE (h.at AT TIME ZONE 'Asia/Baghdad')::date BETWEEN p_from AND p_to
    ), sold_rate AS (SELECT s.*, CASE WHEN s.currency = 'IQD' THEN 1 ELSE exchange_rate_on(p_tenant, p_company, s.day) END AS rate FROM sold s)
    SELECT s.id, i.product_id, s.customer_id, s.created_by, s.warehouse_id, s.day, i.quantity, round(i.amount * coalesce(s.rate, 0), 3), coalesce(c.cost, 0), s.rate IS NULL OR c.cost IS NULL OR c.missing
    FROM sold_rate s
    JOIN LATERAL (SELECT x.product_id, sum(coalesce(x.delivered_quantity, x.prepared_quantity, x.quantity)) AS quantity, sum(round(coalesce(x.delivered_quantity, x.prepared_quantity, x.quantity) * x.unit_price, 3)) AS amount
                  FROM order_items x WHERE x.tenant_id = p_tenant AND x.order_id = s.id GROUP BY 1) i ON true
    LEFT JOIN LATERAL (SELECT -sum(v.value) AS cost, bool_or(v.value IS NULL) AS missing FROM stock_movements m LEFT JOIN stock_movement_values v ON v.tenant_id = m.tenant_id AND v.movement_id = m.id
                       WHERE m.tenant_id = p_tenant AND m.ref_id = s.id AND m.ref_type = 'order' AND m.product_id = i.product_id) c ON true
    UNION ALL
    SELECT r.order_id, i.product_id, r.customer_id, coalesce(o.created_by, r.created_by), r.warehouse_id, r.day, -i.quantity, -round(i.line_total * coalesce(r.rate, 0), 3), -coalesce(c.cost, 0), r.rate IS NULL OR (i.destination = 'warehouse' AND c.cost IS NULL)
    FROM (SELECT x.*, (x.decided_at AT TIME ZONE 'Asia/Baghdad')::date AS day, CASE WHEN x.currency = 'IQD' THEN 1 ELSE exchange_rate_on(p_tenant, p_company, (x.decided_at AT TIME ZONE 'Asia/Baghdad')::date) END AS rate
          FROM returns x WHERE x.tenant_id = p_tenant AND x.status = 'approved') r
    JOIN return_items i ON i.tenant_id = p_tenant AND i.return_id = r.id AND i.decision = 'approved' LEFT JOIN orders o ON o.tenant_id = p_tenant AND o.id = r.order_id
    LEFT JOIN warehouses w ON w.tenant_id = p_tenant AND w.id = o.warehouse_id
    LEFT JOIN LATERAL (SELECT sum(v.value) AS cost FROM stock_movements m JOIN stock_movement_values v ON v.tenant_id = m.tenant_id AND v.movement_id = m.id
                       WHERE m.tenant_id = p_tenant AND m.ref_id = r.id AND m.ref_type = 'return' AND m.product_id = i.product_id) c ON true
    WHERE r.day BETWEEN p_from AND p_to AND w.kind IS DISTINCT FROM 'wholesaler';
$$;
