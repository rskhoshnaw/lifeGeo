using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using LifeDrop.Application.Roles;
using LifeDrop.Domain.Common;

namespace LifeDrop.Application.Accounting;

// Plan step 5.138 (docs/LEGACY-IMPORT.md, file of step 5.137). Only the system admin may import. Every row is checked first; when any row is wrong nothing is written.
// A source id that is already in the ledger is skipped, so the same file can be sent again. DryRun checks and counts only.
// The sign comes from the kind: invoice and refund add to what the customer owes; payment and return_credit reduce it; an adjustment carries its own sign.
public sealed record LegacyLedgerError(int Line, string Message);

public sealed record LegacyLedgerImportResult(int Total, int ToImport, int AlreadyImported, IReadOnlyList<LegacyLedgerError> Errors, bool DryRun);

// One checked row, with the sign applied. Day is the Iraq day of the document (it is booked at noon Baghdad time).
public sealed record LegacyLedgerInsert(string SourceId, DateOnly Day, Guid CustomerId, string Currency, string Kind, decimal SignedAmount, string? Note);

public interface ILegacyLedgerStore
{
    Task<IReadOnlyDictionary<string, Guid>> FindCustomersAsync(TenantId tenantId, IReadOnlyCollection<string> codes, CancellationToken cancellationToken);
    Task<IReadOnlySet<string>> ExistingSourceIdsAsync(TenantId tenantId, IReadOnlyCollection<string> sourceIds, CancellationToken cancellationToken);
    // Ledger totals per customer code and currency: Before = rows without a legacy source id, LegacyAdded = rows from the legacy import.
    Task<IReadOnlyList<LegacyBalanceTotal>> BalanceTotalsAsync(TenantId tenantId, CancellationToken cancellationToken);
    // Writes all rows in one transaction, with one audit row for the import.
    Task InsertAsync(TenantId tenantId, UserId actorId, IReadOnlyList<LegacyLedgerInsert> rows, CancellationToken cancellationToken);
}

public enum LegacyImportOutcome { Success, Forbidden, InvalidData }

public sealed record LegacyBalanceTotal(string CustomerCode, string Currency, decimal Before, decimal LegacyAdded);

// Plan step 5.139: one customer and currency after the import. Status: ok | difference | no_expected | unknown_customer.
public sealed record LegacyBalanceLine(string CustomerCode, string Currency, decimal Before, decimal LegacyAdded, decimal After, decimal? Expected, decimal? Difference, string Status);

public sealed record LegacyReconcileResult(IReadOnlyList<LegacyBalanceLine> Lines, int Differences, IReadOnlyList<LegacyLedgerError> Errors);

public sealed class LegacyLedgerImport(ILegacyLedgerStore store, IPermissionStore permissions)
{
    public const int MaxRows = 5000;
    public const int MaxChars = 2_000_000;
    public const string Header = "source_id,date,customer_code,entry_kind,currency,amount,note";
    private static readonly string[] Kinds = ["invoice", "payment", "return_credit", "refund", "adjustment"];
    private static readonly string[] Currencies = ["IQD", "USD"];

