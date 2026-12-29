using System.IdentityModel.Tokens.Jwt;
using LifeDrop.Application.Orders;
using LifeDrop.Domain.Common;

namespace LifeDrop.API.Endpoints;

// Orders and warehouses (plan step 2.2). The caller never sends a price: the server works out every line (general or city price, then the
// customer's discounts). An order is "placed" only after this answer is 201 (or 200 for a retry of the same ClientRef).
public static class OrderEndpoints
{
    public static void MapOrderEndpoints(this WebApplication app)
    {
        // Plan step 5.59: what the order page offers: the company warehouses and the wholesalers of the caller's cities.
        app.MapGet("/warehouses/for-order", async (Guid? customerId, HttpContext context, OrderService service, DatabaseSecurityState securityState, CancellationToken cancellationToken) =>
        {
            if (securityState.IsInsecureDbRole) return Unavailable();
            if (!TryReadActor(context, out var tenantId, out var actorId)) return Results.Forbid();
            var (result, items) = await service.ListWarehousesForOrderAsync(tenantId, actorId, customerId, cancellationToken);
            return result == OrderResult.Success ? Results.Ok(items) : ToError(result);
        }).RequireAuthorization()
            .WithName("ListWarehousesForOrder").WithTags("Orders").Produces<List<WarehouseDto>>(200)
            .ProducesProblem(401).ProducesProblem(403).ProducesProblem(429).ProducesProblem(503);

        // Plan step 5.67: the warehouse of every city, and the cities of one warehouse (warehouses.manage).
        app.MapGet("/city-warehouses", async (HttpContext context, OrderService service, DatabaseSecurityState securityState, CancellationToken cancellationToken) =>
        {
            if (securityState.IsInsecureDbRole) return Unavailable();
            if (!TryReadActor(context, out var tenantId, out var actorId)) return Results.Forbid();
            var (result, items) = await service.ListCityWarehousesAsync(tenantId, actorId, cancellationToken);
            return result == OrderResult.Success ? Results.Ok(items) : ToError(result);
        }).RequireAuthorization()
            .WithName("ListCityWarehouses").WithTags("Orders").Produces<List<CityWarehouseDto>>(200)
            .ProducesProblem(401).ProducesProblem(403).ProducesProblem(429).ProducesProblem(503);

        app.MapPut("/warehouses/{warehouseId:guid}/cities", async (Guid warehouseId, SetWarehouseCitiesRequest request, HttpContext context, OrderService service,
            DatabaseSecurityState securityState, CancellationToken cancellationToken) =>
        {
            if (securityState.IsInsecureDbRole) return Unavailable();
            if (!TryReadActor(context, out var tenantId, out var actorId)) return Results.Forbid();
            var result = await service.SetWarehouseCitiesAsync(tenantId, actorId, warehouseId, request, cancellationToken);
            return result == OrderResult.Success ? Results.NoContent() : ToError(result);
        }).RequireAuthorization()
            .WithName("SetWarehouseCities").WithTags("Orders").Produces(204)
            .ProducesProblem(400).ProducesProblem(401).ProducesProblem(403).ProducesProblem(404).ProducesProblem(429).ProducesProblem(503);

        app.MapGet("/users/{userId:guid}/cities", async (Guid userId, HttpContext context, OrderService service, DatabaseSecurityState securityState, CancellationToken cancellationToken) =>
        {
            if (securityState.IsInsecureDbRole) return Unavailable();
            if (!TryReadActor(context, out var tenantId, out var actorId)) return Results.Forbid();
            var (result, items) = await service.GetUserCitiesAsync(tenantId, actorId, userId, cancellationToken);
            return result == OrderResult.Success ? Results.Ok(items) : ToError(result);
        }).RequireAuthorization()
            .WithName("GetUserCities").WithTags("Orders").Produces<List<Guid>>(200)
            .ProducesProblem(401).ProducesProblem(403).ProducesProblem(429).ProducesProblem(503);

        app.MapPut("/users/{userId:guid}/cities", async (Guid userId, SetUserCitiesRequest request, HttpContext context, OrderService service, DatabaseSecurityState securityState, CancellationToken cancellationToken) =>
        {
            if (securityState.IsInsecureDbRole) return Unavailable();
            if (!TryReadActor(context, out var tenantId, out var actorId)) return Results.Forbid();
            var result = await service.SetUserCitiesAsync(tenantId, actorId, userId, request, cancellationToken);
            return result == OrderResult.Success ? Results.NoContent() : ToError(result);
        }).RequireAuthorization()
            .WithName("SetUserCities").WithTags("Orders").Produces(204)
            .ProducesProblem(400).ProducesProblem(401).ProducesProblem(403).ProducesProblem(404).ProducesProblem(429).ProducesProblem(503);

        app.MapGet("/warehouses", async (bool? includeInactive, HttpContext context, OrderService service, DatabaseSecurityState securityState, CancellationToken cancellationToken) =>
        {
            if (securityState.IsInsecureDbRole) return Unavailable();
            if (!TryReadActor(context, out var tenantId, out var actorId)) return Results.Forbid();
            var (result, items) = await service.ListWarehousesAsync(tenantId, actorId, includeInactive == true, cancellationToken);
            return result == OrderResult.Success ? Results.Ok(items) : ToError(result);
        }).RequireAuthorization()
            .WithName("ListWarehouses").WithTags("Orders").Produces<List<WarehouseDto>>(200)
            .ProducesProblem(401).ProducesProblem(403).ProducesProblem(429).ProducesProblem(503);

        app.MapPost("/warehouses", async (SaveWarehouseRequest request, HttpContext context, OrderService service, DatabaseSecurityState securityState, CancellationToken cancellationToken) =>
        {
            if (securityState.IsInsecureDbRole) return Unavailable();
            if (!TryReadActor(context, out var tenantId, out var actorId)) return Results.Forbid();
            var (result, id) = await service.CreateWarehouseAsync(tenantId, actorId, request, cancellationToken);
            return result == OrderResult.Success ? Results.Created($"/warehouses/{id}", new CreatedResponse(id!.Value)) : ToError(result);
        }).RequireAuthorization()
            .WithName("CreateWarehouse").WithTags("Orders").Produces<CreatedResponse>(201)
            .ProducesProblem(400).ProducesProblem(401).ProducesProblem(403).ProducesProblem(409).ProducesProblem(429).ProducesProblem(503);

        app.MapPut("/warehouses/{warehouseId:guid}", async (Guid warehouseId, SaveWarehouseRequest request, HttpContext context, OrderService service,
            DatabaseSecurityState securityState, CancellationToken cancellationToken) =>
        {
            if (securityState.IsInsecureDbRole) return Unavailable();
            if (!TryReadActor(context, out var tenantId, out var actorId)) return Results.Forbid();
            var result = await service.UpdateWarehouseAsync(tenantId, actorId, warehouseId, request, cancellationToken);
            return result == OrderResult.Success ? Results.NoContent() : ToError(result);
        }).RequireAuthorization()
            .WithName("UpdateWarehouse").WithTags("Orders").Produces(204)
            .ProducesProblem(400).ProducesProblem(401).ProducesProblem(403).ProducesProblem(404).ProducesProblem(429).ProducesProblem(503);

        // Stock per warehouse (owner request 2026-11-13): the managers see every warehouse, a warehouse worker only his own.
        app.MapGet("/warehouses/stock", async (HttpContext context, OrderService service, DatabaseSecurityState securityState, CancellationToken cancellationToken) =>
        {
            if (securityState.IsInsecureDbRole) return Unavailable();
            if (!TryReadActor(context, out var tenantId, out var actorId)) return Results.Forbid();
            var (result, items) = await service.ListStockAsync(tenantId, actorId, cancellationToken);
            return result == OrderResult.Success ? Results.Ok(items) : ToError(result);
        }).RequireAuthorization()
            .WithName("ListWarehouseStock").WithTags("Warehouse").Produces<List<WarehouseStockDto>>(200)
            .ProducesProblem(401).ProducesProblem(403).ProducesProblem(429).ProducesProblem(503);

        // Step 5.136: cash and credit per Iraq day and currency (both days required, at most a year apart).
        app.MapGet("/reports/daily-cash", async (DateOnly from, DateOnly to, HttpContext context, OrderService service, DatabaseSecurityState securityState, CancellationToken cancellationToken) =>
        {
            if (securityState.IsInsecureDbRole) return Unavailable();
            if (!TryReadActor(context, out var tenantId, out var actorId)) return Results.Forbid();
            var (result, rows) = await service.DailyCashAsync(tenantId, actorId, from, to, cancellationToken);
            return result == OrderResult.Success ? Results.Ok(rows) : ToError(result);
        }).RequireAuthorization()
            .WithName("ListDailyCash").WithTags("Reports").Produces<List<DailyCashRowDto>>(200)
            .ProducesProblem(400).ProducesProblem(401).ProducesProblem(403).ProducesProblem(429).ProducesProblem(503);

        // Step 5.135: the batches that expire within the given days (default 90; expired ones are included).
        app.MapGet("/warehouses/expiring", async (int? days, HttpContext context, OrderService service, DatabaseSecurityState securityState, CancellationToken cancellationToken) =>
        {
            if (securityState.IsInsecureDbRole) return Unavailable();
            if (!TryReadActor(context, out var tenantId, out var actorId)) return Results.Forbid();
            var (result, rows) = await service.ListExpiringAsync(tenantId, actorId, days ?? 90, cancellationToken);
            return result == OrderResult.Success ? Results.Ok(rows) : ToError(result);
        }).RequireAuthorization()
            .WithName("ListExpiringBatches").WithTags("Warehouse").Produces<List<ExpiringBatchDto>>(200)
            .ProducesProblem(400).ProducesProblem(401).ProducesProblem(403).ProducesProblem(429).ProducesProblem(503);

        // Step 5.134: the movements of the warehouses over a period (Iraq days, optional from and to).
        app.MapGet("/warehouses/movements", async (DateOnly? from, DateOnly? to, HttpContext context, OrderService service, DatabaseSecurityState securityState, CancellationToken cancellationToken) =>
        {
            if (securityState.IsInsecureDbRole) return Unavailable();
            if (!TryReadActor(context, out var tenantId, out var actorId)) return Results.Forbid();
            var (result, rows) = await service.ListMovementsAsync(tenantId, actorId, from, to, cancellationToken);
            return result == OrderResult.Success ? Results.Ok(rows) : ToError(result);
        }).RequireAuthorization()
            .WithName("ListWarehouseMovements").WithTags("Warehouse").Produces<List<StockMovementRowDto>>(200)
            .ProducesProblem(400).ProducesProblem(401).ProducesProblem(403).ProducesProblem(429).ProducesProblem(503);

        app.MapPut("/warehouses/{warehouseId:guid}/stock/{productId:guid}", async (Guid warehouseId, Guid productId, SetStockRequest request, HttpContext context, OrderService service,
            DatabaseSecurityState securityState, CancellationToken cancellationToken) =>
        {
            if (securityState.IsInsecureDbRole) return Unavailable();
            if (!TryReadActor(context, out var tenantId, out var actorId)) return Results.Forbid();
            var result = await service.SetStockAsync(tenantId, actorId, warehouseId, productId, request, cancellationToken);
            return result == OrderResult.Success ? Results.NoContent() : ToError(result);
        }).RequireAuthorization()
            .WithName("SetWarehouseStock").WithTags("Warehouse").Produces(204)
            .ProducesProblem(400).ProducesProblem(401).ProducesProblem(403).ProducesProblem(404).ProducesProblem(429).ProducesProblem(503);

        // Damaged and expired goods held apart in a warehouse (plan step 5.56): write sellable stock off into them, or set the figure after the goods were thrown away.
        app.MapPost("/warehouses/{warehouseId:guid}/stock/{productId:guid}/write-off", async (Guid warehouseId, Guid productId, WriteOffRequest request, HttpContext context, OrderService service,
            DatabaseSecurityState securityState, CancellationToken cancellationToken) =>
        {
            if (securityState.IsInsecureDbRole) return Unavailable();
            if (!TryReadActor(context, out var tenantId, out var actorId)) return Results.Forbid();
            var result = await service.WriteOffAsync(tenantId, actorId, warehouseId, productId, request, cancellationToken);
            return result == OrderResult.Success ? Results.NoContent() : ToError(result);
        }).RequireAuthorization()
            .WithName("WriteOffWarehouseStock").WithTags("Warehouse").Produces(204)
            .ProducesProblem(400).ProducesProblem(401).ProducesProblem(403).ProducesProblem(404).ProducesProblem(409).ProducesProblem(429).ProducesProblem(503);

        app.MapPut("/warehouses/{warehouseId:guid}/damaged/{productId:guid}", async (Guid warehouseId, Guid productId, SetStockRequest request, HttpContext context, OrderService service,
            DatabaseSecurityState securityState, CancellationToken cancellationToken) =>
        {
            if (securityState.IsInsecureDbRole) return Unavailable();
            if (!TryReadActor(context, out var tenantId, out var actorId)) return Results.Forbid();
            var result = await service.SetDamagedAsync(tenantId, actorId, warehouseId, productId, request, cancellationToken);
            return result == OrderResult.Success ? Results.NoContent() : ToError(result);
        }).RequireAuthorization()
            .WithName("SetWarehouseDamagedStock").WithTags("Warehouse").Produces(204)
            .ProducesProblem(400).ProducesProblem(401).ProducesProblem(403).ProducesProblem(404).ProducesProblem(429).ProducesProblem(503);

        // Staff of a warehouse (plan step 2.3): who works where, set by the sales manager.
        app.MapGet("/warehouses/{warehouseId:guid}/staff", async (Guid warehouseId, HttpContext context, OrderService service, DatabaseSecurityState securityState, CancellationToken cancellationToken) =>
        {
            if (securityState.IsInsecureDbRole) return Unavailable();
            if (!TryReadActor(context, out var tenantId, out var actorId)) return Results.Forbid();
            var (result, items) = await service.ListStaffAsync(tenantId, actorId, warehouseId, cancellationToken);
            return result == OrderResult.Success ? Results.Ok(items) : ToError(result);
        }).RequireAuthorization()
            .WithName("ListWarehouseStaff").WithTags("Warehouse").Produces<List<StaffMemberDto>>(200)
            .ProducesProblem(401).ProducesProblem(403).ProducesProblem(404).ProducesProblem(429).ProducesProblem(503);

        app.MapPost("/warehouses/{warehouseId:guid}/staff", async (Guid warehouseId, AddStaffRequest request, HttpContext context, OrderService service,
            DatabaseSecurityState securityState, CancellationToken cancellationToken) =>
        {
            if (securityState.IsInsecureDbRole) return Unavailable();
            if (!TryReadActor(context, out var tenantId, out var actorId)) return Results.Forbid();
            var result = await service.AddStaffAsync(tenantId, actorId, warehouseId, request, cancellationToken);
            return result == OrderResult.Success ? Results.NoContent() : ToError(result);
        }).RequireAuthorization()
            .WithName("AddWarehouseStaff").WithTags("Warehouse").Produces(204)
            .ProducesProblem(400).ProducesProblem(401).ProducesProblem(403).ProducesProblem(404).ProducesProblem(429).ProducesProblem(503);

        app.MapDelete("/warehouses/{warehouseId:guid}/staff/{userId:guid}", async (Guid warehouseId, Guid userId, HttpContext context, OrderService service,
            DatabaseSecurityState securityState, CancellationToken cancellationToken) =>
        {
            if (securityState.IsInsecureDbRole) return Unavailable();
            if (!TryReadActor(context, out var tenantId, out var actorId)) return Results.Forbid();
            var result = await service.RemoveStaffAsync(tenantId, actorId, warehouseId, userId, cancellationToken);
            return result == OrderResult.Success ? Results.NoContent() : ToError(result);
        }).RequireAuthorization()
            .WithName("RemoveWarehouseStaff").WithTags("Warehouse").Produces(204)
            .ProducesProblem(401).ProducesProblem(403).ProducesProblem(404).ProducesProblem(429).ProducesProblem(503);

        // Warehouse work (plan step 2.3): the orders of the warehouses the user works in, nothing else.
        app.MapGet("/warehouse/orders", async (string? status, int? limit, DateTimeOffset? before, Guid? beforeId, HttpContext context, OrderService service,
            DatabaseSecurityState securityState, CancellationToken cancellationToken) =>
        {
            if (securityState.IsInsecureDbRole) return Unavailable();
            if (!TryReadActor(context, out var tenantId, out var actorId)) return Results.Forbid();
            var (result, items) = await service.ListForWarehouseAsync(tenantId, actorId, status, limit, before, beforeId, cancellationToken);
            return result == OrderResult.Success ? Results.Ok(items) : ToError(result);
        }).RequireAuthorization()
            .WithName("ListWarehouseOrders").WithTags("Warehouse").Produces<List<OrderDto>>(200)
            .ProducesProblem(400).ProducesProblem(401).ProducesProblem(403).ProducesProblem(429).ProducesProblem(503);

        app.MapGet("/warehouse/orders/{orderId:guid}", async (Guid orderId, HttpContext context, OrderService service, DatabaseSecurityState securityState, CancellationToken cancellationToken) =>
        {
            if (securityState.IsInsecureDbRole) return Unavailable();
            if (!TryReadActor(context, out var tenantId, out var actorId)) return Results.Forbid();
            var (result, order) = await service.GetForWarehouseAsync(tenantId, actorId, orderId, cancellationToken);
            return result == OrderResult.Success ? Results.Ok(order) : ToError(result);
        }).RequireAuthorization()
            .WithName("GetWarehouseOrder").WithTags("Warehouse").Produces<OrderDto>(200)
            .ProducesProblem(401).ProducesProblem(403).ProducesProblem(404).ProducesProblem(429).ProducesProblem(503);

        app.MapPost("/warehouse/orders/{orderId:guid}/start", async (Guid orderId, HttpContext context, OrderService service, DatabaseSecurityState securityState, CancellationToken cancellationToken) =>
        {
            if (securityState.IsInsecureDbRole) return Unavailable();
            if (!TryReadActor(context, out var tenantId, out var actorId)) return Results.Forbid();
            var result = await service.StartPreparingAsync(tenantId, actorId, orderId, cancellationToken);
            return result == OrderResult.Success ? Results.NoContent() : ToError(result);
        }).RequireAuthorization()
            .WithName("StartPreparingOrder").WithTags("Warehouse").Produces(204)
            .ProducesProblem(400).ProducesProblem(401).ProducesProblem(403).ProducesProblem(404).ProducesProblem(409).ProducesProblem(429).ProducesProblem(503);

        app.MapPost("/warehouse/orders/{orderId:guid}/ready", async (Guid orderId, MarkReadyRequest request, HttpContext context, OrderService service,
            DatabaseSecurityState securityState, CancellationToken cancellationToken) =>
        {
            if (securityState.IsInsecureDbRole) return Unavailable();
            if (!TryReadActor(context, out var tenantId, out var actorId)) return Results.Forbid();
            var result = await service.MarkReadyAsync(tenantId, actorId, orderId, request, cancellationToken);
            return result == OrderResult.Success ? Results.NoContent() : ToError(result);
        }).RequireAuthorization()
            .WithName("MarkOrderReady").WithTags("Warehouse").Produces(204)
            .ProducesProblem(400).ProducesProblem(401).ProducesProblem(403).ProducesProblem(404).ProducesProblem(409).ProducesProblem(429).ProducesProblem(503);

        app.MapPost("/warehouse/orders/{orderId:guid}/handover", async (Guid orderId, HandOverRequest request, HttpContext context, OrderService service,
            DatabaseSecurityState securityState, CancellationToken cancellationToken) =>
        {
            if (securityState.IsInsecureDbRole) return Unavailable();
            if (!TryReadActor(context, out var tenantId, out var actorId)) return Results.Forbid();
            var result = await service.HandOverAsync(tenantId, actorId, orderId, request, cancellationToken);
            return result == OrderResult.Success ? Results.NoContent() : ToError(result);
        }).RequireAuthorization()
            .WithName("HandOverOrder").WithTags("Warehouse").Produces(204)
            .ProducesProblem(400).ProducesProblem(401).ProducesProblem(403).ProducesProblem(404).ProducesProblem(409).ProducesProblem(429).ProducesProblem(503);

        app.MapGet("/warehouse/drivers", async (HttpContext context, OrderService service, DatabaseSecurityState securityState, CancellationToken cancellationToken) =>
        {
            if (securityState.IsInsecureDbRole) return Unavailable();
            if (!TryReadActor(context, out var tenantId, out var actorId)) return Results.Forbid();
            var (result, items) = await service.ListDriversAsync(tenantId, actorId, cancellationToken);
            return result == OrderResult.Success ? Results.Ok(items) : ToError(result);
        }).RequireAuthorization()
            .WithName("ListDrivers").WithTags("Warehouse").Produces<List<DriverDto>>(200)
            .ProducesProblem(401).ProducesProblem(403).ProducesProblem(429).ProducesProblem(503);

        // Delivery by the driver (plan step 2.4): only the orders assigned to the driver.
        app.MapGet("/deliveries", async (string? status, int? limit, DateTimeOffset? before, Guid? beforeId, HttpContext context, OrderService service,
            DatabaseSecurityState securityState, CancellationToken cancellationToken) =>
        {
            if (securityState.IsInsecureDbRole) return Unavailable();
            if (!TryReadActor(context, out var tenantId, out var actorId)) return Results.Forbid();
            var (result, items) = await service.ListForDriverAsync(tenantId, actorId, status, limit, before, beforeId, cancellationToken);
            return result == OrderResult.Success ? Results.Ok(items) : ToError(result);
        }).RequireAuthorization()
            .WithName("ListDeliveries").WithTags("Delivery").Produces<List<OrderDto>>(200)
            .ProducesProblem(400).ProducesProblem(401).ProducesProblem(403).ProducesProblem(429).ProducesProblem(503);

        app.MapGet("/deliveries/{orderId:guid}", async (Guid orderId, HttpContext context, OrderService service, DatabaseSecurityState securityState, CancellationToken cancellationToken) =>
        {
            if (securityState.IsInsecureDbRole) return Unavailable();
            if (!TryReadActor(context, out var tenantId, out var actorId)) return Results.Forbid();
            var (result, order) = await service.GetForDriverAsync(tenantId, actorId, orderId, cancellationToken);
            return result == OrderResult.Success ? Results.Ok(order) : ToError(result);
        }).RequireAuthorization()
            .WithName("GetDelivery").WithTags("Delivery").Produces<OrderDto>(200)
            .ProducesProblem(401).ProducesProblem(403).ProducesProblem(404).ProducesProblem(429).ProducesProblem(503);

        foreach (var step in new[] { "pickup", "depart" })
        {
            app.MapPost($"/deliveries/{{orderId:guid}}/{step}", async (Guid orderId, DeliveryStepRequest? request, HttpContext context, OrderService service,
                DatabaseSecurityState securityState, CancellationToken cancellationToken) =>
            {
                if (securityState.IsInsecureDbRole) return Unavailable();
                if (!TryReadActor(context, out var tenantId, out var actorId)) return Results.Forbid();
                var result = await service.DriverStepAsync(tenantId, actorId, orderId, step, request ?? new DeliveryStepRequest(), cancellationToken);
                return result == OrderResult.Success ? Results.NoContent() : ToError(result);
            }).RequireAuthorization()
                .WithName(step == "pickup" ? "PickUpDelivery" : "DepartDelivery").WithTags("Delivery").Produces(204)
                .ProducesProblem(400).ProducesProblem(401).ProducesProblem(403).ProducesProblem(404).ProducesProblem(409).ProducesProblem(422).ProducesProblem(429).ProducesProblem(503);
        }

        app.MapPost("/deliveries/{orderId:guid}/deliver", async (Guid orderId, DeliverRequest request, HttpContext context, OrderService service,
            DatabaseSecurityState securityState, CancellationToken cancellationToken) =>
        {
            if (securityState.IsInsecureDbRole) return Unavailable();
            if (!TryReadActor(context, out var tenantId, out var actorId)) return Results.Forbid();
            var result = await service.DeliverAsync(tenantId, actorId, orderId, request, cancellationToken);
            return result == OrderResult.Success ? Results.NoContent() : ToError(result);
        }).RequireAuthorization()
            .WithName("DeliverOrder").WithTags("Delivery").Produces(204)
            .ProducesProblem(400).ProducesProblem(401).ProducesProblem(403).ProducesProblem(404).ProducesProblem(409).ProducesProblem(422).ProducesProblem(429).ProducesProblem(503);

        app.MapPost("/deliveries/{orderId:guid}/fail", async (Guid orderId, FailDeliveryRequest request, HttpContext context, OrderService service,
            DatabaseSecurityState securityState, CancellationToken cancellationToken) =>
        {
            if (securityState.IsInsecureDbRole) return Unavailable();
            if (!TryReadActor(context, out var tenantId, out var actorId)) return Results.Forbid();
            var result = await service.FailDeliveryAsync(tenantId, actorId, orderId, request, cancellationToken);
            return result == OrderResult.Success ? Results.NoContent() : ToError(result);
        }).RequireAuthorization()
            .WithName("FailDelivery").WithTags("Delivery").Produces(204)
            .ProducesProblem(400).ProducesProblem(401).ProducesProblem(403).ProducesProblem(404).ProducesProblem(409).ProducesProblem(422).ProducesProblem(429).ProducesProblem(503);

        app.MapPost("/orders", async (CreateOrderRequest request, HttpContext context, OrderService service, DatabaseSecurityState securityState, CancellationToken cancellationToken) =>
        {
            if (securityState.IsInsecureDbRole) return Unavailable();
            if (!TryReadActor(context, out var tenantId, out var actorId)) return Results.Forbid();
            var (result, order) = await service.CreateAsync(tenantId, actorId, request, cancellationToken);
            if (result != OrderResult.Success) return ToError(result);
            return order!.Replayed ? Results.Ok(order) : Results.Created($"/orders/{order.Id}", order);
        }).RequireAuthorization()
            .WithName("CreateOrder").WithTags("Orders").Produces<CreatedOrderDto>(201).Produces<CreatedOrderDto>(200)
            .ProducesProblem(400).ProducesProblem(401).ProducesProblem(403).ProducesProblem(404).ProducesProblem(409).ProducesProblem(429).ProducesProblem(503);

        // Plan step 5.168: q (number, customer, invoice, warehouse, person), sellerId, driverId, payment (paid | partial | unpaid) and the days are optional; without them the list is what it always was.
        app.MapGet("/orders", async (Guid? customerId, string? status, int? limit, DateTimeOffset? before, Guid? beforeId, string? q, Guid? sellerId, Guid? driverId, string? payment, DateOnly? from, DateOnly? to, HttpContext context, OrderService service,
            DatabaseSecurityState securityState, CancellationToken cancellationToken) =>
        {
            if (securityState.IsInsecureDbRole) return Unavailable();
            if (!TryReadActor(context, out var tenantId, out var actorId)) return Results.Forbid();
            var (result, items) = await service.ListAsync(tenantId, actorId, new OrderListFilter(customerId, status, q, sellerId, driverId, payment, from, to), limit, before, beforeId, cancellationToken);
            return result == OrderResult.Success ? Results.Ok(items) : ToError(result);
        }).RequireAuthorization()
            .WithName("ListOrders").WithTags("Orders").Produces<List<OrderDto>>(200)
            .ProducesProblem(400).ProducesProblem(401).ProducesProblem(403).ProducesProblem(429).ProducesProblem(503);

        // Plan step 5.168: how many orders of the same filter are in each status, and the sellers and drivers to choose from.
        app.MapGet("/orders/counts", async (Guid? customerId, string? q, Guid? sellerId, Guid? driverId, string? payment, DateOnly? from, DateOnly? to, HttpContext context, OrderService service,
            DatabaseSecurityState securityState, CancellationToken cancellationToken) =>
        {
            if (securityState.IsInsecureDbRole) return Unavailable();
            if (!TryReadActor(context, out var tenantId, out var actorId)) return Results.Forbid();
            var (result, counts) = await service.CountAsync(tenantId, actorId, new OrderListFilter(customerId, null, q, sellerId, driverId, payment, from, to), cancellationToken);
            return result == OrderResult.Success ? Results.Ok(counts) : ToError(result);
        }).RequireAuthorization()
            .WithName("CountOrders").WithTags("Orders").Produces<OrderCountsDto>(200)
            .ProducesProblem(400).ProducesProblem(401).ProducesProblem(403).ProducesProblem(429).ProducesProblem(503);

        // Plan step 5.105: CSV (opens in Excel) of the orders in the caller's scope, one row per order or per product line.
        app.MapGet("/orders/export", async (DateOnly? from, DateOnly? to, string? status, Guid? warehouseId, Guid? cityId, Guid? visitorId, Guid? driverId, Guid? customerId,
            string? customerType, Guid? productId, string? layout, HttpContext context, OrderService service, DatabaseSecurityState securityState, CancellationToken cancellationToken) =>
        {
            if (securityState.IsInsecureDbRole) return Unavailable();
            if (!TryReadActor(context, out var tenantId, out var actorId)) return Results.Forbid();
            var (result, csv) = await service.ExportAsync(tenantId, actorId,
                new OrderExportFilter(from, to, status, warehouseId, cityId, visitorId, driverId, customerId, customerType, productId, layout ?? "order"), cancellationToken);
            return result == OrderResult.Success ? Results.Text("\uFEFF" + csv, "text/csv; charset=utf-8") : ToError(result);
        }).RequireAuthorization()
            .WithName("ExportOrders").WithTags("Orders").Produces(200, contentType: "text/csv")
            .ProducesProblem(400).ProducesProblem(401).ProducesProblem(403).ProducesProblem(409).ProducesProblem(429).ProducesProblem(503);

        // Plan step 5.104: shortages and returns at delivery (warehouse officer: own warehouses; sales manager: orders in scope).
        app.MapGet("/orders/delivery-issues", async (int? days, HttpContext context, OrderService service, DatabaseSecurityState securityState, CancellationToken cancellationToken) =>
        {
            if (securityState.IsInsecureDbRole) return Unavailable();
            if (!TryReadActor(context, out var tenantId, out var actorId)) return Results.Forbid();
            var (result, items) = await service.ListDeliveryIssuesAsync(tenantId, actorId, days, cancellationToken);
            return result == OrderResult.Success ? Results.Ok(items) : ToError(result);
        }).RequireAuthorization()
            .WithName("ListDeliveryIssues").WithTags("Orders").Produces<List<OrderDto>>(200)
            .ProducesProblem(400).ProducesProblem(401).ProducesProblem(403).ProducesProblem(429).ProducesProblem(503);

        app.MapGet("/orders/{orderId:guid}", async (Guid orderId, HttpContext context, OrderService service, DatabaseSecurityState securityState, CancellationToken cancellationToken) =>
        {
            if (securityState.IsInsecureDbRole) return Unavailable();
            if (!TryReadActor(context, out var tenantId, out var actorId)) return Results.Forbid();
            var (result, order) = await service.GetAsync(tenantId, actorId, orderId, cancellationToken);
            return result == OrderResult.Success ? Results.Ok(order) : ToError(result);
        }).RequireAuthorization()
            .WithName("GetOrder").WithTags("Orders").Produces<OrderDto>(200)
            .ProducesProblem(401).ProducesProblem(403).ProducesProblem(404).ProducesProblem(429).ProducesProblem(503);

        // Plan step 5.103: check the order and fix the bonus of each line and the percentage discount (orders.finalize), while the order is placed or preparing.
        // Plan step 5.176: the signature of whoever took the goods, as the PNG itself.
        app.MapGet("/orders/{orderId:guid}/signature", async (Guid orderId, HttpContext context, OrderService service, DatabaseSecurityState securityState, CancellationToken cancellationToken) =>
        {
            if (securityState.IsInsecureDbRole) return Unavailable();
            if (!TryReadActor(context, out var tenantId, out var actorId)) return Results.Forbid();
            var (result, image) = await service.SignatureAsync(tenantId, actorId, orderId, cancellationToken);
            context.Response.Headers.CacheControl = "private, no-store";
            return result == OrderResult.Success ? Results.File(image!, "image/png") : ToError(result);
        }).RequireAuthorization()
            .WithName("GetDeliverySignature").WithTags("Orders").Produces(200, contentType: "image/png")
            .ProducesProblem(401).ProducesProblem(403).ProducesProblem(404).ProducesProblem(429).ProducesProblem(503);

        app.MapPost("/orders/{orderId:guid}/finalize", async (Guid orderId, FinalizeOrderRequest request, HttpContext context, OrderService service, DatabaseSecurityState securityState,
            CancellationToken cancellationToken) =>
        {
            if (securityState.IsInsecureDbRole) return Unavailable();
            if (!TryReadActor(context, out var tenantId, out var actorId)) return Results.Forbid();
            var result = await service.FinalizeAsync(tenantId, actorId, orderId, request, cancellationToken);
            return result == OrderResult.Success ? Results.NoContent() : ToError(result);
        }).RequireAuthorization()
            .WithName("FinalizeOrder").WithTags("Orders").Produces(204)
            .ProducesProblem(400).ProducesProblem(401).ProducesProblem(403).ProducesProblem(404).ProducesProblem(409).ProducesProblem(429).ProducesProblem(503);

        app.MapPost("/orders/{orderId:guid}/cancel", async (Guid orderId, CancelOrderRequest request, HttpContext context, OrderService service,
            DatabaseSecurityState securityState, CancellationToken cancellationToken) =>
        {
            if (securityState.IsInsecureDbRole) return Unavailable();
            if (!TryReadActor(context, out var tenantId, out var actorId)) return Results.Forbid();
            var result = await service.CancelAsync(tenantId, actorId, orderId, request, cancellationToken);
            return result == OrderResult.Success ? Results.NoContent() : ToError(result);
        }).RequireAuthorization()
            .WithName("CancelOrder").WithTags("Orders").Produces(204)
            .ProducesProblem(400).ProducesProblem(401).ProducesProblem(403).ProducesProblem(404).ProducesProblem(409).ProducesProblem(429).ProducesProblem(503);
    }

