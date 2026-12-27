"""Checks a customer-ledger import file before anything is written (plan step 5.137).

Read-only: it never touches a database. Input is UTF-8 (a BOM is accepted); the old program's cp1256 export is converted in step 3.

Usage: python scripts/legacy/check_ledger_csv.py <file.csv>
Exit code 0 when the file is valid, 1 when there are errors (each printed with its line number).
"""
import csv
import datetime
import decimal
import sys

HEADER = ["source_id", "date", "customer_code", "entry_kind", "currency", "amount", "note"]
KINDS = {"invoice", "payment", "return_credit", "refund", "adjustment"}
CURRENCIES = {"IQD", "USD"}
MAX_NOTE = 500
# The sign is set by the kind: invoice and refund add to what the customer owes, payment and return_credit reduce it.
# Only an adjustment carries its own sign in the file.
POSITIVE_KINDS = {"invoice", "refund"}
NEGATIVE_KINDS = {"payment", "return_credit"}


def check(rows_text):
    """rows_text is the whole file as text. Returns a list of (line_number, message)."""
    errors = []
    reader = csv.reader(rows_text.splitlines(keepends=False))
    rows = list(reader)
    if not rows:
        return [(1, "the file is empty")]
    if rows[0] != HEADER:
        return [(1, "the header must be exactly: " + ",".join(HEADER))]
    seen = {}
    for number, row in enumerate(rows[1:], start=2):
        if not any(cell.strip() for cell in row):
            continue
        if len(row) != len(HEADER):
            errors.append((number, f"expected {len(HEADER)} columns, found {len(row)}"))
            continue
        source_id, date, customer, kind, currency, amount, note = (cell.strip() for cell in row)
        if not source_id or len(source_id) > 60:
            errors.append((number, "source_id is required (at most 60 characters)"))
        elif source_id in seen:
            errors.append((number, f"duplicate source_id {source_id} (first at line {seen[source_id]})"))
        else:
            seen[source_id] = number
        try:
            datetime.date.fromisoformat(date)
        except ValueError:
            errors.append((number, f"date must be yyyy-mm-dd, got {date!r}"))
        if not customer or len(customer) > 40:
            errors.append((number, "customer_code is required (at most 40 characters)"))
        if kind not in KINDS:
            errors.append((number, f"entry_kind must be one of {sorted(KINDS)}, got {kind!r}"))
        if currency not in CURRENCIES:
            errors.append((number, f"currency must be IQD or USD, got {currency!r}"))
        try:
            value = decimal.Decimal(amount)
            if not value.is_finite():
                raise decimal.InvalidOperation
        except decimal.InvalidOperation:
            errors.append((number, f"amount must be a number, got {amount!r}"))
            value = None
        if value is not None:
            if value == 0:
                errors.append((number, "amount must not be zero"))
            elif kind in POSITIVE_KINDS | NEGATIVE_KINDS and value < 0:
                errors.append((number, f"amount of a {kind} must be positive; the kind gives the sign"))
            elif value.as_tuple().exponent < -3:
                errors.append((number, "amount has more than 3 decimal places"))
        if len(note) > MAX_NOTE:
            errors.append((number, f"note is longer than {MAX_NOTE} characters"))
    return errors


def main(argv):
    if len(argv) != 2:
        print(__doc__)
        return 2
    with open(argv[1], encoding="utf-8-sig", newline="") as handle:
        errors = check(handle.read())
    for number, message in errors:
        print(f"line {number}: {message}")
    print("OK" if not errors else f"{len(errors)} error(s)")
    return 0 if not errors else 1


if __name__ == "__main__":
    sys.exit(main(sys.argv))
