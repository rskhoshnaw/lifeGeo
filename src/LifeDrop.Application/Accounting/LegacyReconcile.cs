using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using LifeDrop.Application.Roles;
using LifeDrop.Domain.Common;

namespace LifeDrop.Application.Accounting;

// Plan step 5.139 (docs/LEGACY-IMPORT.md): compares the ledger with the balances the old program shows, customer by customer and currency.
// Read only: it writes nothing. The file has the header customer_code,currency,expected_balance (positive = the customer owes). Only the system admin may use it.
public sealed class LegacyReconcile(ILegacyLedgerStore store, IPermissionStore permissions)
{
    public const string Header = "customer_code,currency,expected_balance";
    private static readonly string[] Currencies = ["IQD", "USD"];

    public async Task<(LegacyImportOutcome Outcome, LegacyReconcileResult? Result)> ReconcileAsync(TenantId tenantId, UserId actorId, string csv, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(csv);
        if (tenantId.IsEmpty || actorId.IsEmpty || !await permissions.HasPermissionAsync(tenantId, actorId, PermissionKeys.SystemAdmin, cancellationToken))
            return (LegacyImportOutcome.Forbidden, null);
        if (csv.Length > LegacyLedgerImport.MaxChars) return (LegacyImportOutcome.InvalidData, null);

        var records = LegacyLedgerImport.ParseCsv(csv).Where(r => r.Any(c => c.Trim().Length > 0)).ToList();
        if (records.Count == 0 || string.Join(",", records[0].Select(c => c.Trim())) != Header)
            return (LegacyImportOutcome.Success, new LegacyReconcileResult([], 0, [new LegacyLedgerError(1, "the header must be exactly: " + Header)]));

        var errors = new List<LegacyLedgerError>();
        var expected = new Dictionary<(string Code, string Currency), (int Line, decimal Amount)>();
        var lineNumber = 1;
        foreach (var record in records.Skip(1))
        {
            lineNumber++;
            if (record.Count != 3) { errors.Add(new(lineNumber, $"expected 3 columns, found {record.Count}")); continue; }
            var code = record[0].Trim();
            var currency = record[1].Trim();
            var text = record[2].Trim();
            if (code.Length is 0 or > 40) errors.Add(new(lineNumber, "customer_code is required (at most 40 characters)"));
            if (Array.IndexOf(Currencies, currency) < 0) errors.Add(new(lineNumber, $"currency must be IQD or USD, got '{currency}'"));
            if (!decimal.TryParse(text, NumberStyles.AllowLeadingSign | NumberStyles.AllowDecimalPoint, CultureInfo.InvariantCulture, out var amount) || decimal.Round(amount, 3) != amount)
            {
                errors.Add(new(lineNumber, $"expected_balance must be a number with at most 3 decimals, got '{text}'"));
                continue;
            }
            if (code.Length is 0 || Array.IndexOf(Currencies, currency) < 0) continue;
            if (expected.TryGetValue((code, currency), out var first)) errors.Add(new(lineNumber, $"duplicate {code} {currency} (first at line {first.Line})"));
            else expected[(code, currency)] = (lineNumber, amount);
        }
        if (errors.Count > 0) return (LegacyImportOutcome.Success, new LegacyReconcileResult([], 0, errors));

        var totals = await store.BalanceTotalsAsync(tenantId, cancellationToken);
        var unknown = expected.Keys.Select(k => k.Code).Where(c => totals.All(t => t.CustomerCode != c)).Distinct(StringComparer.Ordinal).ToList();
        var knownCodes = unknown.Count == 0 ? new Dictionary<string, Guid>() : await store.FindCustomersAsync(tenantId, unknown, cancellationToken);

        var keys = totals.Select(t => (Code: t.CustomerCode, Currency: t.Currency)).Concat(expected.Keys.Select(k => (Code: k.Code, Currency: k.Currency))).Distinct().OrderBy(k => k.Code, StringComparer.Ordinal).ThenBy(k => k.Currency, StringComparer.Ordinal).ToList();
        var lines = new List<LegacyBalanceLine>(keys.Count);
        foreach (var key in keys)
        {
            var (code, currency) = (key.Code, key.Currency);
            var total = totals.FirstOrDefault(t => t.CustomerCode == code && t.Currency == currency);
            var before = total?.Before ?? 0m;
            var added = total?.LegacyAdded ?? 0m;
            var after = before + added;
            var hasExpected = expected.TryGetValue((code, currency), out var exp);
            string status;
            decimal? difference = null;
            if (total is null && !knownCodes.ContainsKey(code) && !totals.Any(t => t.CustomerCode == code)) status = "unknown_customer";
            else if (!hasExpected) status = "no_expected";
            else
            {
                difference = after - exp.Amount;
                status = difference == 0 ? "ok" : "difference";
            }
            lines.Add(new LegacyBalanceLine(code, currency, before, added, after, hasExpected ? exp.Amount : null, difference, status));
        }
        var differences = lines.Count(l => l.Status != "ok");
        return (LegacyImportOutcome.Success, new LegacyReconcileResult(lines, differences, []));
    }
}
