using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using LifeDrop.Application.Accounting;
using LifeDrop.Application.Catalog;
using LifeDrop.Application.Customers;
using LifeDrop.Application.Roles;
using LifeDrop.Application.Visits;
using LifeDrop.Domain.Common;
using LifeDrop.Domain.Visits;

namespace LifeDrop.Application.Orders;

// Orders and warehouses (plan step 2.2). An order is placed from the rep's app or the panel for one approved customer, optionally for
// a visit, and sent to ONE warehouse chosen by the person who places it. All lines share one currency. The server works out every
// price (general or city price, then the customer's discounts; see PriceCalculator) and stores it on the line with the discounts
// that were applied; the phone never sends a price. "Placed" is true only after the server accepted the order. A retry with the
// same ClientRef returns the order that exists.
// Kind (plan step 5.6): "company" (our own warehouse) or "wholesaler" (a mudhakhar that takes the order to the pharmacy with its own car).
// CityId / CityName: the city the warehouse serves (a place of kind city; owner request 2026-11-13), Address and Phone are optional.
// Plan step 5.59: CustomerId / CustomerName = the customer of type wholesaler that a wholesaler warehouse is.
public sealed record WarehouseDto(Guid Id, string Code, string Name, string Status, string Kind = "company", Guid? CityId = null, string? CityName = null, string? Address = null, string? Phone = null,
    Guid? CustomerId = null, string? CustomerName = null, bool IsDefault = false, string IntakePolicy = "manager_approval");

// Plan step 5.67: the warehouse that serves a city. SetWarehouseCitiesRequest replaces the cities of one warehouse.
public sealed record CityWarehouseDto(Guid CityId, string CityName, Guid WarehouseId, string WarehouseName);
public sealed record SetWarehouseCitiesRequest(IReadOnlyList<Guid>? CityIds);

// The stock of one product in one warehouse; every active product of every active company warehouse is listed, Counted false (quantity 0) until somebody set it.
// Step 5.134: the movement of a product in a warehouse over a period: what was there before, what came in, what went out (negative), and what is left.
public sealed record StockMovementRowDto(Guid WarehouseId, string WarehouseCode, string WarehouseName, Guid ProductId, string ProductCode, string ProductName, string Unit,
    decimal Opening, decimal In, decimal Out, decimal Closing);

// Step 5.135: a batch with stock that expires within the chosen days (expired ones too, with a negative DaysLeft).
public sealed record ExpiringBatchDto(Guid WarehouseId, string WarehouseCode, string WarehouseName, Guid ProductId, string ProductCode, string ProductName, string Unit,
    string BatchNumber, DateOnly ExpiryDate, decimal Quantity, int DaysLeft);

// Step 5.136: one Iraq day and currency of the cash and credit report: sales for cash and on credit (finalized, not cancelled), money received, money paid back.
public sealed record DailyCashRowDto(DateOnly Day, string Currency, decimal CashSales, decimal CreditSales, decimal Received, decimal PaidOut);

public sealed record WarehouseStockDto(Guid WarehouseId, string WarehouseCode, string WarehouseName, Guid? CityId, string? CityName, Guid ProductId, string ProductCode, string ProductName, string Unit, decimal Quantity, bool Counted = true, DateOnly? ExpiryDate = null, decimal? MinStock = null,
    // What the open orders of this warehouse (placed, preparing, ready) will take; Quantity - Reserved is what is free.
    decimal Reserved = 0,
    // The product photo (the key of /product-photos/{key}); the app shows the stock as cards with photos.
    string? PhotoKey = null,
    // Plan step 5.56: damaged and expired goods held apart in this warehouse (not part of Quantity).
    decimal Damaged = 0,
    // The barcode of the product, so a scanner finds it in the stock (step 5.176).
    string? Barcode = null);

// Plan step 5.140b: a count that adds stock may name the batch and its expiry day; the warehouse's intake policy decides whether they are required.
public sealed record SetStockRequest(decimal? Quantity, string? BatchNumber = null, DateOnly? ExpiryDate = null);
// Moves sellable stock into the damaged/expired goods of the warehouse (plan step 5.56). Reason: expired | damaged.
public sealed record WriteOffRequest(decimal? Quantity, string? Reason, string? Note);
// Kind is chosen when the warehouse is created (company when empty) and cannot be changed later: orders may already follow its rules.
public sealed record SaveWarehouseRequest(string? Code, string? Name, string? Status = null, string? Kind = null, Guid? CityId = null, string? Address = null, string? Phone = null, Guid? CustomerId = null, string? IntakePolicy = null);
public sealed record SetUserCitiesRequest(IReadOnlyList<Guid>? CityIds);

public sealed record OrderLineRequest(Guid? ProductId, decimal? Quantity);
public sealed record CreateOrderRequest(Guid? CustomerId, Guid? WarehouseId, Guid? VisitId, Guid? ClientRef, IReadOnlyList<OrderLineRequest>? Items, string? Note = null, bool? DetachVisitIfInvalid = null);
public sealed record CancelOrderRequest(string? Reason);

// Plan step 5.103: checking and finalizing an order. DiscountPercent 0-100 (two decimals) off the whole order; Lines: the bonus (free units, 0 up to a million, three decimals) of each line,
// every line of the order exactly once. Allowed while the order is placed or preparing.
// Plan step 5.101: every line also gets its batch (دسته, 1-40 characters) and its expiry day; PaymentType (cash | credit) is optional (null keeps it).
public sealed record FinalizeLineRequest(int? LineNo, decimal? Bonus, string? BatchNumber = null, DateOnly? ExpiryDate = null);
public sealed record FinalizeOrderRequest(decimal? DiscountPercent, IReadOnlyList<FinalizeLineRequest>? Lines, string? PaymentType = null);

public sealed record OrderLineDto(int LineNo, Guid ProductId, string ProductCode, string ProductName, string Unit, decimal Quantity,
    decimal ListPrice, decimal UnitPrice, decimal LineTotal, IReadOnlyList<AppliedDiscountDto> Discounts,
    // Warehouse work (plan step 2.3): what the warehouse really prepared (null until it says so) and why it was less.
    decimal? PreparedQuantity = null, string? ShortageReason = null,
    // Delivery (plan step 2.4): what the driver really handed over and why it was less than prepared.
    decimal? DeliveredQuantity = null, string? DeliveryReason = null,
    // Plan step 5.103: free units given with the line (the bonus); they go to the customer in addition to Quantity.
    decimal Bonus = 0,
    // Owner request 2026-12-27: the product's bonus percentage now (null = no limit); the line is marked when the bonus is over it.
    decimal? BonusPercent = null,
    // Plan step 5.101 (invoices): the batch (دسته) and its expiry day, entered by the warehouse manager at finalizing; null for an order not finalized yet.
    string? BatchNumber = null, DateOnly? ExpiryDate = null,
    // The product's photo now (the key of /product-photos/{key}), step 5.172: shown beside the line in order details.
    string? PhotoKey = null)
{
    public bool BonusOverLimit => BonusRules.IsOverLimit(Bonus, Quantity, BonusPercent);
}

// One step of an order: the status it moved to, who did it (email) and when. Note: the cancel reason.
public sealed record OrderHistoryDto(string Status, string? ActorEmail, string? Note, DateTimeOffset At,
    // The evidence a driver's step carries (plan step 2.4): the phone's position and the distance to the customer when both are known.
    double? Latitude = null, double? Longitude = null, int? DistanceMeters = null);

// For the driver (plan step 2.4): where to go and who received the goods.
public sealed record DeliveryInfo(string? Phone, string? Address, double? Latitude, double? Longitude, string? ReceiverName, string? DeliveryNote, string? FailureReason);

// Number: "O-000123". Items is empty in a list and filled when one order is read.
public sealed record OrderDto(Guid Id, string Number, Guid CustomerId, string CustomerCode, string CustomerName, Guid? VisitId, Guid WarehouseId,
    string WarehouseName, Guid CreatedBy, string? CreatedByEmail, string Status, string Currency, decimal Total, string? Note, string? CancelReason,
    DateTimeOffset CreatedAt, IReadOnlyList<OrderLineDto> Items,
    // Plan step 2.3: the driver who took the order, and its steps (when one order is read).
    Guid? DriverId = null, string? DriverEmail = null, IReadOnlyList<OrderHistoryDto>? History = null, DeliveryInfo? Delivery = null,
    // Plan step 4.42: the prices are hidden from this reader (every amount is 0).
    bool PricesHidden = false,
    // Plan step 5.103: a percentage off the whole order (Total is the net amount then, GrossTotal the amount before it, null until the order is finalized) and who finalized it.
    decimal DiscountPercent = 0, decimal? GrossTotal = null, DateTimeOffset? FinalizedAt = null, string? FinalizedByEmail = null,
    // Plan step 5.101 (invoices): cash or credit, and the invoice number (one series per warehouse and year from 10000; given at the first finalizing, never changed).
    string PaymentType = "credit", long? InvoiceNumber = null, int? InvoiceYear = null,
    // Plan step 5.105: what the customer has paid for this invoice by hand-linked payments (collected or confirmed, same currency).
    decimal PaidAmount = 0)
{
    // What is still owed (Total is the net amount). Status: unpaid, partial or paid.
    public decimal Balance => Total - PaidAmount;
    public string PaymentStatus => InvoicePayment.StatusOf(Total, PaidAmount);
}

