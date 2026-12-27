#!/usr/bin/env python3
"""Read-only study of the exports of the company's current accounting program
(docs/LEGACY-IMPORT.md, step 5.124). It never touches a database and never writes
inside the repository: it prints a report and, with --out DIR, writes the report and
a customer-name suggestion file to DIR (keep DIR outside the repository: it holds
company data).

    python scripts/legacy/analyze_exports.py FILE_OR_DIR [...] [--out DIR]
"""
import argparse, csv, io, os, re, sys
from collections import Counter, defaultdict

ENC = "cp1256"

# What each export looks like, found from its header (names as the program writes them).
KINDS = {
    "invoices": {"بطاقة زبون", "الصافي", "مدفوعات"},
    "items": {"رقم الفاتورة", "اسم العميل", "المندوب"},
    "profit": {"الربح", "التكلفة", "نسبة الربح"},
    "stock": {"الكمية الداخلة", "الكمية الخارجة", "الرمز"},
    "totals": {"سعر الشراء", "سعر بيع", "هدايا ادخال"},
}
KIND_ORDER = ["totals", "items", "invoices", "profit", "stock"]  # most specific first

# Words typed into «بيان» that are not part of a customer name.
NOISE = [
    r"نيت\s*برايس", r"نت\s*برايس", r"net\s*price", r"بدون\s*خصم", r"خصم\s*\d+\s*%?",
    r"\d+\s*%", r"كاش\s*باك\s*\d*", r"\bفرى\b", r"\bفري\b", r"استرجاع", r"استرجع",
    r"مواد\s*اكسباير", r"اكسباير", r"\bكاش\b", r"\bآجل\b",
]
GENERIC_CARD_RE = re.compile(r"^\s*بيع\s*نقد[يى]")
# Arabic/Persian/Kurdish look-alikes → one form; diacritics and tatweel dropped.
FOLD = str.maketrans({"ي": "ی", "ى": "ی", "ك": "ک", "ۆ": "و", "أ": "ا", "إ": "ا", "آ": "ا", "ـ": ""})
DIACRITICS = re.compile("[\u064b-\u065f\u0670]")
# The noise words are matched on folded text (normalize_name) and on the typed text (clean_label).
NOISE_FOLDED_RE = re.compile("|".join(NOISE).translate(FOLD), re.IGNORECASE)
NOISE_TYPED_RE = re.compile("|".join(NOISE).replace("ي", "[يیى]").replace("ك", "[كک]"), re.IGNORECASE)


def decode(raw: bytes) -> str:
    try:
        return raw.decode("utf-8-sig")
    except UnicodeDecodeError:
        return raw.decode(ENC, errors="replace")


def read_table(path):
    """Rows as dicts. Extra trailing fields (the programs end each line with a comma)
    are ignored; a short row is padded."""
    with open(path, "rb") as f:
        text = decode(f.read())
    rows = list(csv.reader(io.StringIO(text)))
    rows = [r for r in rows if any(c.strip() for c in r)]
    if not rows:
        return [], []
    header = [h.strip() for h in rows[0]]
    while header and header[-1] == "":
        header.pop()
    out = []
    for r in rows[1:]:
        r = r + [""] * (len(header) - len(r))
        out.append({h: r[i].strip() for i, h in enumerate(header)})
    return header, out


def kind_of(header):
    cols = set(header)
    for k in KIND_ORDER:
        if KINDS[k] <= cols:
            return k
    return None


def num(s):
    s = (s or "").replace(",", "").strip()
    try:
        return float(s)
    except ValueError:
        return None


def iso_date(s):
    """2023-01-31 or 31/01/2023 → 2023-01-31; anything else → None."""
    s = (s or "").strip()
    m = re.fullmatch(r"(\d{4})-(\d{2})-(\d{2})", s)
    if m:
        return s
    m = re.fullmatch(r"(\d{1,2})/(\d{1,2})/(\d{4})", s)
    if m:
        return f"{m[3]}-{int(m[2]):02d}-{int(m[1]):02d}"
    return None


def normalize_name(text):
    """Key used to group the spellings of one real customer typed in «بيان»."""
    t = DIACRITICS.sub("", text or "").translate(FOLD)
    t = NOISE_FOLDED_RE.sub(" ", t)
    t = re.sub(r"[\\/|،,;:\-_()]+", " ", t)
    t = re.sub(r"\s+", " ", t).strip().lower()
    return t


def clean_label(text):
    """Readable name: the typed text minus the marker words, first part before a slash."""
    t = NOISE_TYPED_RE.sub(" ", text or "")
    t = re.sub(r"\s+", " ", re.split(r"[\\/|]", t)[0]).strip(" -_,;:")
    return t


def is_generic_card(name):
    return bool(GENERIC_CARD_RE.match(name or ""))


def analyze_invoices(rows):
    docs = Counter(r.get("النوع", "") for r in rows)
    cards = Counter(r.get("بطاقة زبون", "") for r in rows)
    generic = {c for c in cards if is_generic_card(c)}
    dates = sorted(d for d in (iso_date(r.get("التاريخ")) for r in rows) if d)
    bad_dates = sum(1 for r in rows if not iso_date(r.get("التاريخ")))
    with_bayan = sum(1 for r in rows if r.get("البيان"))
    on_generic = sum(1 for r in rows if r.get("بطاقة زبون") in generic)
    on_generic_with = sum(1 for r in rows if r.get("بطاقة زبون") in generic and r.get("البيان"))
    return {
        "rows": len(rows), "docs": docs, "cards": len(cards), "generic_cards": sorted(generic),
        "dates": (dates[0], dates[-1]) if dates else None, "bad_dates": bad_dates,
        "currency": Counter(r.get("العملة", "") for r in rows),
        "payment": Counter(r.get("طريقة الدفع", "") for r in rows),
        "warehouses": Counter(r.get("مخزون", "") for r in rows),
        "with_bayan": with_bayan, "on_generic": on_generic, "on_generic_with_bayan": on_generic_with,
        "negative_or_nan": sum(1 for r in rows if num(r.get("الصافي")) is None),
    }


