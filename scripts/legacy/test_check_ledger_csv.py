import os
import unittest

from check_ledger_csv import HEADER, check

HERE = os.path.dirname(os.path.abspath(__file__))
TEMPLATE = os.path.join(HERE, "templates", "ledger_import_template.csv")


def text(*rows):
    return "\n".join([",".join(HEADER), *rows]) + "\n"


class LedgerTemplateTests(unittest.TestCase):
    def test_the_shipped_template_is_valid(self):
        with open(TEMPLATE, encoding="utf-8-sig", newline="") as handle:
            self.assertEqual([], check(handle.read()))

    def test_header_must_match_exactly(self):
        errors = check("source_id,date\nA,2026-01-01\n")
        self.assertEqual(1, errors[0][0])
        self.assertIn("header", errors[0][1])

    def test_duplicate_source_id_is_reported_on_the_second_line(self):
        errors = check(text("A,2026-01-01,C1,invoice,IQD,10,", "A,2026-01-02,C1,invoice,IQD,10,"))
        self.assertEqual([(3, "duplicate source_id A (first at line 2)")], errors)

    def test_bad_date_currency_kind_and_amount_are_reported(self):
        messages = [m for _, m in check(text(
            "A,2026-13-01,C1,invoice,IQD,10,",
            "B,2026-01-01,C1,sale,IQD,10,",
            "C,2026-01-01,C1,invoice,EUR,10,",
            "D,2026-01-01,C1,invoice,IQD,abc,",
        ))]
        self.assertTrue(any("date must be" in m for m in messages))
        self.assertTrue(any("entry_kind" in m for m in messages))
        self.assertTrue(any("currency" in m for m in messages))
        self.assertTrue(any("amount must be a number" in m for m in messages))

    def test_the_kind_gives_the_sign_except_for_adjustments(self):
        self.assertEqual([], check(text("A,2026-01-01,C1,adjustment,IQD,-5,")))
        self.assertIn("must be positive", check(text("A,2026-01-01,C1,payment,IQD,-5,"))[0][1])
        self.assertIn("must not be zero", check(text("A,2026-01-01,C1,adjustment,IQD,0,"))[0][1])

    def test_too_many_decimals_and_long_note_are_reported(self):
        messages = [m for _, m in check(text("A,2026-01-01,C1,invoice,IQD,1.2345,", "B,2026-01-01,C1,invoice,IQD,1,x" + "y" * 500))]
        self.assertTrue(any("3 decimal" in m for m in messages))
        self.assertTrue(any("note is longer" in m for m in messages))

    def test_wrong_column_count_is_reported_and_blank_lines_are_skipped(self):
        errors = check(text("A,2026-01-01,C1,invoice,IQD", "", "B,2026-01-01,C1,invoice,IQD,1,"))
        self.assertEqual([(2, "expected 7 columns, found 5")], errors)


if __name__ == "__main__":
    unittest.main()