// Plan step 5.168: what the list of orders can be narrowed to. Text: number, customer, invoice, warehouse or person. Payment is of orders that have an invoice. The days are Iraqi days.
public sealed record OrderListFilter(Guid? CustomerId = null, string? Status = null, string? Text = null, Guid? SellerId = null, Guid? DriverId = null, string? Payment = null, DateOnly? From = null, DateOnly? To = null)
{
    public static readonly string[] Statuses = ["placed", "preparing", "ready", "handed_over", "picked_up", "on_the_way", "delivered", "delivery_failed", "cancelled"];
    public bool IsValid => CustomerId != Guid.Empty && SellerId != Guid.Empty && DriverId != Guid.Empty && (Status is null or "dispatched" || Statuses.Contains(Status)) && Payment is null or "paid" or "partial" or "unpaid" && !(From > To) && Text is not { Length: > 100 };
}
// How many orders of the filter are in each status (the status of the filter is not used), and the people of those orders to choose from.
public sealed record OrderStatusCountDto(string Status, long Count);
public sealed record OrderPersonDto(Guid Id, string Email, long Count);
public sealed record OrderCountsDto(long Total, IReadOnlyList<OrderStatusCountDto> Statuses, IReadOnlyList<OrderPersonDto> Sellers, IReadOnlyList<OrderPersonDto> Drivers);

// Plan step 5.105: the payment status of an invoice from its net total and what was paid for it.
public static class InvoicePayment
{
    public static string StatusOf(decimal total, decimal paid) => paid <= 0 ? "unpaid" : paid >= total ? "paid" : "partial";
}

// Replayed: the same ClientRef was sent before and the order that exists is returned.
// VisitDetached: an order saved without internet whose visit was cancelled or failed by the time it arrived is placed without the visit (plan step 2.13).
public sealed record CreatedOrderDto(Guid Id, string Number, string Currency, decimal Total, bool Replayed, bool VisitDetached = false, bool PricesHidden = false,
    // Codes of the products whose quantity is more than the warehouse has free (its stock minus the open orders); the order is placed anyway (owner request 2026-11-13).
    IReadOnlyList<string>? StockWarnings = null,
    // Plan step 5.164: over_limit (with this order he owes more than his credit limit), overdue (an invoice of his is late). The order is placed anyway.
    IReadOnlyList<string>? CreditWarnings = null);

// OutOfStock (plan step 4.41): a product whose stock is tracked has less than the order asks for; nothing is taken.
public enum OrderResult { Success, Forbidden, NotFound, InvalidData, CurrencyMismatch, CustomerNotApproved, Conflict, GpsMocked, OutOfStock, WarehouseNotAllowed, NoCityWarehouse, UnbatchedApprovalRequired, NotFinalized, ApprovalRequired }

// Delivery (plan step 2.4). Location: what the phone knows about where it is (all optional; a fake position is refused).
public sealed record DeliveryLocation(double? Latitude, double? Longitude, double? AccuracyMeters = null, bool IsMocked = false);
public sealed record DeliveryStepRequest(DeliveryLocation? Location = null);
public sealed record DeliveredLineRequest(int? LineNo, decimal? Quantity, string? Reason = null);
public sealed record DeliverRequest(string? ReceiverName, string? Note, IReadOnlyList<DeliveredLineRequest>? Lines, DeliveryLocation? Location = null,
    // Plan step 5.176: the signature of the receiver, a PNG of at most 100 KB as base64. Optional; an app that does not know it delivers as before.
    string? Signature = null);
public sealed record FailDeliveryRequest(string? Reason, DeliveryLocation? Location = null);

// Warehouse work (plan step 2.3). Quantity: what was really prepared (0 up to the ordered quantity); Reason: needed when it is less.
public sealed record PreparedLineRequest(int? LineNo, decimal? Quantity, string? Reason = null);
public sealed record MarkReadyRequest(IReadOnlyList<PreparedLineRequest>? Lines);
// Plan step 5.140: ApproveUnbatched lets the goods that have no expiry date and no batch (NOBATCH) leave; only the warehouse manager or the sales manager may send it.
public sealed record HandOverRequest(Guid? DriverId, bool? ApproveUnbatched = null);
public sealed record StaffMemberDto(Guid UserId, string? Email);
public sealed record AddStaffRequest(Guid? UserId);
// WarehouseIds: the warehouses the driver is staff of (plan step 5.102: the list for an order shows the drivers of its warehouse first).
public sealed record DriverDto(Guid Id, string? Email, IReadOnlyList<Guid>? WarehouseIds = null);

// The order with prices already worked out, ready to be written.
public sealed record PricedLine(Guid ProductId, string ProductCode, string ProductName, string Unit, decimal Quantity, decimal ListPrice, decimal UnitPrice,
    decimal LineTotal, IReadOnlyList<AppliedDiscountDto> Discounts);
public sealed record NewOrder(Guid CustomerId, Guid WarehouseId, Guid? VisitId, Guid ClientRef, string Currency, decimal Total, string? Note, IReadOnlyList<PricedLine> Lines);

public interface IOrderStore
{
    Task<IReadOnlyList<WarehouseDto>> ListWarehousesAsync(TenantId tenantId, bool includeInactive, CancellationToken cancellationToken);
    // Null when the code exists already.
    Task<Guid?> CreateWarehouseAsync(TenantId tenantId, UserId actorId, SaveWarehouseRequest warehouse, CancellationToken cancellationToken);
    Task<bool> UpdateWarehouseAsync(TenantId tenantId, UserId actorId, Guid warehouseId, SaveWarehouseRequest warehouse, CancellationToken cancellationToken);
    // True when the place exists and is a city.
    Task<bool> CityExistsAsync(TenantId tenantId, Guid cityId, CancellationToken cancellationToken);
    // Plan step 5.59. The cities of a sales person (empty = all). The warehouses an order may be sent to: the active ones without a city, or in one of the cities of that person (all when he has none).
    // CheckWholesalerCustomer: Success when the customer is an approved-or-not, live customer of type wholesaler that no other warehouse is linked to; NotFound / InvalidData (not a wholesaler) / Conflict (taken).
    Task<IReadOnlyList<Guid>> ListUserCitiesAsync(TenantId tenantId, Guid userId, CancellationToken cancellationToken) => throw new NotSupportedException();
    Task<bool> ReplaceUserCitiesAsync(TenantId tenantId, UserId actorId, Guid userId, IReadOnlyList<Guid> cityIds, CancellationToken cancellationToken) => throw new NotSupportedException();
    Task<IReadOnlyList<WarehouseDto>> ListWarehousesForUserAsync(TenantId tenantId, Guid userId, CancellationToken cancellationToken) => throw new NotSupportedException();
    // Plan step 5.67. The warehouse that serves the city of a customer (null: the customer has no city, or the city has no warehouse).
    Task<Guid?> CityWarehouseOfCustomerAsync(TenantId tenantId, Guid customerId, CancellationToken cancellationToken) => Task.FromResult<Guid?>(null);
    Task<IReadOnlyList<CityWarehouseDto>> ListCityWarehousesAsync(TenantId tenantId, CancellationToken cancellationToken) => throw new NotSupportedException();
    // Makes this warehouse the one of exactly these cities (a city that another warehouse served moves; the warehouse's other cities are freed). NotFound: no such warehouse;
    // InvalidData: not a company warehouse. Audit warehouse.cities_set.
    Task<OrderResult> ReplaceWarehouseCitiesAsync(TenantId tenantId, UserId actorId, Guid warehouseId, IReadOnlyList<Guid> cityIds, CancellationToken cancellationToken) => throw new NotSupportedException();
    // A warehouse that does not exist is answered later (NotFound). A wholesaler: the cities of the person (5.59). A company warehouse: any with anyWarehouse; else only the one of the customer's city
    // (cityWarehouse), and when the city has none the cities of the person as before.
    Task<bool> WarehouseAllowedForOrderAsync(TenantId tenantId, Guid userId, Guid warehouseId, Guid? cityWarehouse, bool anyWarehouse, Guid? customerId, CancellationToken cancellationToken) => Task.FromResult(true);
    // Plan step 5.111: the active wholesalers in the city of the customer; null when the customer has no city (then the caller's cities decide as before).
    Task<IReadOnlyList<WarehouseDto>?> ListWholesalersOfCustomerCityAsync(TenantId tenantId, Guid customerId, CancellationToken cancellationToken) => Task.FromResult<IReadOnlyList<WarehouseDto>?>(null);
    Task<OrderResult> CheckWholesalerCustomerAsync(TenantId tenantId, Guid customerId, Guid? exceptWarehouse, CancellationToken cancellationToken) => Task.FromResult(OrderResult.Success);
    // The stock of all active company warehouses (onlyStaffOf empty), or of the warehouses that user works in, for every active product. Ordered by warehouse code, then product code.
    Task<IReadOnlyList<WarehouseStockDto>> ListStockAsync(TenantId tenantId, Guid? onlyStaffOf, CancellationToken cancellationToken);
    Task<IReadOnlyList<StockMovementRowDto>> ListMovementsAsync(TenantId tenantId, Guid? onlyStaffOf, DateOnly? from, DateOnly? to, CancellationToken cancellationToken);
    Task<IReadOnlyList<ExpiringBatchDto>> ListExpiringAsync(TenantId tenantId, Guid? onlyStaffOf, int days, CancellationToken cancellationToken);
    Task<IReadOnlyList<DailyCashRowDto>> DailyCashAsync(TenantId tenantId, DateOnly from, DateOnly to, CancellationToken cancellationToken);
    // Sets the quantity (an upsert). NotFound: no such active warehouse or product, or (with onlyStaffOf) the user does not work in that warehouse. Audit warehouse.stock_set.
    Task<OrderResult> SetStockAsync(TenantId tenantId, UserId actorId, Guid warehouseId, Guid productId, decimal quantity, Guid? onlyStaffOf, CancellationToken cancellationToken, string? batchNumber = null, DateOnly? expiryDate = null,
        WorkApproval? approval = null, decimal? countedFrom = null);   // step 5.170: countedFrom = the stock when it was counted; the approval adds the difference to what is there now
    // Plan step 5.56. Write-off: sellable stock -> damaged/expired goods of the warehouse (NotFound: no such warehouse/product/stock, or not the user's warehouse; Conflict: more than the stock; audit
    // warehouse.write_off). Set: the damaged/expired figure after the goods were thrown away (an upsert; audit warehouse.damaged_set).
    Task<OrderResult> WriteOffAsync(TenantId tenantId, UserId actorId, Guid warehouseId, Guid productId, decimal quantity, string reason, string? note, Guid? onlyStaffOf, CancellationToken cancellationToken, WorkApproval? approval = null) =>
        throw new NotSupportedException();
    Task<OrderResult> SetDamagedAsync(TenantId tenantId, UserId actorId, Guid warehouseId, Guid productId, decimal quantity, Guid? onlyStaffOf, CancellationToken cancellationToken) =>
        throw new NotSupportedException();

