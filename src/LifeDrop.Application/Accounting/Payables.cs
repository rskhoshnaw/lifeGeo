using LifeDrop.Application.Roles;
using LifeDrop.Application.Visits;
using LifeDrop.Domain.Common;

namespace LifeDrop.Application.Accounting;

// Bills of suppliers, what is paid and what goes back to them (plan steps 5.155-5.157, docs/ERP-DESIGN.md). Only for whoever may see purchase prices.

// A receipt line that a bill can still ask for: Billable pieces, at OrderPrice in Currency.
public sealed record BillableItemDto(Guid ReceiptItemId, Guid ReceiptId, string ReceiptNumber, DateOnly ReceiptDate, string OrderNumber, string Currency, Guid ProductId, string ProductCode, string ProductName, string Unit, string? Batch, decimal Received, decimal Billable, decimal OrderPrice);
public sealed record SupplierBillDto(Guid Id, long Seq, string Number, Guid SupplierId, string SupplierName, string SupplierNumber, DateOnly Date, DateOnly DueDate, string Currency, decimal Total, decimal? Remaining, string? Note, string? CreatedBy, Guid? ReversesId, Guid? ReversedById);
public sealed record SupplierBillItemDto(string ProductCode, string ProductName, string Unit, string ReceiptNumber, string OrderNumber, decimal Quantity, decimal UnitPrice, decimal Amount, decimal OrderPrice, string OrderCurrency);
public sealed record LandedCostDto(string Kind, string ReceiptNumber, decimal Amount, string? Note);
public sealed record SupplierBillDetailDto(SupplierBillDto Bill, IReadOnlyList<SupplierBillItemDto> Items, IReadOnlyList<LandedCostDto> Costs);
public sealed record BillLineRequest(Guid ReceiptItemId, decimal Quantity, decimal UnitPrice);
public sealed record LandedCostRequest(string? Kind, Guid ReceiptId, decimal Amount, string? Note);
// DueDate null: by the payment terms of the supplier.
public sealed record SupplierBillRequest(Guid Id, Guid SupplierId, string? SupplierNumber, DateOnly Date, DateOnly? DueDate, string? Currency, string? Note, IReadOnlyList<BillLineRequest>? Items, IReadOnlyList<LandedCostRequest>? Costs);

public sealed record SupplierPaymentDto(Guid Id, long Seq, string Number, Guid SupplierId, string SupplierName, string? BillNumber, string AccountName, string Currency, decimal Amount, string SettledCurrency, decimal SettledAmount, DateOnly Date, string? Reference, string? Note,
    string Status, string? DecidedBy, DateTimeOffset? DecidedAt, string? DecisionNote, string? CreatedBy, Guid? ReversesId, Guid? ReversedById, string? FirstApprovedBy = null);
// SettledAmount is needed only when the money leaves in another currency than the debt.
public sealed record SupplierPaymentRequest(Guid Id, Guid SupplierId, Guid? BillId, Guid AccountId, decimal Amount, string? SettledCurrency, decimal? SettledAmount, DateOnly Date, string? Reference, string? Note);
public sealed record PaymentDecisionRequest(string? Status, string? Note);

// Amount: what we owed him when the books began; below zero: he owed us.
public sealed record SupplierOpeningRequest(string? Currency, decimal Amount);

// Good and Damaged: what can still go back; Unbilled: how much of it no bill asked for yet; Price: what one piece was billed (or ordered) at.
public sealed record ReturnableItemDto(Guid ReceiptItemId, string ProductCode, string ProductName, string Unit, string? Batch, DateOnly? Expiry, decimal Good, decimal Damaged, decimal Unbilled, decimal InStock, decimal Price, string Currency);
public sealed record SupplierReturnDto(Guid Id, long Seq, string Number, Guid SupplierId, string SupplierName, string ReceiptNumber, string WarehouseName, DateOnly Date, string Reason, string? Note, string Currency, decimal Quantity, decimal Total, string? CreatedBy, Guid? ReversesId, Guid? ReversedById);
public sealed record SupplierReturnItemDto(string ProductCode, string ProductName, string Unit, string? Batch, DateOnly? Expiry, decimal Quantity, decimal Damaged, decimal Billed, decimal UnitPrice, decimal Amount);
public sealed record SupplierReturnDetailDto(SupplierReturnDto Return, IReadOnlyList<SupplierReturnItemDto> Items);
public sealed record ReturnLineRequest(Guid ReceiptItemId, decimal Quantity, decimal Damaged, decimal UnitPrice);
public sealed record SupplierReturnRequest(Guid Id, Guid ReceiptId, DateOnly Date, string? Reason, string? Note, IReadOnlyList<ReturnLineRequest>? Items);

// Owed: open bills of all suppliers; Credit: paid or sent back more than was billed.
public sealed record PayablesDto(string Currency, decimal Owed, decimal Credit, decimal Overdue, decimal DueThisWeek);

