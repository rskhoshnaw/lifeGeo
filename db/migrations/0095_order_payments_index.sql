-- Plan step 5.105 (accounting, owner 2026-12-27: payment status per invoice, linked by hand): a payment is linked to its invoice (order) by hand
-- when it is recorded (payments.order_id). The paid amount of an invoice is the sum of its incoming payments in the invoice's currency that are
-- collected or confirmed; voided and superseded ones do not count. This index keeps that sum cheap; no data changes.
CREATE INDEX IF NOT EXISTS payments_order_paid_idx ON payments (tenant_id, order_id) WHERE order_id IS NOT NULL AND direction = 'in';