    // NotFound: warehouse or visit missing. InvalidData: warehouse inactive or the visit is not usable. Replays the order of an earlier send with
    // the same ClientRef (same creator and customer; else Conflict). Writes the order, its lines, the number and the audit row in one transaction.
    Task<(OrderResult Result, CreatedOrderDto? Order)> CreateAsync(TenantId tenantId, UserId actorId, NewOrder order, CancellationToken cancellationToken);
    Task<OrderDto?> GetAsync(TenantId tenantId, Guid orderId, AccessScope scope, CancellationToken cancellationToken);
    Task<IReadOnlyList<OrderDto>> ListAsync(TenantId tenantId, AccessScope scope, OrderListFilter filter, int limit, DateTimeOffset? before, Guid? beforeId, CancellationToken cancellationToken);
    Task<OrderCountsDto> CountAsync(TenantId tenantId, AccessScope scope, OrderListFilter filter, CancellationToken cancellationToken);
    // NotFound: not in scope. Forbidden: not a manager and not the creator. Conflict: the order is not "placed" any more.
    Task<OrderResult> CancelAsync(TenantId tenantId, UserId actorId, Guid orderId, AccessScope scope, bool isManager, string reason, CancellationToken cancellationToken);
    // Staff of a warehouse (plan step 2.3). NotFound: warehouse or user missing. InvalidData: the user's roles do not give warehouse.work.
    Task<IReadOnlyList<StaffMemberDto>?> ListStaffAsync(TenantId tenantId, Guid warehouseId, CancellationToken cancellationToken);
    Task<OrderResult> AddStaffAsync(TenantId tenantId, UserId actorId, Guid warehouseId, Guid userId, CancellationToken cancellationToken);
    Task<bool> RemoveStaffAsync(TenantId tenantId, UserId actorId, Guid warehouseId, Guid userId, CancellationToken cancellationToken);
    Task<IReadOnlyList<DriverDto>> ListDriversAsync(TenantId tenantId, CancellationToken cancellationToken);

    // Warehouse work: only the orders of the warehouses the actor works in (else NotFound). Status null = the open ones (placed, preparing, ready).
    Task<IReadOnlyList<OrderDto>> ListForWarehouseAsync(TenantId tenantId, UserId actorId, string? status, int limit, DateTimeOffset? before, Guid? beforeId,
        CancellationToken cancellationToken);
    Task<OrderDto?> GetForWarehouseAsync(TenantId tenantId, UserId actorId, Guid orderId, CancellationToken cancellationToken);
    // Plan step 5.105: rows of the export within the scope (at most limit rows).
    Task<IReadOnlyList<OrderExportRow>> ExportAsync(TenantId tenantId, AccessScope scope, OrderExportFilter filter, int limit, CancellationToken cancellationToken) => throw new NotSupportedException();
    // Plan step 5.104: delivered short or not delivered since a moment; scope null = the actor's warehouses, else the orders in that scope.
    Task<IReadOnlyList<OrderDto>> ListDeliveryIssuesAsync(TenantId tenantId, UserId actorId, AccessScope? scope, DateTimeOffset since, int limit, CancellationToken cancellationToken) => throw new NotSupportedException();
    // placed -> preparing; preparing -> ready with the prepared quantity of every line; ready -> handed_over to a driver (a user with the Driver role).
    // Conflict: the order is in another status. InvalidData: the lines do not match, a quantity is out of range or a reason is missing, or the driver is not a driver.
    Task<OrderResult> StartPreparingAsync(TenantId tenantId, UserId actorId, Guid orderId, CancellationToken cancellationToken);
    // Plan step 5.103. NotFound: no such order; Conflict: not placed or preparing any more; InvalidData: the lines are not exactly the lines of the order.
    Task<OrderResult> FinalizeAsync(TenantId tenantId, UserId actorId, Guid orderId, decimal discountPercent, IReadOnlyList<FinalizeLineRequest> lines, string? paymentType, CancellationToken cancellationToken, WorkApproval? approval = null) => throw new NotSupportedException();
    Task<OrderResult> MarkReadyAsync(TenantId tenantId, UserId actorId, Guid orderId, IReadOnlyList<PreparedLineRequest> lines, CancellationToken cancellationToken);
    Task<OrderResult> HandOverAsync(TenantId tenantId, UserId actorId, Guid orderId, Guid driverId, CancellationToken cancellationToken, bool approveUnbatched = false);

    // Delivery by the driver (plan step 2.4): only the orders assigned to the actor (else NotFound). Status null = the open ones (handed_over, picked_up,
    // on_the_way). pickup: handed_over -> picked_up; depart: picked_up -> on_the_way; deliver: on_the_way -> delivered with the delivered quantity of every
    // line; fail: handed_over, picked_up or on_the_way -> delivery_failed. Conflict: another status. InvalidData: the lines or the reason do not fit.
    Task<IReadOnlyList<OrderDto>> ListForDriverAsync(TenantId tenantId, UserId actorId, string? status, int limit, DateTimeOffset? before, Guid? beforeId,
        CancellationToken cancellationToken);
    Task<OrderDto?> GetForDriverAsync(TenantId tenantId, UserId actorId, Guid orderId, CancellationToken cancellationToken);
    Task<OrderResult> DriverStepAsync(TenantId tenantId, UserId actorId, Guid orderId, string step, DeliveryLocation? location, CancellationToken cancellationToken);
    Task<OrderResult> DeliverAsync(TenantId tenantId, UserId actorId, Guid orderId, string receiverName, string? note, IReadOnlyList<DeliveredLineRequest> lines,
        DeliveryLocation? location, CancellationToken cancellationToken, byte[]? signature = null);
    Task<byte[]?> SignatureAsync(TenantId tenantId, Guid orderId, CancellationToken cancellationToken);
    Task<OrderResult> FailDeliveryAsync(TenantId tenantId, UserId actorId, Guid orderId, string reason, DeliveryLocation? location, CancellationToken cancellationToken);

    // Used by the visit report: "order placed" needs a real order of that visit.
    Task<bool> HasPlacedOrderForVisitAsync(TenantId tenantId, Guid visitId, CancellationToken cancellationToken);
}

public sealed class OrderService(IOrderStore store, IProductStore products, IPermissionStore permissions, ICustomerStore customers, IVisitStore visits, TimeProvider clock, PriceVisibility visibility)
{
    // Plan step 4.42: a reader who must not see prices gets every amount as 0 (the order itself is unchanged).
    private static OrderDto Mask(OrderDto order) => order with
    {
        Total = 0, PricesHidden = true,
        Items = order.Items.Select(i => i with { ListPrice = 0, UnitPrice = 0, LineTotal = 0, Discounts = [] }).ToList()
    };
    public const int MaxLines = 100;
    public const decimal MaxQuantity = 100_000m;
    public const int MaxNoteLength = 500;

    // Plan step 5.59 / 5.67: what the order page offers. The wholesalers of the caller's cities, and the company warehouses: all for orders.anywarehouse, else only the one that serves the
    // customer's city (marked IsDefault, first), and when the customer has no such warehouse the company warehouses of the caller's cities as before.
    public async Task<(OrderResult Result, IReadOnlyList<WarehouseDto> Items)> ListWarehousesForOrderAsync(TenantId tenantId, UserId actorId, Guid? customerId, CancellationToken cancellationToken)
    {
        if (await ScopeAsync(tenantId, actorId, PermissionKeys.OrdersCreate, cancellationToken) is null) return (OrderResult.Forbidden, Array.Empty<WarehouseDto>());
        var ofUser = await store.ListWarehousesForUserAsync(tenantId, actorId.Value, cancellationToken);
        var cityWarehouse = customerId is { } c && c != Guid.Empty ? await store.CityWarehouseOfCustomerAsync(tenantId, c, cancellationToken) : null;
        var any = await permissions.HasPermissionAsync(tenantId, actorId, PermissionKeys.OrdersAnyWarehouse, cancellationToken);
        IEnumerable<WarehouseDto> company = ofUser.Where(w => w.Kind == "company");
        if (any) company = (await store.ListWarehousesAsync(tenantId, false, cancellationToken)).Where(w => w.Kind == "company");
        else if (cityWarehouse is { } only) company = (await store.ListWarehousesAsync(tenantId, false, cancellationToken)).Where(w => w.Kind == "company" && w.Id == only);
        var list = company.Select(w => w with { IsDefault = w.Id == cityWarehouse }).OrderByDescending(w => w.IsDefault).ToList();
        // Plan step 5.111: a customer orders from the wholesalers of his own city; without a city the wholesalers of the caller's cities are offered as before.
        var ofCity = customerId is { } cid && cid != Guid.Empty ? await store.ListWholesalersOfCustomerCityAsync(tenantId, cid, cancellationToken) : null;
        list.AddRange(ofCity ?? ofUser.Where(w => w.Kind != "company").ToList());
        return (OrderResult.Success, list);
    }