public interface IPayablesStore
{
    Task<IReadOnlyList<PayablesDto>> PayablesAsync(TenantId tenantId, DateOnly today, CancellationToken cancellationToken);
    Task<LedgerResult> SetOpeningAsync(TenantId tenantId, UserId actorId, Guid supplierId, string currency, decimal amount, CancellationToken cancellationToken);
    Task<IReadOnlyList<BillableItemDto>> ListBillableAsync(TenantId tenantId, Guid supplierId, CancellationToken cancellationToken);
    Task<IReadOnlyList<SupplierBillDto>> ListBillsAsync(TenantId tenantId, Guid? supplierId, bool onlyOpen, long? before, int limit, CancellationToken cancellationToken);
    Task<SupplierBillDetailDto?> GetBillAsync(TenantId tenantId, Guid billId, CancellationToken cancellationToken);
    Task<LedgerResult> PostBillAsync(TenantId tenantId, UserId actorId, SupplierBillRequest bill, CancellationToken cancellationToken);
    Task<LedgerResult> ReverseBillAsync(TenantId tenantId, UserId actorId, Guid billId, ReverseDocumentRequest request, CancellationToken cancellationToken);
    Task<IReadOnlyList<SupplierPaymentDto>> ListPaymentsAsync(TenantId tenantId, Guid? supplierId, string? status, long? before, int limit, CancellationToken cancellationToken);
    Task<LedgerResult> AskPaymentAsync(TenantId tenantId, UserId actorId, SupplierPaymentRequest payment, CancellationToken cancellationToken);
    Task<LedgerResult> DecidePaymentAsync(TenantId tenantId, UserId actorId, Guid paymentId, string status, string? note, CancellationToken cancellationToken);
    Task<LedgerResult> ReversePaymentAsync(TenantId tenantId, UserId actorId, Guid paymentId, ReverseDocumentRequest request, CancellationToken cancellationToken);
    Task<IReadOnlyList<ReturnableItemDto>?> ListReturnableAsync(TenantId tenantId, Guid receiptId, CancellationToken cancellationToken);
    Task<IReadOnlyList<SupplierReturnDto>> ListReturnsAsync(TenantId tenantId, Guid? supplierId, long? before, int limit, CancellationToken cancellationToken);
    Task<SupplierReturnDetailDto?> GetReturnAsync(TenantId tenantId, Guid returnId, CancellationToken cancellationToken);
    Task<LedgerResult> PostReturnAsync(TenantId tenantId, UserId actorId, SupplierReturnRequest request, CancellationToken cancellationToken);
    Task<LedgerResult> ReverseReturnAsync(TenantId tenantId, UserId actorId, Guid returnId, ReverseDocumentRequest request, CancellationToken cancellationToken);
}

public sealed class Payables(IPayablesStore store, IPermissionStore permissions, TimeProvider clock)
{
    private static readonly string[] Read = [PermissionKeys.CostsRead, PermissionKeys.PurchasingBills, PermissionKeys.FinanceApprove];
    private static readonly string[] Write = [PermissionKeys.PurchasingBills];
    private static readonly string[] CostKinds = ["freight", "customs", "insurance", "handling", "other"];
    private static readonly string[] Reasons = ["damaged", "expired", "wrong_goods", "too_many", "other"];
    private static readonly string[] PaymentStatuses = ["submitted", "approved", "rejected", "cancelled"];
    private const int MaxLines = 300;

    private static string? Clean(string? text) => string.IsNullOrWhiteSpace(text) ? null : text.Trim();
    private static bool IsPrice(decimal value) => value is >= 0 and < 1_000_000_000_000m && decimal.Round(value, 8) == value;
    private DateOnly Today => IraqCalendar.Today(clock);

    private async Task<(LedgerResult, T?)> ReadAsync<T>(TenantId tenantId, UserId actorId, Func<Task<T?>> read, CancellationToken cancellationToken) where T : class =>
        !await permissions.MayAsync(tenantId, actorId, Read, cancellationToken) ? (LedgerResult.Forbidden, null) : await read() is { } value ? (LedgerResult.Success, value) : (LedgerResult.NotFound, null);

    // The permission first, then what is wrong with the request, then the database.
    private async Task<LedgerResult> WriteAsync(TenantId tenantId, UserId actorId, bool valid, Func<Task<LedgerResult>> write, CancellationToken cancellationToken) =>
        !await permissions.MayAsync(tenantId, actorId, Write, cancellationToken) ? LedgerResult.Forbidden : valid ? await write() : LedgerResult.InvalidData;