def suggest_customers(rows):
    """For every invoice on a generic card, group the «بيان» texts by normalized key.
    Returns [(key, label, count, variants, cards)] biggest first; nothing is merged for real."""
    groups = defaultdict(lambda: {"n": 0, "variants": Counter(), "cards": Counter()})
    for r in rows:
        card, bayan = r.get("بطاقة زبون", ""), r.get("البيان", "")
        if not bayan or not is_generic_card(card):
            continue
        key = normalize_name(bayan)
        if not key:
            continue
        g = groups[key]
        g["n"] += 1
        g["variants"][bayan] += 1
        g["cards"][card] += 1
    out = []
    for key, g in groups.items():
        label = clean_label(g["variants"].most_common(1)[0][0]) or key
        out.append((key, label, g["n"], dict(g["variants"]), dict(g["cards"])))
    out.sort(key=lambda x: -x[2])
    return out


def analyze_items(rows):
    return {
        "rows": len(rows), "docs": Counter(r.get("النوع", "") for r in rows),
        "warehouses": Counter(r.get("المستودع", "") for r in rows),
        "reps": Counter(r.get("المندوب", "") for r in rows),
        "products": len({r.get("بطاقة مادة", "") for r in rows}),
        "dates": _range(rows),
    }


def _range(rows):
    d = sorted(x for x in (iso_date(r.get("التاريخ")) for r in rows) if x)
    return (d[0], d[-1]) if d else None


def analyze_profit(rows):
    bad = 0
    for r in rows:
        pct, cost, total = num(r.get("نسبة الربح")), num(r.get("التكلفة")), num(r.get("اجمالي الفاتورة"))
        if pct is not None and (pct < -100 or pct > 1000):
            bad += 1
        elif cost is not None and total and cost < 0.01 * total:
            bad += 1
    return {"rows": len(rows), "docs": Counter(r.get("النوع", "") for r in rows),
            "dates": _range(rows), "implausible_margin_rows": bad}


def analyze_stock(rows):
    sections = [r["بطاقة مادة"].strip() for r in rows if not r.get("الوحدة")]
    neg = [(r["بطاقة مادة"].strip(), r["الكمية"]) for r in rows if (num(r.get("الكمية")) or 0) < 0]
    return {"rows": len(rows), "sections": sections, "negative_stock_rows": len(neg)}


def analyze_totals(rows):
    gifts = sum(1 for r in rows if (num(r.get("هدايا اخراج")) or 0) > 0)
    return {"rows": len(rows), "rows_with_gift_out": gifts}


ANALYZERS = {"invoices": analyze_invoices, "items": analyze_items, "profit": analyze_profit,
             "stock": analyze_stock, "totals": analyze_totals}


def render(results, suggestions):
    L = ["# Legacy export study (read only)", ""]
    for path, kind, info in results:
        L += [f"## {os.path.basename(path)} — {kind or 'unknown layout'}", ""]
        if not info:
            L += ["Header not recognised; nothing read.", ""]
            continue
        for k, v in info.items():
            if isinstance(v, Counter):
                v = ", ".join(f"{a or '(empty)'}: {b}" for a, b in v.most_common(12))
            elif isinstance(v, list):
                v = ", ".join(map(str, v[:12])) + (" …" if len(v) > 12 else "")
            L.append(f"- {k}: {v}")
        L.append("")
    if suggestions is not None:
        merged = sum(1 for s in suggestions if len(s[3]) > 1)
        L += ["## Customer names typed in the invoice note (بيان) on generic cards", "",
              f"- distinct normalized names: {len(suggestions)}; names with several spellings: {merged}",
              "- nothing is merged; the old names stay as they are (owner 2026-12-27). "
              "See suggestions.csv for a later, manual or assisted merge.", ""]
    return "\n".join(L)


def collect(paths):
    files = []
    for p in paths:
        if os.path.isdir(p):
            files += [os.path.join(p, f) for f in sorted(os.listdir(p)) if f.lower().endswith(".csv")]
        else:
            files.append(p)
    return files


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("paths", nargs="+")
    ap.add_argument("--out", help="directory for report.md and suggestions.csv (outside the repository)")
    a = ap.parse_args(argv)
    results, suggestions = [], None
    for path in collect(a.paths):
        header, rows = read_table(path)
        kind = kind_of(header)
        info = ANALYZERS[kind](rows) if kind else None
        results.append((path, kind, info))
        if kind == "invoices":
            suggestions = (suggestions or []) + suggest_customers(rows)
    report = render(results, suggestions)
    print(report)
    if a.out:
        root = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
        out = os.path.abspath(a.out)
        if out == root or out.startswith(root + os.sep):
            sys.exit("--out must be outside the repository (it would hold company data)")
        os.makedirs(out, exist_ok=True)
        with open(os.path.join(out, "report.md"), "w", encoding="utf-8") as f:
            f.write(report)
        with open(os.path.join(out, "suggestions.csv"), "w", encoding="utf-8-sig", newline="") as f:
            w = csv.writer(f)
            w.writerow(["key", "suggested_name", "invoices", "spellings", "generic_cards"])
            for key, label, n, variants, cards in suggestions or []:
                w.writerow([key, label, n, " | ".join(variants), " | ".join(cards)])


if __name__ == "__main__":
    main()