    // The warehouse of every city, and the replacement of the cities of one warehouse (warehouses.manage).
    public async Task<(OrderResult Result, IReadOnlyList<CityWarehouseDto> Items)> ListCityWarehousesAsync(TenantId tenantId, UserId actorId, CancellationToken cancellationToken)
    {
        if (await ScopeAsync(tenantId, actorId, PermissionKeys.WarehousesManage, cancellationToken) is null) return (OrderResult.Forbidden, Array.Empty<CityWarehouseDto>());
        return (OrderResult.Success, await store.ListCityWarehousesAsync(tenantId, cancellationToken));
    }

    public async Task<OrderResult> SetWarehouseCitiesAsync(TenantId tenantId, UserId actorId, Guid warehouseId, SetWarehouseCitiesRequest request, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(request);
        if (await ScopeAsync(tenantId, actorId, PermissionKeys.WarehousesManage, cancellationToken) is null) return OrderResult.Forbidden;
        var ids = request.CityIds?.Distinct().ToList();
        if (warehouseId == Guid.Empty || ids is null || ids.Count > 500 || ids.Contains(Guid.Empty)) return OrderResult.InvalidData;
        foreach (var id in ids) if (!await store.CityExistsAsync(tenantId, id, cancellationToken)) return OrderResult.InvalidData;
        return await store.ReplaceWarehouseCitiesAsync(tenantId, actorId, warehouseId, ids, cancellationToken);
    }

    // The cities of a sales person: read and replaced by whoever manages users (user.manageroles or system.admin); the person himself may read his own.
    public async Task<(OrderResult Result, IReadOnlyList<Guid> Items)> GetUserCitiesAsync(TenantId tenantId, UserId actorId, Guid userId, CancellationToken cancellationToken)
    {
        if (userId != actorId.Value && !await CanManageUsersAsync(tenantId, actorId, cancellationToken)) return (OrderResult.Forbidden, Array.Empty<Guid>());
        return (OrderResult.Success, await store.ListUserCitiesAsync(tenantId, userId, cancellationToken));
    }

    public async Task<OrderResult> SetUserCitiesAsync(TenantId tenantId, UserId actorId, Guid userId, SetUserCitiesRequest request, CancellationToken cancellationToken)
    {
        if (!await CanManageUsersAsync(tenantId, actorId, cancellationToken)) return OrderResult.Forbidden;
        var ids = request.CityIds?.Distinct().ToList();
        if (userId == Guid.Empty || ids is null || ids.Count > 100 || ids.Contains(Guid.Empty)) return OrderResult.InvalidData;
        foreach (var id in ids) if (!await store.CityExistsAsync(tenantId, id, cancellationToken)) return OrderResult.InvalidData;
        return await store.ReplaceUserCitiesAsync(tenantId, actorId, userId, ids, cancellationToken) ? OrderResult.Success : OrderResult.NotFound;
    }

    private async Task<bool> CanManageUsersAsync(TenantId tenantId, UserId actorId, CancellationToken cancellationToken) =>
        await permissions.HasPermissionAsync(tenantId, actorId, PermissionKeys.UserManageRoles, cancellationToken) ||
        await permissions.HasPermissionAsync(tenantId, actorId, PermissionKeys.SystemAdmin, cancellationToken);

    public async Task<(OrderResult Result, IReadOnlyList<WarehouseDto> Items)> ListWarehousesAsync(TenantId tenantId, UserId actorId, bool includeInactive, CancellationToken cancellationToken)
    {
        var reads = await ScopeAsync(tenantId, actorId, PermissionKeys.OrdersRead, cancellationToken) is not null ||
                    await ScopeAsync(tenantId, actorId, PermissionKeys.OrdersCreate, cancellationToken) is not null;
        if (!reads) return (OrderResult.Forbidden, Array.Empty<WarehouseDto>());
        var inactive = includeInactive && await ScopeAsync(tenantId, actorId, PermissionKeys.WarehousesManage, cancellationToken) is not null;
        return (OrderResult.Success, await store.ListWarehousesAsync(tenantId, inactive, cancellationToken));
    }

    public const decimal MaxStock = 1_000_000_000m;

    // Owner request 2026-11-13. The managers (warehouses.manage, reports.read) see the stock of every warehouse; a warehouse worker (warehouse.work) only of the warehouses he works in.
    // Who may see the stock: the managers and the central and reports readers see every warehouse; a warehouse worker only the ones they staff.
    private async Task<(bool Allowed, Guid? OnlyStaffOf)> StockViewAsync(TenantId tenantId, UserId actorId, CancellationToken cancellationToken)
    {
        if (tenantId.IsEmpty || actorId.IsEmpty) return (false, null);
        var all = await ScopeAsync(tenantId, actorId, PermissionKeys.WarehousesManage, cancellationToken) is not null ||
                  await ScopeAsync(tenantId, actorId, PermissionKeys.WarehouseCentral, cancellationToken) is not null ||
                  await ScopeAsync(tenantId, actorId, PermissionKeys.ReportsRead, cancellationToken) is not null;
        if (!all && await ScopeAsync(tenantId, actorId, PermissionKeys.WarehouseWork, cancellationToken) is null) return (false, null);
        return (true, all ? null : actorId.Value);
    }

    public async Task<(OrderResult Result, IReadOnlyList<WarehouseStockDto> Items)> ListStockAsync(TenantId tenantId, UserId actorId, CancellationToken cancellationToken)
    {
        var (allowed, onlyStaffOf) = await StockViewAsync(tenantId, actorId, cancellationToken);
        if (!allowed) return (OrderResult.Forbidden, Array.Empty<WarehouseStockDto>());
        return (OrderResult.Success, await store.ListStockAsync(tenantId, onlyStaffOf, cancellationToken));
    }

    // Step 5.136: the cash and credit report for the company (ReportsRead); the period is at most a year.
    public async Task<(OrderResult Result, IReadOnlyList<DailyCashRowDto> Rows)> DailyCashAsync(TenantId tenantId, UserId actorId, DateOnly from, DateOnly to, CancellationToken cancellationToken)
    {
        if (tenantId.IsEmpty || actorId.IsEmpty) return (OrderResult.Forbidden, Array.Empty<DailyCashRowDto>());
        if (await ScopeAsync(tenantId, actorId, PermissionKeys.ReportsRead, cancellationToken) is null) return (OrderResult.Forbidden, Array.Empty<DailyCashRowDto>());
        if (from > to || to.DayNumber - from.DayNumber > 366) return (OrderResult.InvalidData, Array.Empty<DailyCashRowDto>());
        return (OrderResult.Success, await store.DailyCashAsync(tenantId, from, to, cancellationToken));
    }

    // Step 5.135: the batches that expire within the given days (0 to 3650), soonest first.
    public async Task<(OrderResult Result, IReadOnlyList<ExpiringBatchDto> Rows)> ListExpiringAsync(TenantId tenantId, UserId actorId, int days, CancellationToken cancellationToken)
    {
        var (allowed, onlyStaffOf) = await StockViewAsync(tenantId, actorId, cancellationToken);
        if (!allowed) return (OrderResult.Forbidden, Array.Empty<ExpiringBatchDto>());
        if (days < 0 || days > 3650) return (OrderResult.InvalidData, Array.Empty<ExpiringBatchDto>());
        return (OrderResult.Success, await store.ListExpiringAsync(tenantId, onlyStaffOf, days, cancellationToken));
    }

    // Step 5.134: the movement report. from and to are Iraq days (inclusive); without from, the opening is zero.
    public async Task<(OrderResult Result, IReadOnlyList<StockMovementRowDto> Rows)> ListMovementsAsync(TenantId tenantId, UserId actorId, DateOnly? from, DateOnly? to, CancellationToken cancellationToken)
    {
        var (allowed, onlyStaffOf) = await StockViewAsync(tenantId, actorId, cancellationToken);
        if (!allowed) return (OrderResult.Forbidden, Array.Empty<StockMovementRowDto>());
        if (from is not null && to is not null && from > to) return (OrderResult.InvalidData, Array.Empty<StockMovementRowDto>());
        return (OrderResult.Success, await store.ListMovementsAsync(tenantId, onlyStaffOf, from, to, cancellationToken));
    }

    // The manager of warehouses sets any warehouse, a warehouse worker only his own.
    public async Task<OrderResult> SetStockAsync(TenantId tenantId, UserId actorId, Guid warehouseId, Guid productId, SetStockRequest request, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(request);
        if (tenantId.IsEmpty || actorId.IsEmpty) return OrderResult.Forbidden;
        var manager = await ScopeAsync(tenantId, actorId, PermissionKeys.WarehousesManage, cancellationToken) is not null || await ScopeAsync(tenantId, actorId, PermissionKeys.WarehouseCentral, cancellationToken) is not null;   // step 5.102: the central officer too
        if (!manager && await ScopeAsync(tenantId, actorId, PermissionKeys.WarehouseWork, cancellationToken) is null) return OrderResult.Forbidden;
        if (warehouseId == Guid.Empty || productId == Guid.Empty || Clean(request) is not { } count) return OrderResult.InvalidData;
        return await store.SetStockAsync(tenantId, actorId, warehouseId, productId, count.Quantity!.Value, manager ? null : actorId.Value, cancellationToken, count.BatchNumber, count.ExpiryDate);
    }