    private Task<LedgerResult> ReverseAsync(TenantId tenantId, UserId actorId, ReverseDocumentRequest? request, Func<ReverseDocumentRequest, Task<LedgerResult>> write, CancellationToken cancellationToken) =>
        WriteAsync(tenantId, actorId, request is not null && request.Id != Guid.Empty && request.Date <= Today && Clean(request.Reason) is { Length: <= 300 }, () => write(request! with { Reason = Clean(request.Reason) }), cancellationToken);

    public Task<(LedgerResult Result, IReadOnlyList<PayablesDto>? Rows)> PayablesAsync(TenantId tenantId, UserId actorId, CancellationToken cancellationToken) =>
        ReadAsync<IReadOnlyList<PayablesDto>>(tenantId, actorId, async () => await store.PayablesAsync(tenantId, Today, cancellationToken), cancellationToken);

    public Task<(LedgerResult Result, IReadOnlyList<BillableItemDto>? Rows)> ListBillableAsync(TenantId tenantId, UserId actorId, Guid supplierId, CancellationToken cancellationToken) =>
        ReadAsync<IReadOnlyList<BillableItemDto>>(tenantId, actorId, async () => await store.ListBillableAsync(tenantId, supplierId, cancellationToken), cancellationToken);

    public async Task<(LedgerResult Result, IReadOnlyList<SupplierBillDto>? Rows)> ListBillsAsync(TenantId tenantId, UserId actorId, Guid? supplierId, bool? open, long? before, int? limit, CancellationToken cancellationToken) =>
        limit is < 1 or > 200 ? (LedgerResult.InvalidData, null)
            : await ReadAsync<IReadOnlyList<SupplierBillDto>>(tenantId, actorId, async () => await store.ListBillsAsync(tenantId, supplierId, open == true, before, limit ?? 50, cancellationToken), cancellationToken);

    public Task<(LedgerResult Result, SupplierBillDetailDto? Bill)> GetBillAsync(TenantId tenantId, UserId actorId, Guid billId, CancellationToken cancellationToken) =>
        ReadAsync(tenantId, actorId, () => store.GetBillAsync(tenantId, billId, cancellationToken), cancellationToken);

    public Task<LedgerResult> PostBillAsync(TenantId tenantId, UserId actorId, SupplierBillRequest? request, CancellationToken cancellationToken)
    {
        var (items, costs) = (request?.Items ?? [], request?.Costs ?? []);
        var valid = request is not null && request.Id != Guid.Empty && Clean(request.SupplierNumber) is { Length: <= 80 } && request.Date <= Today && !(request.DueDate < request.Date) && Treasury.Currencies.Contains(request.Currency) && !(Clean(request.Note)?.Length > 500)
            && items.Count + costs.Count > 0 && items.Count <= MaxLines && costs.Count <= 50 && items.All(i => Treasury.IsAmount(i.Quantity) && IsPrice(i.UnitPrice)) && items.Select(i => i.ReceiptItemId).Distinct().Count() == items.Count
            && costs.All(c => CostKinds.Contains(c.Kind) && Treasury.IsAmount(c.Amount) && !(Clean(c.Note)?.Length > 200));
        return WriteAsync(tenantId, actorId, valid, () => store.PostBillAsync(tenantId, actorId, request! with { SupplierNumber = Clean(request.SupplierNumber), Note = Clean(request.Note), Items = items, Costs = costs }, cancellationToken), cancellationToken);
    }

    public Task<LedgerResult> SetOpeningAsync(TenantId tenantId, UserId actorId, Guid supplierId, SupplierOpeningRequest? request, CancellationToken cancellationToken) =>
        WriteAsync(tenantId, actorId, request is not null && Treasury.Currencies.Contains(request.Currency) && (request.Amount == 0 || Treasury.IsAmount(Math.Abs(request.Amount))), () => store.SetOpeningAsync(tenantId, actorId, supplierId, request!.Currency!, request.Amount, cancellationToken), cancellationToken);

    public Task<LedgerResult> ReverseBillAsync(TenantId tenantId, UserId actorId, Guid billId, ReverseDocumentRequest? request, CancellationToken cancellationToken) =>
        ReverseAsync(tenantId, actorId, request, r => store.ReverseBillAsync(tenantId, actorId, billId, r, cancellationToken), cancellationToken);

    public async Task<(LedgerResult Result, IReadOnlyList<SupplierPaymentDto>? Rows)> ListPaymentsAsync(TenantId tenantId, UserId actorId, Guid? supplierId, string? status, long? before, int? limit, CancellationToken cancellationToken) =>
        limit is < 1 or > 200 || (status is not null && !PaymentStatuses.Contains(status)) ? (LedgerResult.InvalidData, null)
            : await ReadAsync<IReadOnlyList<SupplierPaymentDto>>(tenantId, actorId, async () => await store.ListPaymentsAsync(tenantId, supplierId, status, before, limit ?? 50, cancellationToken), cancellationToken);

