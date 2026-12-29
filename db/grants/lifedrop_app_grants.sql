-- Least-privilege table grants for the API runtime role (plan step 0.9).
-- Idempotent; apply after migrations with the schema on search_path. The role must stay
-- NOSUPERUSER NOBYPASSRLS so tenant RLS applies. DeploymentRehearsalTests applies this same
-- file (with a temporary role name) and exercises every endpoint group through it.
-- audit_logs: SELECT/INSERT only; the append-only trigger also blocks UPDATE/DELETE/TRUNCATE.
-- auth_login_audit: read to count recent wrong passwords (plan step 5.177).
GRANT SELECT ON
    auth_login_audit, tenants, users, roles, role_permissions, user_roles, devices, refresh_tokens,
    customers, audit_logs, visits, regions, teams, team_members, visit_reports, visit_location_events, visit_status_history, shifts, tracking_points, customer_visit_windows, places, notifications, products, city_prices, customer_discounts, warehouses, order_counters, invoice_counters, orders, order_items, warehouse_staff, order_status_history, payment_counters, payments, sample_counters, sample_distributions, visit_report_details, follow_ups, alerts, shift_summaries, payment_history, push_tokens, platform_audit_logs, saved_reports, report_runs, form_fields, visit_custom_answers
TO lifedrop_app;

GRANT INSERT ON
    user_roles, audit_logs, auth_login_audit, devices, refresh_tokens,
    customers, visits, regions, teams, team_members, visit_reports, visit_location_events, visit_status_history, shifts, tracking_points, customer_visit_windows, places, notifications, products, city_prices, customer_discounts, warehouses, order_counters, invoice_counters, orders, order_items, warehouse_staff, order_status_history, payment_counters, payments, sample_counters, sample_distributions, visit_report_details, follow_ups, alerts, shift_summaries, payment_history, push_tokens
TO lifedrop_app;

GRANT UPDATE ON devices, refresh_tokens, visits, teams, team_members, customers, visit_reports, shifts, visit_location_events, places, notifications, products, city_prices, customer_discounts, warehouses, order_counters, invoice_counters, orders, order_items, payment_counters, payments, sample_counters, sample_distributions, visit_report_details, follow_ups, alerts TO lifedrop_app;