    // The checks of a count, a write-off and a finalizing, also for a request that waits for an approval (step 5.170). Null: not valid.
    public static SetStockRequest? Clean(SetStockRequest? request)
    {
        if (request?.Quantity is not { } quantity || quantity < 0 || quantity > MaxStock || decimal.Round(quantity, 3) != quantity) return null;
        var batch = string.IsNullOrWhiteSpace(request.BatchNumber) ? null : request.BatchNumber.Trim();
        // A batch and its expiry day come together.
        return batch?.Length > 40 || (batch is null) != (request.ExpiryDate is null) ? null : request with { BatchNumber = batch };
    }

    public static WriteOffRequest? Clean(WriteOffRequest? request)
    {
        if (request?.Quantity is not { } quantity || quantity <= 0 || quantity > MaxStock || decimal.Round(quantity, 3) != quantity || request.Reason is not ("expired" or "damaged")) return null;
        var note = string.IsNullOrWhiteSpace(request.Note) ? null : request.Note.Trim();
        return note?.Length > 300 ? null : request with { Note = note };
    }

    public static FinalizeOrderRequest? Clean(FinalizeOrderRequest? request)
    {
        var lines = request?.Lines;
        if (request?.DiscountPercent is not { } percent || percent < 0 || percent > 100 || decimal.Round(percent, 2) != percent ||
            lines is null || lines.Count is 0 or > MaxLines || lines.Any(l => l.LineNo is null or < 1 || l.Bonus is null or < 0 or > MaxQuantity || decimal.Round(l.Bonus.Value, 3) != l.Bonus ||
                l.BatchNumber is null || l.BatchNumber.Trim().Length is 0 or > 40 || l.ExpiryDate is null) ||
            request.PaymentType is not null && request.PaymentType is not ("cash" or "credit") ||
            lines.Select(l => l.LineNo).Distinct().Count() != lines.Count) return null;
        // The batch is kept trimmed; the other checks are above.
        return request with { Lines = lines.Select(l => new FinalizeLineRequest(l.LineNo, l.Bonus, l.BatchNumber!.Trim(), l.ExpiryDate)).ToList() };
    }

    public async Task<OrderResult> WriteOffAsync(TenantId tenantId, UserId actorId, Guid warehouseId, Guid productId, WriteOffRequest request, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(request);
        if (tenantId.IsEmpty || actorId.IsEmpty) return OrderResult.Forbidden;
        var manager = await ScopeAsync(tenantId, actorId, PermissionKeys.WarehousesManage, cancellationToken) is not null || await ScopeAsync(tenantId, actorId, PermissionKeys.WarehouseCentral, cancellationToken) is not null;   // step 5.102: the central officer too
        if (!manager && await ScopeAsync(tenantId, actorId, PermissionKeys.WarehouseWork, cancellationToken) is null) return OrderResult.Forbidden;
        if (warehouseId == Guid.Empty || productId == Guid.Empty || Clean(request) is not { } off) return OrderResult.InvalidData;
        return await store.WriteOffAsync(tenantId, actorId, warehouseId, productId, off.Quantity!.Value, off.Reason!, off.Note, manager ? null : actorId.Value, cancellationToken);
    }

    public async Task<OrderResult> SetDamagedAsync(TenantId tenantId, UserId actorId, Guid warehouseId, Guid productId, SetStockRequest request, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(request);
        if (tenantId.IsEmpty || actorId.IsEmpty) return OrderResult.Forbidden;
        var manager = await ScopeAsync(tenantId, actorId, PermissionKeys.WarehousesManage, cancellationToken) is not null || await ScopeAsync(tenantId, actorId, PermissionKeys.WarehouseCentral, cancellationToken) is not null;   // step 5.102: the central officer too
        if (!manager && await ScopeAsync(tenantId, actorId, PermissionKeys.WarehouseWork, cancellationToken) is null) return OrderResult.Forbidden;
        if (warehouseId == Guid.Empty || productId == Guid.Empty || request.Quantity is not { } quantity || quantity < 0 || quantity > MaxStock || decimal.Round(quantity, 3) != quantity) return OrderResult.InvalidData;
        return await store.SetDamagedAsync(tenantId, actorId, warehouseId, productId, quantity, manager ? null : actorId.Value, cancellationToken);
    }

    public async Task<(OrderResult Result, Guid? Id)> CreateWarehouseAsync(TenantId tenantId, UserId actorId, SaveWarehouseRequest request, CancellationToken cancellationToken)
    {
        if (await ScopeAsync(tenantId, actorId, PermissionKeys.WarehousesManage, cancellationToken) is null) return (OrderResult.Forbidden, null);
        var code = request.Code?.Trim();
        if (string.IsNullOrEmpty(code) || code.Length > 40 || !CleanWarehouse(request, out var clean)) return (OrderResult.InvalidData, null);
        if (clean!.CityId is { } city && !await store.CityExistsAsync(tenantId, city, cancellationToken)) return (OrderResult.InvalidData, null);
        if (clean.CustomerId is { } customerId)
        {
            if (clean.Kind != "wholesaler") return (OrderResult.InvalidData, null);
            var linked = await store.CheckWholesalerCustomerAsync(tenantId, customerId, null, cancellationToken);
            if (linked != OrderResult.Success) return (linked, null);
        }
        var id = await store.CreateWarehouseAsync(tenantId, actorId, clean with { Code = code }, cancellationToken);
        return id is null ? (OrderResult.Conflict, null) : (OrderResult.Success, id);
    }

    public async Task<OrderResult> UpdateWarehouseAsync(TenantId tenantId, UserId actorId, Guid warehouseId, SaveWarehouseRequest request, CancellationToken cancellationToken)
    {
        if (await ScopeAsync(tenantId, actorId, PermissionKeys.WarehousesManage, cancellationToken) is null) return OrderResult.Forbidden;
        if (warehouseId == Guid.Empty || !CleanWarehouse(request, out var clean)) return OrderResult.InvalidData;
        if (clean!.CityId is { } city && !await store.CityExistsAsync(tenantId, city, cancellationToken)) return OrderResult.InvalidData;
        if (clean.CustomerId is { } customerId)
        {
            var linked = await store.CheckWholesalerCustomerAsync(tenantId, customerId, warehouseId, cancellationToken);
            if (linked != OrderResult.Success) return linked;
        }
        return await store.UpdateWarehouseAsync(tenantId, actorId, warehouseId, clean!, cancellationToken) ? OrderResult.Success : OrderResult.NotFound;
    }

    public async Task<(OrderResult Result, CreatedOrderDto? Order)> CreateAsync(TenantId tenantId, UserId actorId, CreateOrderRequest request, CancellationToken cancellationToken)
    {
        var scope = await ScopeAsync(tenantId, actorId, PermissionKeys.OrdersCreate, cancellationToken);
        if (scope is null) return (OrderResult.Forbidden, null);
        var note = string.IsNullOrWhiteSpace(request.Note) ? null : request.Note.Trim();
        var items = request.Items;
        if (request.CustomerId is null || request.CustomerId == Guid.Empty || request.WarehouseId == Guid.Empty ||
            request.VisitId == Guid.Empty || request.ClientRef is null || request.ClientRef == Guid.Empty || note is { Length: > MaxNoteLength } ||
            items is null || items.Count is 0 or > MaxLines || items.Any(i => i.ProductId is null || i.ProductId == Guid.Empty || !ValidQuantity(i.Quantity)) ||
            items.Select(i => i.ProductId).Distinct().Count() != items.Count)
            return (OrderResult.InvalidData, null);

        // The customer must be inside the caller's area and approved.
        var customer = await customers.GetByIdAsync(tenantId, new CustomerId(request.CustomerId.Value), scope, cancellationToken);
        if (customer is null) return (OrderResult.NotFound, null);
        if (customer.ApprovalStatus != "approved") return (OrderResult.CustomerNotApproved, null);

        // Plan step 5.67: the warehouse that serves the customer's city is the one (no warehouse in the request = that one). Another company warehouse needs orders.anywarehouse; a wholesaler
        // or a city without a warehouse follows the cities of the caller (5.59). The phone offers only what is allowed, this is the check behind it.
        var cityWarehouse = await store.CityWarehouseOfCustomerAsync(tenantId, customer.Id, cancellationToken);
        var warehouseId = request.WarehouseId ?? cityWarehouse;
        // No warehouse in the request and none serves the customer's city (or he has no city): a clear answer, not "bad data" - a phone that kept the order without internet shows it and the order can be sent again once the city has one.
        if (warehouseId is null) return (OrderResult.NoCityWarehouse, null);
        var anyWarehouse = await permissions.HasPermissionAsync(tenantId, actorId, PermissionKeys.OrdersAnyWarehouse, cancellationToken);
        if (!await store.WarehouseAllowedForOrderAsync(tenantId, actorId.Value, warehouseId.Value, cityWarehouse, anyWarehouse, customer.Id, cancellationToken)) return (OrderResult.WarehouseNotAllowed, null);

        // A visit is linked only when it is of this customer and of the caller (or a manager's scope), and it is not cancelled or failed.
        var visitIdToUse = request.VisitId;
        var visitDetached = false;
        if (request.VisitId is { } visitId)
        {
            var visit = await visits.GetAsync(tenantId, new VisitId(visitId), cancellationToken);
            var problem = visit is null || visit.CustomerId.Value != customer.Id ? OrderResult.NotFound
                : visit.UserId != actorId && await ScopeAsync(tenantId, actorId, PermissionKeys.VisitsWrite, cancellationToken) is null ? OrderResult.NotFound
                : visit.Status is VisitStatus.Cancelled or VisitStatus.Failed ? OrderResult.InvalidData : OrderResult.Success;
            if (problem != OrderResult.Success)
            {
                // An order the phone kept without internet is still wanted when its visit was cancelled meanwhile: it is placed without the visit (plan step 2.13).
                if (request.DetachVisitIfInvalid != true) return (problem, null);
                visitIdToUse = null;
                visitDetached = true;
            }
        }

        // Prices of today (Iraq) from the server, never from the phone.
        var pricing = await products.GetPricingAsync(tenantId, customer.Id, IraqCalendar.Today(clock), cancellationToken);
        var lines = new List<PricedLine>(items.Count);
        foreach (var item in items)
        {
            var row = pricing.Products.FirstOrDefault(p => p.Product.Id == item.ProductId);
            if (row is null) return (OrderResult.InvalidData, null);   // unknown or inactive product
            var product = row.Product;
            if (!product.Available) return (OrderResult.InvalidData, null);   // temporarily unavailable
            var list = row.CityPrice ?? product.BasePrice;
            var (unitPrice, applied) = PriceCalculator.Apply(list, product.Id, pricing.Discounts);
            lines.Add(new PricedLine(product.Id, product.Code, product.Name, product.Unit, item.Quantity!.Value, list, unitPrice,
                decimal.Round(unitPrice * item.Quantity.Value, 3, MidpointRounding.AwayFromZero), applied));
        }
        var currency = pricing.Products.First(p => p.Product.Id == items[0].ProductId).Product.Currency;
        if (items.Any(i => pricing.Products.First(p => p.Product.Id == i.ProductId).Product.Currency != currency)) return (OrderResult.CurrencyMismatch, null);

        var (created, order) = await store.CreateAsync(tenantId, actorId, new NewOrder(customer.Id, warehouseId.Value, visitIdToUse, request.ClientRef.Value, currency,
            lines.Sum(l => l.LineTotal), note, lines), cancellationToken);
        if (order is not null && visitDetached && !order.Replayed) order = order with { VisitDetached = true };
        if (order is not null && (await visibility.HiddenForAsync(tenantId, actorId, [request.CustomerId!.Value], cancellationToken)).Contains(request.CustomerId!.Value)) order = order with { Total = 0, PricesHidden = true };
        return (created, order);
    }