    public Task<LedgerResult> AskPaymentAsync(TenantId tenantId, UserId actorId, SupplierPaymentRequest? request, CancellationToken cancellationToken)
    {
        var valid = request is not null && request.Id != Guid.Empty && request.Date <= Today && Treasury.Currencies.Contains(request.SettledCurrency) && Treasury.IsAmount(request.Amount) && Treasury.IsAmount(request.SettledAmount ?? request.Amount)
            && !(Clean(request.Reference)?.Length > 80) && !(Clean(request.Note)?.Length > 500);
        return WriteAsync(tenantId, actorId, valid,
            () => store.AskPaymentAsync(tenantId, actorId, request! with { SettledAmount = request.SettledAmount ?? request.Amount, Reference = Clean(request.Reference), Note = Clean(request.Note) }, cancellationToken), cancellationToken);
    }

    // approved and rejected are for the approver; cancelled is for whoever asks for payments, while nobody decided.
    public async Task<LedgerResult> DecidePaymentAsync(TenantId tenantId, UserId actorId, Guid paymentId, PaymentDecisionRequest? request, CancellationToken cancellationToken)
    {
        if (!await permissions.MayAsync(tenantId, actorId, request?.Status == "cancelled" ? Write : [PermissionKeys.FinanceApprove], cancellationToken)) return LedgerResult.Forbidden;
        var note = Clean(request?.Note);
        return request?.Status is "approved" or "rejected" or "cancelled" && !(note?.Length > 500) && (request.Status == "approved" || note is not null)
            ? await store.DecidePaymentAsync(tenantId, actorId, paymentId, request.Status, note, cancellationToken) : LedgerResult.InvalidData;
    }

    // Money that was paid comes back into the books only through the approver, as it went out.
    public async Task<LedgerResult> ReversePaymentAsync(TenantId tenantId, UserId actorId, Guid paymentId, ReverseDocumentRequest? request, CancellationToken cancellationToken)
    {
        if (!await permissions.MayAsync(tenantId, actorId, [PermissionKeys.FinanceApprove], cancellationToken)) return LedgerResult.Forbidden;
        return await ReverseAsync(tenantId, actorId, request, r => store.ReversePaymentAsync(tenantId, actorId, paymentId, r, cancellationToken), cancellationToken);
    }

    public Task<(LedgerResult Result, IReadOnlyList<ReturnableItemDto>? Rows)> ListReturnableAsync(TenantId tenantId, UserId actorId, Guid receiptId, CancellationToken cancellationToken) =>
        ReadAsync(tenantId, actorId, () => store.ListReturnableAsync(tenantId, receiptId, cancellationToken), cancellationToken);

    public async Task<(LedgerResult Result, IReadOnlyList<SupplierReturnDto>? Rows)> ListReturnsAsync(TenantId tenantId, UserId actorId, Guid? supplierId, long? before, int? limit, CancellationToken cancellationToken) =>
        limit is < 1 or > 200 ? (LedgerResult.InvalidData, null) : await ReadAsync<IReadOnlyList<SupplierReturnDto>>(tenantId, actorId, async () => await store.ListReturnsAsync(tenantId, supplierId, before, limit ?? 50, cancellationToken), cancellationToken);

    public Task<(LedgerResult Result, SupplierReturnDetailDto? Return)> GetReturnAsync(TenantId tenantId, UserId actorId, Guid returnId, CancellationToken cancellationToken) =>
        ReadAsync(tenantId, actorId, () => store.GetReturnAsync(tenantId, returnId, cancellationToken), cancellationToken);

    public Task<LedgerResult> PostReturnAsync(TenantId tenantId, UserId actorId, SupplierReturnRequest? request, CancellationToken cancellationToken)
    {
        var items = request?.Items ?? [];
        var valid = request is not null && request.Id != Guid.Empty && request.Date <= Today && Reasons.Contains(request.Reason) && !(Clean(request.Note)?.Length > 500) && items.Count is > 0 and <= MaxLines
            && items.All(i => (i.Quantity == 0 || Treasury.IsAmount(i.Quantity)) && (i.Damaged == 0 || Treasury.IsAmount(i.Damaged)) && i.Quantity + i.Damaged > 0 && IsPrice(i.UnitPrice)) && items.Select(i => i.ReceiptItemId).Distinct().Count() == items.Count;
        return WriteAsync(tenantId, actorId, valid, () => store.PostReturnAsync(tenantId, actorId, request! with { Note = Clean(request.Note) }, cancellationToken), cancellationToken);
    }

    public Task<LedgerResult> ReverseReturnAsync(TenantId tenantId, UserId actorId, Guid returnId, ReverseDocumentRequest? request, CancellationToken cancellationToken) =>
        ReverseAsync(tenantId, actorId, request, r => store.ReverseReturnAsync(tenantId, actorId, returnId, r, cancellationToken), cancellationToken);
}
