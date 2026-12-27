-- Owner request 2026-12-27 (plan step 5.101 / invoice finalizing): the bonus a product may be given, as a percentage of the ordered quantity
-- (e.g. 10 = one free unit for every ten). Optional: null = no limit set, nothing is marked. When a finalized order gives more bonus than this
-- percentage the line is shown in red (the server still accepts it; the manager decides).
ALTER TABLE products ADD COLUMN bonus_percent numeric(5, 2) CHECK (bonus_percent IS NULL OR (bonus_percent >= 0 AND bonus_percent <= 100));