    public async Task<(OrderResult Result, OrderDto? Order)> GetAsync(TenantId tenantId, UserId actorId, Guid orderId, CancellationToken cancellationToken)
    {
        var scope = await OrdersReadScopeAsync(tenantId, actorId, cancellationToken);
        if (scope is null) return (OrderResult.Forbidden, null);
        var order = orderId == Guid.Empty ? null : await store.GetAsync(tenantId, orderId, scope, cancellationToken);
        if (order is null) return (OrderResult.NotFound, null);
        return (OrderResult.Success, (await visibility.HiddenForAsync(tenantId, actorId, [order.CustomerId], cancellationToken)).Contains(order.CustomerId) ? Mask(order) : order);
    }

    // Newest first. Before / BeforeId continue after the last row of the previous page.
    public async Task<(OrderResult Result, IReadOnlyList<OrderDto> Items)> ListAsync(TenantId tenantId, UserId actorId, OrderListFilter filter, int? limit,
        DateTimeOffset? before, Guid? beforeId, CancellationToken cancellationToken)
    {
        var scope = await OrdersReadScopeAsync(tenantId, actorId, cancellationToken);
        if (scope is null) return (OrderResult.Forbidden, Array.Empty<OrderDto>());
        var take = limit ?? 50;
        if (take is < 1 or > 100 || (before is null) != (beforeId is null) || !filter.IsValid)
            return (OrderResult.InvalidData, Array.Empty<OrderDto>());
        var items = await store.ListAsync(tenantId, scope, Clean(filter), take, before, beforeId, cancellationToken);
        var hidden = await visibility.HiddenForAsync(tenantId, actorId, items.Select(o => o.CustomerId).Distinct().ToList(), cancellationToken);
        return (OrderResult.Success, hidden.Count == 0 ? items : items.Select(o => hidden.Contains(o.CustomerId) ? Mask(o) : o).ToList());
    }

    public async Task<(OrderResult Result, OrderCountsDto? Counts)> CountAsync(TenantId tenantId, UserId actorId, OrderListFilter filter, CancellationToken cancellationToken)
    {
        if (await OrdersReadScopeAsync(tenantId, actorId, cancellationToken) is not { } scope) return (OrderResult.Forbidden, null);
        return filter.IsValid ? (OrderResult.Success, await store.CountAsync(tenantId, scope, Clean(filter), cancellationToken)) : (OrderResult.InvalidData, null);
    }

    // Persian and Arabic digits are typed too; the numbers of the documents have Latin ones.
    private static OrderListFilter Clean(OrderListFilter filter) => filter with
    {
        Text = string.IsNullOrWhiteSpace(filter.Text) ? null : string.Concat(filter.Text.Trim().Select(c => c is >= '۰' and <= '۹' ? (char)(c - '۰' + '0') : c is >= '٠' and <= '٩' ? (char)(c - '٠' + '0') : c))
    };

    // The sales manager and supervisors (orders.cancel) cancel orders in their area; the creator cancels their own while it is still "placed".
    public async Task<OrderResult> CancelAsync(TenantId tenantId, UserId actorId, Guid orderId, CancelOrderRequest request, CancellationToken cancellationToken)
    {
        var scope = await ScopeAsync(tenantId, actorId, PermissionKeys.OrdersRead, cancellationToken);
        if (scope is null) return OrderResult.Forbidden;
        var reason = request.Reason?.Trim();
        if (orderId == Guid.Empty || string.IsNullOrEmpty(reason) || reason.Length > MaxNoteLength) return OrderResult.InvalidData;
        var manager = await ScopeAsync(tenantId, actorId, PermissionKeys.OrdersCancel, cancellationToken) is not null;
        return await store.CancelAsync(tenantId, actorId, orderId, scope, manager, reason, cancellationToken);
    }

    // ---- Warehouse work (plan step 2.3): needs warehouse.work and works only on the orders of the user's own warehouses ----

    public async Task<(OrderResult Result, IReadOnlyList<StaffMemberDto>? Items)> ListStaffAsync(TenantId tenantId, UserId actorId, Guid warehouseId, CancellationToken cancellationToken)
    {
        if (await ScopeAsync(tenantId, actorId, PermissionKeys.WarehousesManage, cancellationToken) is null) return (OrderResult.Forbidden, null);
        var items = warehouseId == Guid.Empty ? null : await store.ListStaffAsync(tenantId, warehouseId, cancellationToken);
        return items is null ? (OrderResult.NotFound, null) : (OrderResult.Success, items);
    }

    public async Task<OrderResult> AddStaffAsync(TenantId tenantId, UserId actorId, Guid warehouseId, AddStaffRequest request, CancellationToken cancellationToken)
    {
        if (await ScopeAsync(tenantId, actorId, PermissionKeys.WarehousesManage, cancellationToken) is null) return OrderResult.Forbidden;
        if (warehouseId == Guid.Empty || request.UserId is null || request.UserId == Guid.Empty) return OrderResult.InvalidData;
        return await store.AddStaffAsync(tenantId, actorId, warehouseId, request.UserId.Value, cancellationToken);
    }

    public async Task<OrderResult> RemoveStaffAsync(TenantId tenantId, UserId actorId, Guid warehouseId, Guid userId, CancellationToken cancellationToken)
    {
        if (await ScopeAsync(tenantId, actorId, PermissionKeys.WarehousesManage, cancellationToken) is null) return OrderResult.Forbidden;
        return await store.RemoveStaffAsync(tenantId, actorId, warehouseId, userId, cancellationToken) ? OrderResult.Success : OrderResult.NotFound;
    }

    public async Task<(OrderResult Result, IReadOnlyList<DriverDto> Items)> ListDriversAsync(TenantId tenantId, UserId actorId, CancellationToken cancellationToken)
    {
        if (await ScopeAsync(tenantId, actorId, PermissionKeys.WarehouseWork, cancellationToken) is null) return (OrderResult.Forbidden, Array.Empty<DriverDto>());
        return (OrderResult.Success, await store.ListDriversAsync(tenantId, cancellationToken));
    }

    // Plan step 5.104: shortages and returns at delivery for the warehouse officer (their warehouses) and for whoever reads orders (sales manager: their scope).
    public async Task<(OrderResult Result, IReadOnlyList<OrderDto> Items)> ListDeliveryIssuesAsync(TenantId tenantId, UserId actorId, int? days, CancellationToken cancellationToken)
    {
        var take = days ?? 30;
        if (take is < 1 or > 365) return (OrderResult.InvalidData, Array.Empty<OrderDto>());
        var since = clock.GetUtcNow().AddDays(-take);
        if (await ScopeAsync(tenantId, actorId, PermissionKeys.WarehouseWork, cancellationToken) is not null)
            return (OrderResult.Success, await store.ListDeliveryIssuesAsync(tenantId, actorId, null, since, 100, cancellationToken));
        var scope = await ScopeAsync(tenantId, actorId, PermissionKeys.OrdersRead, cancellationToken);
        if (scope is null) return (OrderResult.Forbidden, Array.Empty<OrderDto>());
        var items = await store.ListDeliveryIssuesAsync(tenantId, actorId, scope, since, 100, cancellationToken);
        var hidden = await visibility.HiddenForAsync(tenantId, actorId, items.Select(o => o.CustomerId).Distinct().ToList(), cancellationToken);
        return (OrderResult.Success, hidden.Count == 0 ? items : items.Select(o => hidden.Contains(o.CustomerId) ? Mask(o) : o).ToList());
    }