GRANT UPDATE ON push_tokens, saved_reports, form_fields, visit_custom_answers TO lifedrop_app;
GRANT DELETE ON saved_reports, report_runs TO lifedrop_app;
-- Step 3.1: only the platform endpoints (Super Admin of the platform company) create and change companies.
GRANT INSERT ON tenants, users, roles, role_permissions, platform_audit_logs, saved_reports, report_runs, form_fields, visit_custom_answers TO lifedrop_app;
GRANT UPDATE ON tenants TO lifedrop_app;
GRANT DELETE ON push_tokens TO lifedrop_app;
GRANT DELETE ON team_members, customer_visit_windows, warehouse_staff, tracking_points TO lifedrop_app;
-- Step 3.4: message channels (the user links and unlinks only their own channel; the code row is replaced and removed).
GRANT SELECT, INSERT, UPDATE, DELETE ON user_channels, channel_link_codes TO lifedrop_app;
-- Step 4.33: the shift alert settings of a company (read by the scan, changed by the sales manager).
GRANT SELECT, INSERT, UPDATE ON shift_alert_settings TO lifedrop_app;
-- Step 4.37: a manager removes a role from a user (DELETE /users/{id}/roles/{roleId}).
GRANT DELETE ON user_roles TO lifedrop_app;
-- Step 4.38: roles built in the panel (create, change permissions, delete).
GRANT UPDATE ON roles TO lifedrop_app;
GRANT DELETE ON roles, role_permissions TO lifedrop_app;
-- Step 4.39: a manager gives a device a label and deletes (hides) it.
-- (devices already has UPDATE)
-- Step 4.40: product photos (read by their random key without a company; written by managers).
GRANT SELECT, INSERT, UPDATE, DELETE ON product_photos TO lifedrop_app;
-- Step 4.42: a manager ticks "hide prices" on a region.
GRANT UPDATE ON regions TO lifedrop_app;
-- Managers change a user e-mail, password, active flag and city (PUT /users/{id}/...); tenant RLS still applies.
GRANT UPDATE ON users TO lifedrop_app;
-- Step 5.5: sales targets (set and cleared by managers; read for the targets report).
GRANT SELECT, INSERT, UPDATE, DELETE ON sales_targets TO lifedrop_app;
-- Step 5.7: marketing templates, campaigns and the message queue.
GRANT SELECT, INSERT, UPDATE ON marketing_templates TO lifedrop_app;
GRANT SELECT, INSERT ON marketing_campaigns TO lifedrop_app;
GRANT SELECT, INSERT, UPDATE ON marketing_messages TO lifedrop_app;
-- Step 5.8: plan templates (a week of visits saved as a pattern).
GRANT SELECT, INSERT, DELETE ON plan_templates TO lifedrop_app;
GRANT SELECT, INSERT, DELETE ON plan_template_items TO lifedrop_app;
-- Step 5.10: connection-error reports from the mobile app (listed by managers, deleted after 40 days).
GRANT SELECT, INSERT, DELETE ON client_error_reports TO lifedrop_app;
-- Step 5.17: the state of the phone during a shift (one row per shift, replaced at every report).
GRANT SELECT, INSERT, UPDATE ON shift_health TO lifedrop_app;
-- Step 5.30: feedback from the field (a manager answers and sets the status; photos and answers are only added).
GRANT SELECT, INSERT, UPDATE ON feedback TO lifedrop_app;
GRANT SELECT, INSERT ON feedback_replies, feedback_photos TO lifedrop_app;
-- Step 5.35: a warehouse per city with its own stock (set, never deleted).
GRANT SELECT, INSERT, UPDATE ON warehouse_stock TO lifedrop_app;
-- Step 5.53: the copy of the old single stock figures (read-only for the program).
GRANT SELECT ON legacy_stock_backup TO lifedrop_app;
-- Step 5.54: customer returns (a return and its lines are written; nothing is deleted).
GRANT SELECT, INSERT, UPDATE ON returns TO lifedrop_app;
GRANT SELECT, INSERT ON return_items TO lifedrop_app;
GRANT SELECT, INSERT, UPDATE ON return_counters TO lifedrop_app;
-- Step 5.55: pictures of the goods on a return (only added and read).
GRANT SELECT, INSERT ON return_photos TO lifedrop_app;
-- Step 5.56: damaged and expired goods held apart in a warehouse, and the history of write-offs into it.
GRANT SELECT, INSERT, UPDATE ON warehouse_damaged_stock TO lifedrop_app;
GRANT SELECT, INSERT ON warehouse_writeoffs TO lifedrop_app;
GRANT UPDATE ON return_items TO lifedrop_app;
-- Step 5.59: the cities of a sales person (replaced as a whole, so rows are inserted and deleted).
GRANT SELECT, INSERT, DELETE ON user_cities TO lifedrop_app;
-- Step 5.60: transfers of goods between warehouses (a transfer is closed by updating it; the lines get their received quantity).
GRANT SELECT, INSERT, UPDATE ON stock_transfers, stock_transfer_counters TO lifedrop_app;
GRANT SELECT, INSERT, UPDATE ON stock_transfer_items TO lifedrop_app;
-- Step 5.67: the warehouse that serves each city (replaced per warehouse, so rows are inserted, updated and deleted).
GRANT SELECT, INSERT, UPDATE, DELETE ON city_warehouses TO lifedrop_app;
-- Step 5.76: sales targets per city (set, changed and cleared).
GRANT SELECT, INSERT, UPDATE, DELETE ON city_targets TO lifedrop_app;
-- Step 5.78: provinces (created, renamed, deleted when empty); the link of a city to its province is a column of places (UPDATE already granted).
GRANT SELECT, INSERT, UPDATE, DELETE ON provinces TO lifedrop_app;
-- Step 5.94: stock shortages reported in the field (reported, marked as solved).
GRANT SELECT, INSERT, UPDATE ON stock_shortages TO lifedrop_app;
-- Step 5.128: the stock history and the customer account. Both are append-only (rows are added, never changed or removed);
-- stock_batches is the current quantity per batch and expiry, so it is updated.
GRANT SELECT, INSERT ON stock_movements, customer_ledger TO lifedrop_app;
GRANT SELECT, INSERT, UPDATE ON stock_batches TO lifedrop_app;
-- Step 5.147: the foundation of the accounting. The settings are only read and made with their defaults (the start of the accounting comes in step 5.160); a rate is only added.
GRANT SELECT, INSERT, UPDATE ON companies TO lifedrop_app;
GRANT SELECT, INSERT ON accounting_settings, exchange_rates, fiscal_periods TO lifedrop_app;
-- Step 5.148: the general ledger. Posted entries are only added; a draft can be changed and thrown away; an account changes only its name and state (a trigger keeps the rest).
-- UPDATE on fiscal_periods is what PostgreSQL asks for the lock an entry takes on its month (closing a month comes in step 5.149).
GRANT SELECT, INSERT ON journal_entries, journal_lines TO lifedrop_app;
GRANT SELECT, INSERT, UPDATE ON gl_accounts, document_counters TO lifedrop_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON journal_drafts TO lifedrop_app;
GRANT UPDATE ON fiscal_periods TO lifedrop_app;
-- Step 5.149: the history of closing and reopening a month is only added to.
GRANT SELECT, INSERT ON fiscal_period_events TO lifedrop_app;
-- Step 5.150: cash boxes and bank accounts; a transfer is only added.
GRANT SELECT, INSERT, UPDATE ON money_accounts TO lifedrop_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON money_account_defaults TO lifedrop_app;
GRANT SELECT, INSERT ON money_transfers TO lifedrop_app;
GRANT SELECT, INSERT ON expenses, bank_reconciliation_lines TO lifedrop_app;
GRANT SELECT, INSERT, UPDATE ON bank_reconciliations TO lifedrop_app;
-- Steps 5.151-5.153: suppliers, purchase orders and goods receipts. Ledgers, events and receipts are only added.
GRANT SELECT, INSERT, UPDATE ON suppliers, purchase_orders TO lifedrop_app;
-- Step 5.163: the queue of approvals; a decision is only added.
GRANT SELECT, INSERT, UPDATE ON approval_rules, approval_requests TO lifedrop_app;
GRANT SELECT, INSERT, UPDATE ON work_rules, work_requests TO lifedrop_app;
GRANT SELECT, INSERT, DELETE ON work_rule_roles TO lifedrop_app;
GRANT SELECT, INSERT, UPDATE ON cheques TO lifedrop_app;
GRANT SELECT, INSERT ON cheque_events TO lifedrop_app;
GRANT SELECT, INSERT, UPDATE ON document_templates TO lifedrop_app;
GRANT SELECT, INSERT ON document_checks TO lifedrop_app;
GRANT SELECT, INSERT, UPDATE ON document_shares TO lifedrop_app;
-- Steps 5.172-5.176: what somebody keeps for himself, the commission rates, and signatures (only added).
GRANT SELECT, INSERT, UPDATE, DELETE ON order_drafts, saved_views TO lifedrop_app;
GRANT SELECT, INSERT, DELETE ON notification_mutes TO lifedrop_app;
GRANT SELECT, INSERT, UPDATE ON commission_rates TO lifedrop_app;
GRANT SELECT, INSERT ON delivery_signatures TO lifedrop_app;
GRANT SELECT, INSERT ON approval_decisions TO lifedrop_app;
-- Step 5.164: credit terms of the customers.
GRANT SELECT, INSERT, UPDATE ON customer_credit_terms TO lifedrop_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON purchase_order_items TO lifedrop_app;
GRANT SELECT, INSERT ON supplier_ledger, purchase_order_events, goods_receipts, goods_receipt_items TO lifedrop_app;
-- Steps 5.154-5.157: costs of the goods, bills, payments and returns of suppliers. product_costs is a running value; everything else is only added (a payment is decided once).
GRANT SELECT, INSERT, UPDATE ON product_costs, supplier_payments TO lifedrop_app;
GRANT SELECT, INSERT ON stock_movement_values, product_cost_events, supplier_bills, supplier_bill_items, landed_costs, supplier_returns, supplier_return_items TO lifedrop_app;
-- Steps 5.158-5.159: which row of the program made which journal entry; only added.
GRANT SELECT, INSERT ON gl_postings TO lifedrop_app;
-- Step 5.160: starting (and in an emergency stopping) the accounting; its history is only added to.
GRANT UPDATE ON accounting_settings TO lifedrop_app;
GRANT SELECT, INSERT ON accounting_starts TO lifedrop_app;