    private static bool TryReadActor(HttpContext context, out TenantId tenantId, out UserId actorId)
    {
        var subject = context.User.FindFirst(JwtRegisteredClaimNames.Sub)?.Value;
        var tenant = context.User.FindFirst("tenant_id")?.Value;
        var valid = Guid.TryParse(subject, out var actor) && actor != Guid.Empty &&
                    Guid.TryParse(tenant, out var tenantGuid) && tenantGuid != Guid.Empty;
        tenantId = valid ? new TenantId(Guid.Parse(tenant!)) : default;
        actorId = valid ? new UserId(actor) : default;
        return valid;
    }

    private static IResult Unavailable() => ApiErrors.Problem(StatusCodes.Status503ServiceUnavailable, ApiErrors.ServiceUnavailable);

    private static IResult ToError(OrderResult result) => result switch
    {
        OrderResult.InvalidData => ApiErrors.Problem(StatusCodes.Status400BadRequest, ApiErrors.InvalidData),
        OrderResult.CurrencyMismatch => ApiErrors.Problem(StatusCodes.Status400BadRequest, ApiErrors.CurrencyMismatch),
        OrderResult.NotFound => ApiErrors.Problem(StatusCodes.Status404NotFound, ApiErrors.NotFound),
        OrderResult.CustomerNotApproved => ApiErrors.Problem(StatusCodes.Status409Conflict, ApiErrors.CustomerNotApproved),
        OrderResult.OutOfStock => ApiErrors.Problem(StatusCodes.Status409Conflict, ApiErrors.OutOfStock),
        OrderResult.UnbatchedApprovalRequired => ApiErrors.Problem(StatusCodes.Status409Conflict, ApiErrors.UnbatchedApprovalRequired),
        OrderResult.ApprovalRequired => ApiErrors.Problem(StatusCodes.Status409Conflict, ApiErrors.ApprovalRequired),
        OrderResult.NotFinalized => ApiErrors.Problem(StatusCodes.Status409Conflict, ApiErrors.NotFinalized),
        OrderResult.WarehouseNotAllowed => ApiErrors.Problem(StatusCodes.Status409Conflict, ApiErrors.WarehouseNotAllowed),
        OrderResult.NoCityWarehouse => ApiErrors.Problem(StatusCodes.Status409Conflict, ApiErrors.NoCityWarehouse),
        OrderResult.Conflict => ApiErrors.Problem(StatusCodes.Status409Conflict, ApiErrors.Conflict),
        OrderResult.GpsMocked => ApiErrors.Problem(StatusCodes.Status422UnprocessableEntity, ApiErrors.GpsMocked),
        _ => Results.Forbid()
    };
}