    public async Task<(LegacyImportOutcome Outcome, LegacyLedgerImportResult? Result)> ImportAsync(TenantId tenantId, UserId actorId, string csv, bool dryRun, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(csv);
        if (tenantId.IsEmpty || actorId.IsEmpty || !await permissions.HasPermissionAsync(tenantId, actorId, PermissionKeys.SystemAdmin, cancellationToken))
            return (LegacyImportOutcome.Forbidden, null);
        if (csv.Length > MaxChars) return (LegacyImportOutcome.InvalidData, null);

        var records = ParseCsv(csv).Where(r => r.Any(c => c.Trim().Length > 0)).ToList();
        if (records.Count == 0 || string.Join(",", records[0].Select(c => c.Trim())) != Header)
            return (LegacyImportOutcome.Success, new LegacyLedgerImportResult(0, 0, 0, [new LegacyLedgerError(1, "the header must be exactly: " + Header)], dryRun));
        var data = records.Skip(1).ToList();
        if (data.Count > MaxRows) return (LegacyImportOutcome.InvalidData, null);

        var errors = new List<LegacyLedgerError>();
        var checkedRows = new List<(int Line, string SourceId, DateOnly Day, string Code, string Kind, string Currency, decimal Signed, string? Note)>();
        var seen = new Dictionary<string, int>(StringComparer.Ordinal);
        var lineNumber = 1;
        foreach (var record in records.Skip(1))
        {
            lineNumber++;
            if (record.Count != 7) { errors.Add(new(lineNumber, $"expected 7 columns, found {record.Count}")); continue; }
            var f = record.Select(c => c.Trim()).ToArray();
            var (sourceId, date, code, kind, currency, amountText, note) = (f[0], f[1], f[2], f[3], f[4], f[5], f[6]);
            if (sourceId.Length is 0 or > 60) errors.Add(new(lineNumber, "source_id is required (at most 60 characters)"));
            else if (seen.TryGetValue(sourceId, out var first)) errors.Add(new(lineNumber, $"duplicate source_id {sourceId} (first at line {first})"));
            else seen[sourceId] = lineNumber;
            var validDate = DateOnly.TryParseExact(date, "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out var day);
            if (!validDate) errors.Add(new(lineNumber, $"date must be yyyy-mm-dd, got '{date}'"));
            if (code.Length is 0 or > 40) errors.Add(new(lineNumber, "customer_code is required (at most 40 characters)"));
            if (Array.IndexOf(Kinds, kind) < 0) errors.Add(new(lineNumber, "entry_kind must be one of invoice, payment, return_credit, refund, adjustment"));
            if (Array.IndexOf(Currencies, currency) < 0) errors.Add(new(lineNumber, $"currency must be IQD or USD, got '{currency}'"));
            if (note.Length > 500) errors.Add(new(lineNumber, "note is longer than 500 characters"));
            if (!decimal.TryParse(amountText, NumberStyles.AllowLeadingSign | NumberStyles.AllowDecimalPoint, CultureInfo.InvariantCulture, out var amount))
            {
                errors.Add(new(lineNumber, $"amount must be a number, got '{amountText}'"));
                continue;
            }
            if (amount == 0) errors.Add(new(lineNumber, "amount must not be zero"));
            else if (decimal.Round(amount, 3) != amount) errors.Add(new(lineNumber, "amount has more than 3 decimal places"));
            else if (kind is "invoice" or "refund" && amount < 0) errors.Add(new(lineNumber, $"amount of a {kind} must be positive; the kind gives the sign"));
            else if (kind is "payment" or "return_credit" && amount < 0) errors.Add(new(lineNumber, $"amount of a {kind} must be positive; the kind gives the sign"));
            if (!validDate || Array.IndexOf(Kinds, kind) < 0 || Array.IndexOf(Currencies, currency) < 0 || amount == 0) continue;
            var signed = kind is "payment" or "return_credit" ? -Math.Abs(amount) : kind == "adjustment" ? amount : Math.Abs(amount);
            checkedRows.Add((lineNumber, sourceId, day, code, kind, currency, signed, note.Length == 0 ? null : note));
        }
        if (errors.Count > 0) return (LegacyImportOutcome.Success, new LegacyLedgerImportResult(data.Count, 0, 0, errors, dryRun));

        var customers = await store.FindCustomersAsync(tenantId, checkedRows.Select(r => r.Code).Distinct(StringComparer.Ordinal).ToList(), cancellationToken);
        foreach (var row in checkedRows.Where(r => !customers.ContainsKey(r.Code)))
            errors.Add(new(row.Line, $"unknown customer_code '{row.Code}'"));
        if (errors.Count > 0) return (LegacyImportOutcome.Success, new LegacyLedgerImportResult(data.Count, 0, 0, errors, dryRun));

        var existing = await store.ExistingSourceIdsAsync(tenantId, checkedRows.Select(r => r.SourceId).ToList(), cancellationToken);
        var toInsert = checkedRows.Where(r => !existing.Contains(r.SourceId))
            .Select(r => new LegacyLedgerInsert(r.SourceId, r.Day, customers[r.Code], r.Currency, r.Kind, r.Signed, r.Note)).ToList();
        var alreadyImported = checkedRows.Count - toInsert.Count;
        if (!dryRun && toInsert.Count > 0) await store.InsertAsync(tenantId, actorId, toInsert, cancellationToken);
        return (LegacyImportOutcome.Success, new LegacyLedgerImportResult(data.Count, toInsert.Count, alreadyImported, [], dryRun));
    }

    // RFC 4180 style: quoted fields may hold commas, line breaks and doubled quotes. Both CRLF and LF end a line.
    public static List<List<string>> ParseCsv(string text)
    {
        var records = new List<List<string>>();
        var record = new List<string>();
        var field = new StringBuilder();
        var quoted = false;
        for (var i = 0; i < text.Length; i++)
        {
            var c = text[i];
            if (quoted)
            {
                if (c == '"' && i + 1 < text.Length && text[i + 1] == '"') { field.Append('"'); i++; }
                else if (c == '"') quoted = false;
                else field.Append(c);
            }
            else if (c == '"') quoted = true;
            else if (c == ',') { record.Add(field.ToString()); field.Clear(); }
            else if (c == '\r' && i + 1 < text.Length && text[i + 1] == '\n') continue;
            else if (c is '\n' or '\r') { record.Add(field.ToString()); field.Clear(); records.Add(record); record = new List<string>(); }
            else field.Append(c);
        }
        if (field.Length > 0 || record.Count > 0) { record.Add(field.ToString()); records.Add(record); }
        return records;
    }
}
