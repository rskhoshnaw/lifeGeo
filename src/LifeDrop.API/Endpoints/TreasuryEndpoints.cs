using LifeDrop.Application.Accounting;

namespace LifeDrop.API.Endpoints;

// Cash boxes, bank accounts, the account of every payment method and transfers (step 5.150, docs/ERP-DESIGN.md).
public static class TreasuryEndpoints
{
    public static void MapTreasuryEndpoints(this WebApplication app)
    {
        app.MapGet("/accounting/money-accounts", async (HttpContext context, Treasury treasury, DatabaseSecurityState securityState, CancellationToken cancellationToken) =>
        {
            if (AccountingEndpoints.Refused(context, securityState, out var tenantId, out var actorId) is { } refused) return refused;
            var (result, rows) = await treasury.ListAccountsAsync(tenantId, actorId, cancellationToken);
            return result == LedgerResult.Success ? Results.Ok(rows) : LedgerEndpoints.ToError(result);
        }).WithName("ListMoneyAccounts").Describe().Produces<List<MoneyAccountDto>>(200);

        app.MapPost("/accounting/money-accounts", (CreateMoneyAccountRequest request, HttpContext context, Treasury treasury, DatabaseSecurityState securityState, CancellationToken cancellationToken) =>
            DoneAsync(context, securityState, (tenant, actor) => treasury.CreateAccountAsync(tenant, actor, request, cancellationToken))).WithName("CreateMoneyAccount").Describe().Produces(204).ProducesProblem(400).ProducesProblem(409);

        app.MapPut("/accounting/money-accounts/{accountId:guid}", (Guid accountId, UpdateMoneyAccountRequest request, HttpContext context, Treasury treasury, DatabaseSecurityState securityState, CancellationToken cancellationToken) =>
            DoneAsync(context, securityState, (tenant, actor) => treasury.UpdateAccountAsync(tenant, actor, accountId, request, cancellationToken))).WithName("UpdateMoneyAccount").Describe().Produces(204).ProducesProblem(400).ProducesProblem(404).ProducesProblem(409);

        app.MapGet("/accounting/money-defaults", async (HttpContext context, Treasury treasury, DatabaseSecurityState securityState, CancellationToken cancellationToken) =>
        {
            if (AccountingEndpoints.Refused(context, securityState, out var tenantId, out var actorId) is { } refused) return refused;
            var (result, rows) = await treasury.ListDefaultsAsync(tenantId, actorId, cancellationToken);
            return result == LedgerResult.Success ? Results.Ok(rows) : LedgerEndpoints.ToError(result);
        }).WithName("ListMoneyDefaults").Describe().Produces<List<MoneyDefaultDto>>(200);

        app.MapPut("/accounting/money-defaults", (SetMoneyDefaultRequest request, HttpContext context, Treasury treasury, DatabaseSecurityState securityState, CancellationToken cancellationToken) =>
            DoneAsync(context, securityState, (tenant, actor) => treasury.SetDefaultAsync(tenant, actor, request, cancellationToken))).WithName("SetMoneyDefault").Describe().Produces(204).ProducesProblem(400);

        app.MapGet("/accounting/money-transfers", async (long? before, int? limit, HttpContext context, Treasury treasury, DatabaseSecurityState securityState, CancellationToken cancellationToken) =>
        {
            if (AccountingEndpoints.Refused(context, securityState, out var tenantId, out var actorId) is { } refused) return refused;
            var (result, rows) = await treasury.ListTransfersAsync(tenantId, actorId, before, limit, cancellationToken);
            return result == LedgerResult.Success ? Results.Ok(rows) : LedgerEndpoints.ToError(result);
        }).WithName("ListMoneyTransfers").Describe().Produces<List<MoneyTransferDto>>(200).ProducesProblem(400);

        app.MapPost("/accounting/money-transfers", (MoneyTransferRequest request, HttpContext context, Treasury treasury, DatabaseSecurityState securityState, CancellationToken cancellationToken) =>
            DoneAsync(context, securityState, (tenant, actor) => treasury.TransferAsync(tenant, actor, request, cancellationToken))).WithName("CreateMoneyTransfer").Describe().Produces(204).ProducesProblem(400).ProducesProblem(409);

        app.MapPost("/accounting/money-transfers/{transferId:guid}/reverse", (Guid transferId, ReverseTransferRequest request, HttpContext context, Treasury treasury, DatabaseSecurityState securityState, CancellationToken cancellationToken) =>
            DoneAsync(context, securityState, (tenant, actor) => treasury.ReverseTransferAsync(tenant, actor, transferId, request, cancellationToken))).WithName("ReverseMoneyTransfer").Describe().Produces(204).ProducesProblem(400).ProducesProblem(404).ProducesProblem(409);
    }

    // A read that answers its value.
    internal static async Task<IResult> ValueAsync<T>(HttpContext context, DatabaseSecurityState securityState, Func<LifeDrop.Domain.Common.TenantId, LifeDrop.Domain.Common.UserId, Task<(LedgerResult Result, T? Value)>> read)
    {
        if (AccountingEndpoints.Refused(context, securityState, out var tenantId, out var actorId) is { } refused) return refused;
        var (result, value) = await read(tenantId, actorId);
        return result == LedgerResult.Success ? Results.Ok(value) : LedgerEndpoints.ToError(result);
    }

    // A write that answers nothing but whether it was done.
    internal static async Task<IResult> DoneAsync(HttpContext context, DatabaseSecurityState securityState, Func<LifeDrop.Domain.Common.TenantId, LifeDrop.Domain.Common.UserId, Task<LedgerResult>> work)
    {
        if (AccountingEndpoints.Refused(context, securityState, out var tenantId, out var actorId) is { } refused) return refused;
        var result = await work(tenantId, actorId);
        return result == LedgerResult.Success ? Results.NoContent() : LedgerEndpoints.ToError(result);
    }
}