    // Plan step 5.105: the managers' export (orders.read, within their scope). Result Conflict = more than MaxRows rows (narrow the filters).
    public async Task<(OrderResult Result, string? Csv)> ExportAsync(TenantId tenantId, UserId actorId, OrderExportFilter filter, CancellationToken cancellationToken)
    {
        var scope = await OrdersReadScopeAsync(tenantId, actorId, cancellationToken);
        if (scope is null) return (OrderResult.Forbidden, null);
        if (filter.Layout is not ("order" or "line") || (filter.Status is not null && !OrderExport.Statuses.Contains(filter.Status))
            || (filter.From is not null && filter.To is not null && filter.From > filter.To)
            || filter.WarehouseId == Guid.Empty || filter.CityId == Guid.Empty || filter.VisitorId == Guid.Empty || filter.DriverId == Guid.Empty
            || filter.CustomerId == Guid.Empty || filter.ProductId == Guid.Empty || (filter.CustomerType is not null && string.IsNullOrWhiteSpace(filter.CustomerType)))
            return (OrderResult.InvalidData, null);
        var rows = await store.ExportAsync(tenantId, scope, filter with { CustomerType = filter.CustomerType?.Trim() }, OrderExport.MaxRows + 1, cancellationToken);
        if (rows.Count > OrderExport.MaxRows) return (OrderResult.Conflict, null);
        var hidden = await visibility.HiddenForAsync(tenantId, actorId, rows.Select(r => r.CustomerId).Distinct().ToList(), cancellationToken);
        if (hidden.Count > 0) rows = rows.Select(r => hidden.Contains(r.CustomerId) ? r with { PricesHidden = true } : r).ToList();
        return (OrderResult.Success, OrderExport.ToCsv(rows, filter.Layout == "line", ExportZone));
    }

    private static readonly TimeZoneInfo ExportZone = ResolveZone();
    private static TimeZoneInfo ResolveZone()
    {
        try { return TimeZoneInfo.FindSystemTimeZoneById("Asia/Baghdad"); }
        catch (TimeZoneNotFoundException) { return TimeZoneInfo.CreateCustomTimeZone("Asia/Baghdad", TimeSpan.FromHours(3), "Asia/Baghdad", "Asia/Baghdad"); }
    }

    public async Task<(OrderResult Result, IReadOnlyList<OrderDto> Items)> ListForWarehouseAsync(TenantId tenantId, UserId actorId, string? status, int? limit,
        DateTimeOffset? before, Guid? beforeId, CancellationToken cancellationToken)
    {
        if (await ScopeAsync(tenantId, actorId, PermissionKeys.WarehouseWork, cancellationToken) is null) return (OrderResult.Forbidden, Array.Empty<OrderDto>());
        var take = limit ?? 50;
        if (take is < 1 or > 100 || (before is null) != (beforeId is null) || status is not (null or "placed" or "preparing" or "ready" or "handed_over" or "cancelled"))
            return (OrderResult.InvalidData, Array.Empty<OrderDto>());
        return (OrderResult.Success, await store.ListForWarehouseAsync(tenantId, actorId, status, take, before, beforeId, cancellationToken));
    }

    public async Task<(OrderResult Result, OrderDto? Order)> GetForWarehouseAsync(TenantId tenantId, UserId actorId, Guid orderId, CancellationToken cancellationToken)
    {
        if (await ScopeAsync(tenantId, actorId, PermissionKeys.WarehouseWork, cancellationToken) is null) return (OrderResult.Forbidden, null);
        var order = orderId == Guid.Empty ? null : await store.GetForWarehouseAsync(tenantId, actorId, orderId, cancellationToken);
        return order is null ? (OrderResult.NotFound, null) : (OrderResult.Success, order);
    }

    // Plan step 5.103: the sales manager, the accounts manager or the central warehouse officer checks the order and fixes the bonus of each line and the percentage discount (permission orders.finalize).
    public async Task<OrderResult> FinalizeAsync(TenantId tenantId, UserId actorId, Guid orderId, FinalizeOrderRequest? request, CancellationToken cancellationToken)
    {
        if (tenantId.IsEmpty || actorId.IsEmpty || await ScopeAsync(tenantId, actorId, PermissionKeys.OrdersFinalize, cancellationToken) is null) return OrderResult.Forbidden;
        if (orderId == Guid.Empty || Clean(request) is not { } clean) return OrderResult.InvalidData;
        return await store.FinalizeAsync(tenantId, actorId, orderId, clean.DiscountPercent!.Value, clean.Lines!, clean.PaymentType, cancellationToken);
    }

    public async Task<OrderResult> StartPreparingAsync(TenantId tenantId, UserId actorId, Guid orderId, CancellationToken cancellationToken)
    {
        if (await ScopeAsync(tenantId, actorId, PermissionKeys.WarehouseWork, cancellationToken) is null) return OrderResult.Forbidden;
        return orderId == Guid.Empty ? OrderResult.InvalidData : await store.StartPreparingAsync(tenantId, actorId, orderId, cancellationToken);
    }

    public async Task<OrderResult> MarkReadyAsync(TenantId tenantId, UserId actorId, Guid orderId, MarkReadyRequest request, CancellationToken cancellationToken)
    {
        if (await ScopeAsync(tenantId, actorId, PermissionKeys.WarehouseWork, cancellationToken) is null) return OrderResult.Forbidden;
        var lines = request.Lines;
        if (orderId == Guid.Empty || lines is null || lines.Count is 0 or > MaxLines ||
            lines.Any(l => l.LineNo is null or < 1 || l.Quantity is null or < 0 or > MaxQuantity || decimal.Round(l.Quantity.Value, 3) != l.Quantity || l.Reason?.Trim().Length > 300) ||
            lines.Select(l => l.LineNo).Distinct().Count() != lines.Count)
            return OrderResult.InvalidData;
        return await store.MarkReadyAsync(tenantId, actorId, orderId,
            lines.Select(l => l with { Reason = string.IsNullOrWhiteSpace(l.Reason) ? null : l.Reason.Trim() }).ToList(), cancellationToken);
    }

    public async Task<OrderResult> HandOverAsync(TenantId tenantId, UserId actorId, Guid orderId, HandOverRequest request, CancellationToken cancellationToken)
    {
        if (await ScopeAsync(tenantId, actorId, PermissionKeys.WarehouseWork, cancellationToken) is null) return OrderResult.Forbidden;
        if (orderId == Guid.Empty || request.DriverId is null || request.DriverId == Guid.Empty) return OrderResult.InvalidData;
        // Who may let goods without a batch go is chosen in the system settings (step 5.170); the store asks, also for an approval that was given before.
        return await store.HandOverAsync(tenantId, actorId, orderId, request.DriverId.Value, cancellationToken, request.ApproveUnbatched == true);
    }

    // ---- Delivery by the driver (plan step 2.4): needs delivery.work and only the orders assigned to the user ----

    public async Task<(OrderResult Result, IReadOnlyList<OrderDto> Items)> ListForDriverAsync(TenantId tenantId, UserId actorId, string? status, int? limit,
        DateTimeOffset? before, Guid? beforeId, CancellationToken cancellationToken)
    {
        if (await ScopeAsync(tenantId, actorId, PermissionKeys.DeliveryWork, cancellationToken) is null) return (OrderResult.Forbidden, Array.Empty<OrderDto>());
        var take = limit ?? 50;
        if (take is < 1 or > 100 || (before is null) != (beforeId is null) || status is not (null or "handed_over" or "picked_up" or "on_the_way" or "delivered" or "delivery_failed"))
            return (OrderResult.InvalidData, Array.Empty<OrderDto>());
        return (OrderResult.Success, await store.ListForDriverAsync(tenantId, actorId, status, take, before, beforeId, cancellationToken));
    }

    public async Task<(OrderResult Result, OrderDto? Order)> GetForDriverAsync(TenantId tenantId, UserId actorId, Guid orderId, CancellationToken cancellationToken)
    {
        if (await ScopeAsync(tenantId, actorId, PermissionKeys.DeliveryWork, cancellationToken) is null) return (OrderResult.Forbidden, null);
        var order = orderId == Guid.Empty ? null : await store.GetForDriverAsync(tenantId, actorId, orderId, cancellationToken);
        return order is null ? (OrderResult.NotFound, null) : (OrderResult.Success, order);
    }

    // step: "pickup" or "depart".
    public async Task<OrderResult> DriverStepAsync(TenantId tenantId, UserId actorId, Guid orderId, string step, DeliveryStepRequest request, CancellationToken cancellationToken)
    {
        if (await ScopeAsync(tenantId, actorId, PermissionKeys.DeliveryWork, cancellationToken) is null) return OrderResult.Forbidden;
        if (orderId == Guid.Empty) return OrderResult.InvalidData;
        var location = CheckLocation(request.Location, out var problem);
        return problem is not null ? problem.Value : await store.DriverStepAsync(tenantId, actorId, orderId, step, location, cancellationToken);
    }

