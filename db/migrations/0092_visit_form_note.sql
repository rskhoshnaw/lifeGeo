-- Plan step 5.114 (owner request 2026-12-03): a free "Note" (ckb: تێبینی, fa: توضیحات) on the specialised visit form, for everything the other fields do not cover.
ALTER TABLE visit_report_details ADD COLUMN note text CHECK (char_length(note) BETWEEN 1 AND 1000);
