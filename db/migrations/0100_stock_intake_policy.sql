-- Plan step 5.140 (owner decision 2026-12-27): only products that track expiry (tracks_expiry) need a batch and an expiry date.
-- Products without one (for example goods with no expiry) keep working without a batch and need no manager approval.
-- warehouses.intake_policy: manager_approval (default; goods without a batch leave only with the manager's approval) or require_batch
-- (goods that track expiry must come in with a batch and an expiry date). The intake rule itself comes in step 5.140b.
ALTER TABLE products ADD COLUMN tracks_expiry boolean NOT NULL DEFAULT false;
ALTER TABLE warehouses ADD COLUMN intake_policy text NOT NULL DEFAULT 'manager_approval' CHECK (intake_policy IN ('manager_approval', 'require_batch'));
