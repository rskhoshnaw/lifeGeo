import os, sys, tempfile, unittest
sys.path.insert(0, os.path.dirname(__file__))
import analyze_exports as a

INV = ("#,النوع,التاريخ,تم التسديد,طريقة الدفع,بطاقة زبون,الاجمالي,الصافي,مدفوعات,المتبقي,البيان,مخزون,الرقم,العملة\r\n"
       '"1","مبيع 1","2025-01-02","","آجل","بيع نقدى هةولير","1,000","1,000","0","1,000","صيدلية الرسل / نيت برايس","مخزن كركوك","1","دينار",\r\n'
       '"2","مبيع 1","2025-01-03","","آجل","بيع نقدى هةولير","500","500","0","500","صيدلیة الرسل","مخزن كركوك","2","دينار",\r\n'
       '"3","مبيع 1","2025-01-04","","آجل","مذخر ألف","900","900","900","0","","مخزن دهوك","3","دولار",\r\n')


def write(d, name, text):
    p = os.path.join(d, name)
    with open(p, "wb") as f:
        f.write(text.encode("cp1256", errors="replace") if "cp" in name else text.encode("utf-8"))
    return p


class T(unittest.TestCase):
    def test_kind_and_trailing_comma(self):
        with tempfile.TemporaryDirectory() as d:
            p = write(d, "inv.csv", INV)
            h, rows = a.read_table(p)
            self.assertEqual(a.kind_of(h), "invoices")
            self.assertEqual(len(rows), 3)
            self.assertEqual(rows[0]["بطاقة زبون"], "بيع نقدى هةولير")

    def test_cp1256_file(self):
        with tempfile.TemporaryDirectory() as d:
            p = os.path.join(d, "x.csv")
            with open(p, "wb") as f:
                f.write("النوع,بطاقة زبون,الصافي,مدفوعات\r\nمبيع,مذخر,5,0\r\n".encode("cp1256"))
            h, rows = a.read_table(p)
            self.assertEqual(rows[0]["بطاقة زبون"], "مذخر")

    def test_noise_words_and_spellings_group(self):
        self.assertEqual(a.normalize_name("صيدلية الرسل / نيت برايس"), a.normalize_name("صيدلیة الرسل"))
        self.assertNotEqual(a.normalize_name("صيدلية الرسل"), a.normalize_name("صيدلية شار"))

    def test_only_generic_cards_are_suggested(self):
        with tempfile.TemporaryDirectory() as d:
            _, rows = a.read_table(write(d, "inv.csv", INV))
            s = a.suggest_customers(rows)
            self.assertEqual(len(s), 1)
            self.assertEqual(s[0][2], 2)           # two spellings, one customer
            self.assertEqual(len(s[0][3]), 2)

    def test_dates(self):
        self.assertEqual(a.iso_date("15/02/2023"), "2023-02-15")
        self.assertEqual(a.iso_date("2023-02-15"), "2023-02-15")
        self.assertIsNone(a.iso_date("X X"))

    def test_out_inside_repo_is_refused(self):
        with tempfile.TemporaryDirectory() as d:
            p = write(d, "inv.csv", INV)
            with self.assertRaises(SystemExit):
                a.main([p, "--out", os.path.join(os.path.dirname(__file__), "tmp-out")])

    def test_profit_flags_impossible_margin(self):
        rows = [{"نسبة الربح": "267382.52", "التكلفة": "57.2", "اجمالي الفاتورة": "153000"},
                {"نسبة الربح": "50", "التكلفة": "500", "اجمالي الفاتورة": "1000"}]
        self.assertEqual(a.analyze_profit(rows)["implausible_margin_rows"], 1)


if __name__ == "__main__":
    unittest.main()
