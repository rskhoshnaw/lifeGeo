-- Plan step 5.177: an account is locked for a short while after too many wrong passwords. The failures are read from auth_login_audit, which exists already;
-- a manager ends the lock by setting login_unlocked_at (only failures after it count).
ALTER TABLE users ADD COLUMN login_unlocked_at timestamptz;

CREATE INDEX auth_login_audit_recent_idx ON auth_login_audit (tenant_id, email_sha256, occurred_at);