    public async Task<OrderResult> DeliverAsync(TenantId tenantId, UserId actorId, Guid orderId, DeliverRequest request, CancellationToken cancellationToken)
    {
        if (await ScopeAsync(tenantId, actorId, PermissionKeys.DeliveryWork, cancellationToken) is null) return OrderResult.Forbidden;
        var receiver = request.ReceiverName?.Trim();
        var note = string.IsNullOrWhiteSpace(request.Note) ? null : request.Note.Trim();
        var lines = request.Lines;
        if (orderId == Guid.Empty || string.IsNullOrEmpty(receiver) || receiver.Length > 100 || note is { Length: > MaxNoteLength } ||
            lines is null || lines.Count is 0 or > MaxLines ||
            lines.Any(l => l.LineNo is null or < 1 || l.Quantity is null or < 0 or > MaxQuantity || decimal.Round(l.Quantity.Value, 3) != l.Quantity || l.Reason?.Trim().Length > 300) ||
            lines.Select(l => l.LineNo).Distinct().Count() != lines.Count || lines.All(l => l.Quantity == 0))
            return OrderResult.InvalidData;
        var location = CheckLocation(request.Location, out var problem);
        if (problem is not null) return problem.Value;
        if (!IsSignature(request.Signature, out var signature)) return OrderResult.InvalidData;
        return await store.DeliverAsync(tenantId, actorId, orderId, receiver, note,
            lines.Select(l => l with { Reason = string.IsNullOrWhiteSpace(l.Reason) ? null : l.Reason.Trim() }).ToList(), location, cancellationToken, signature);
    }

    private static bool IsSignature(string? text, out byte[]? image)
    {
        image = null;
        if (string.IsNullOrEmpty(text)) return true;
        var data = new byte[100_000];
        if (text.Length > 140_000 || !Convert.TryFromBase64String(text, data, out var length) || length < 60 || CatalogService.PhotoTypeOf(data.AsSpan(0, length)) != "image/png") return false;
        image = data[..length];
        return true;
    }

    // Read like the order itself: whoever may open it, and the driver who delivered it.
    public async Task<(OrderResult Result, byte[]? Image)> SignatureAsync(TenantId tenantId, UserId actorId, Guid orderId, CancellationToken cancellationToken)
    {
        var (result, _) = await GetAsync(tenantId, actorId, orderId, cancellationToken);
        if (result != OrderResult.Success) (result, _) = await GetForDriverAsync(tenantId, actorId, orderId, cancellationToken);
        if (result != OrderResult.Success) return (result, null);
        return await store.SignatureAsync(tenantId, orderId, cancellationToken) is { } image ? (OrderResult.Success, image) : (OrderResult.NotFound, null);
    }

    public async Task<OrderResult> FailDeliveryAsync(TenantId tenantId, UserId actorId, Guid orderId, FailDeliveryRequest request, CancellationToken cancellationToken)
    {
        if (await ScopeAsync(tenantId, actorId, PermissionKeys.DeliveryWork, cancellationToken) is null) return OrderResult.Forbidden;
        var reason = request.Reason?.Trim();
        if (orderId == Guid.Empty || string.IsNullOrEmpty(reason) || reason.Length > 300) return OrderResult.InvalidData;
        var location = CheckLocation(request.Location, out var problem);
        return problem is not null ? problem.Value : await store.FailDeliveryAsync(tenantId, actorId, orderId, reason, location, cancellationToken);
    }

    // The position is evidence, so it is optional; but it must be a real coordinate and not a position the phone says is fake.
    private static DeliveryLocation? CheckLocation(DeliveryLocation? location, out OrderResult? problem)
    {
        problem = null;
        if (location is null || (location.Latitude is null && location.Longitude is null)) return null;
        if (location.IsMocked) { problem = OrderResult.GpsMocked; return null; }
        if (location.Latitude is not (>= -90 and <= 90) || location.Longitude is not (>= -180 and <= 180) || location.AccuracyMeters is < 0 or > 100_000 ||
            double.IsNaN(location.Latitude.Value) || double.IsNaN(location.Longitude.Value))
        {
            problem = OrderResult.InvalidData;
            return null;
        }
        return location;
    }

    // Reading orders: the central warehouse officer (warehouse.central) sees the orders of everybody, whatever the data scope of the role (owner, 2026-12-01).
    private async Task<AccessScope?> OrdersReadScopeAsync(TenantId tenantId, UserId actorId, CancellationToken cancellationToken)
    {
        var scope = await ScopeAsync(tenantId, actorId, PermissionKeys.OrdersRead, cancellationToken);
        if (scope is null || scope.Scope == DataScope.Tenant) return scope;
        return await ScopeAsync(tenantId, actorId, PermissionKeys.WarehouseCentral, cancellationToken) is null ? scope : scope with { Scope = DataScope.Tenant, RegionId = null };
    }

    private Task<AccessScope?> ScopeAsync(TenantId tenantId, UserId actorId, string permission, CancellationToken cancellationToken) =>
        tenantId.IsEmpty || actorId.IsEmpty ? Task.FromResult<AccessScope?>(null) : permissions.GetAccessScopeAsync(tenantId, actorId, permission, cancellationToken);

    private static bool ValidQuantity(decimal? quantity) => quantity is > 0 and <= MaxQuantity && decimal.Round(quantity.Value, 3) == quantity.Value;

    private static bool CleanWarehouse(SaveWarehouseRequest request, out SaveWarehouseRequest? clean)
    {
        var name = request.Name?.Trim();
        var status = request.Status ?? "active";
        var kind = request.Kind ?? "company";
        clean = null;
        if (string.IsNullOrEmpty(name) || name.Length > 160 || status is not ("active" or "inactive") || kind is not ("company" or "wholesaler")) return false;
        if (request.IntakePolicy is not null && request.IntakePolicy is not ("manager_approval" or "require_batch")) return false;
        var address = string.IsNullOrWhiteSpace(request.Address) ? null : request.Address.Trim();
        var phone = string.IsNullOrWhiteSpace(request.Phone) ? null : request.Phone.Trim();
        if (request.CityId == Guid.Empty || address?.Length > 300 || phone?.Length > 40) return false;
        clean = request with { Name = name, Status = status, Kind = kind, Address = address, Phone = phone };
        return true;
    }
}

// Plan step 5.105: export of orders for managers. Layout "order" = one row per order, "line" = one row per product line.
public sealed record OrderExportFilter(DateOnly? From, DateOnly? To, string? Status, Guid? WarehouseId, Guid? CityId, Guid? VisitorId, Guid? DriverId,
    Guid? CustomerId, string? CustomerType, Guid? ProductId, string Layout);

public sealed record OrderExportRow(string Number, DateTimeOffset CreatedAt, string Status, Guid CustomerId, string CustomerCode, string CustomerName, string CustomerType,
    string? City, string Warehouse, string? Visitor, string? Driver, string Currency, decimal GrossTotal, decimal DiscountPercent, decimal Total, string? Note,
    string? ProductCode = null, string? ProductName = null, string? Unit = null, decimal? Quantity = null, decimal? Bonus = null, decimal? UnitPrice = null, decimal? LineTotal = null,
    decimal? Prepared = null, decimal? Delivered = null, string? ShortageReason = null, string? DeliveryReason = null, bool PricesHidden = false);

public static class OrderExport
{
    public const int MaxRows = 20000;
    public static readonly string[] Statuses = ["placed", "preparing", "ready", "handed_over", "picked_up", "on_the_way", "delivered", "delivery_failed", "cancelled"];

    private static string Cell(string? value)
    {
        if (string.IsNullOrEmpty(value)) return "";
        // A cell starting with = + - @ would run as a formula in Excel.
        var text = value[0] is '=' or '+' or '-' or '@' or '\t' or '\r' ? "'" + value : value;
        return text.IndexOfAny([',', '"', '\n', '\r']) >= 0 ? "\"" + text.Replace("\"", "\"\"") + "\"" : text;
    }

    private static string Num(decimal? value) => value?.ToString("0.####", System.Globalization.CultureInfo.InvariantCulture) ?? "";

    public static string ToCsv(IReadOnlyList<OrderExportRow> rows, bool lines, TimeZoneInfo zone)
    {
        var builder = new System.Text.StringBuilder();
        builder.Append("number,date,status,customer_code,customer,customer_type,city,warehouse,visitor,driver,currency,gross_total,discount_percent,total,note");
        if (lines) builder.Append(",product_code,product,unit,quantity,bonus,unit_price,line_total,prepared,delivered,shortage_reason,delivery_reason");
        builder.Append('\n');
        foreach (var r in rows)
        {
            var hidden = r.PricesHidden;
            builder.Append(string.Join(',', Cell(r.Number), TimeZoneInfo.ConvertTime(r.CreatedAt, zone).ToString("yyyy-MM-dd HH:mm", System.Globalization.CultureInfo.InvariantCulture),
                r.Status, Cell(r.CustomerCode), Cell(r.CustomerName), Cell(r.CustomerType), Cell(r.City), Cell(r.Warehouse), Cell(r.Visitor), Cell(r.Driver), r.Currency,
                hidden ? "" : Num(r.GrossTotal), Num(r.DiscountPercent), hidden ? "" : Num(r.Total), Cell(r.Note)));
            if (lines)
                builder.Append(',').Append(string.Join(',', Cell(r.ProductCode), Cell(r.ProductName), Cell(r.Unit), Num(r.Quantity), Num(r.Bonus),
                    hidden ? "" : Num(r.UnitPrice), hidden ? "" : Num(r.LineTotal), Num(r.Prepared), Num(r.Delivered), Cell(r.ShortageReason), Cell(r.DeliveryReason)));
            builder.Append('\n');
        }
        return builder.ToString();
    }
}
