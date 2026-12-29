using LifeDrop.Application.Accounting;

namespace LifeDrop.API.Endpoints;

public sealed record AccountCreatedDto(Guid Id);
public sealed record DraftSavedDto(Guid Id, int Version);
public sealed record PostDraftRequest(int Version);
public sealed record RateOnDayDto(DateOnly Date, decimal? Rate);

// The general ledger (step 5.148, docs/ERP-DESIGN.md): the chart of accounts, voucher drafts, posted entries and their reversal.
public static class LedgerEndpoints
{
    public static void MapLedgerEndpoints(this WebApplication app)
    {
        app.MapGet("/accounting/accounts", async (HttpContext context, GeneralLedger ledger, DatabaseSecurityState securityState, CancellationToken cancellationToken) =>
        {
            if (AccountingEndpoints.Refused(context, securityState, out var tenantId, out var actorId) is { } refused) return refused;
            var (result, rows) = await ledger.ListAccountsAsync(tenantId, actorId, cancellationToken);
            return result == LedgerResult.Success ? Results.Ok(rows) : ToError(result);
        }).WithName("ListGlAccounts").Describe().Produces<List<GlAccountDto>>(200);

        app.MapPost("/accounting/accounts", async (CreateGlAccountRequest request, HttpContext context, GeneralLedger ledger, DatabaseSecurityState securityState, CancellationToken cancellationToken) =>
        {
            if (AccountingEndpoints.Refused(context, securityState, out var tenantId, out var actorId) is { } refused) return refused;
            var (result, id) = await ledger.CreateAccountAsync(tenantId, actorId, request, cancellationToken);
            return result == LedgerResult.Success ? Results.Created($"/accounting/accounts/{id}", new AccountCreatedDto(id)) : ToError(result);
        }).WithName("CreateGlAccount").Describe().Produces<AccountCreatedDto>(201).ProducesProblem(400).ProducesProblem(404).ProducesProblem(409);

        app.MapPut("/accounting/accounts/{accountId:guid}", async (Guid accountId, UpdateGlAccountRequest request, HttpContext context, GeneralLedger ledger, DatabaseSecurityState securityState, CancellationToken cancellationToken) =>
        {
            if (AccountingEndpoints.Refused(context, securityState, out var tenantId, out var actorId) is { } refused) return refused;
            var result = await ledger.UpdateAccountAsync(tenantId, actorId, accountId, request, cancellationToken);
            return result == LedgerResult.Success ? Results.NoContent() : ToError(result);
        }).WithName("UpdateGlAccount").Describe().Produces(204).ProducesProblem(400).ProducesProblem(404).ProducesProblem(409);

        app.MapGet("/accounting/exchange-rates/on", async (DateOnly date, HttpContext context, GeneralLedger ledger, DatabaseSecurityState securityState, CancellationToken cancellationToken) =>
        {
            if (AccountingEndpoints.Refused(context, securityState, out var tenantId, out var actorId) is { } refused) return refused;
            var (result, rate) = await ledger.RateOnAsync(tenantId, actorId, date, cancellationToken);
            return result == LedgerResult.Success ? Results.Ok(new RateOnDayDto(date, rate)) : ToError(result);
        }).WithName("GetExchangeRateOnDay").Describe().Produces<RateOnDayDto>(200).ProducesProblem(400);

        app.MapGet("/accounting/journal-drafts", async (HttpContext context, GeneralLedger ledger, DatabaseSecurityState securityState, CancellationToken cancellationToken) =>
        {
            if (AccountingEndpoints.Refused(context, securityState, out var tenantId, out var actorId) is { } refused) return refused;
            var (result, rows) = await ledger.ListDraftsAsync(tenantId, actorId, cancellationToken);
            return result == LedgerResult.Success ? Results.Ok(rows) : ToError(result);
        }).WithName("ListJournalDrafts").Describe().Produces<List<JournalDraftDto>>(200);

        app.MapPut("/accounting/journal-drafts", async (SaveJournalDraftRequest request, HttpContext context, GeneralLedger ledger, DatabaseSecurityState securityState, CancellationToken cancellationToken) =>
        {
            if (AccountingEndpoints.Refused(context, securityState, out var tenantId, out var actorId) is { } refused) return refused;
            var (result, version) = await ledger.SaveDraftAsync(tenantId, actorId, request, cancellationToken);
            return result == LedgerResult.Success ? Results.Ok(new DraftSavedDto(request.Id, version)) : ToError(result);
        }).WithName("SaveJournalDraft").Describe().Produces<DraftSavedDto>(200).ProducesProblem(400).ProducesProblem(404).ProducesProblem(409);

        app.MapDelete("/accounting/journal-drafts/{draftId:guid}", async (Guid draftId, HttpContext context, GeneralLedger ledger, DatabaseSecurityState securityState, CancellationToken cancellationToken) =>
        {
            if (AccountingEndpoints.Refused(context, securityState, out var tenantId, out var actorId) is { } refused) return refused;
            var result = await ledger.DeleteDraftAsync(tenantId, actorId, draftId, cancellationToken);
            return result == LedgerResult.Success ? Results.NoContent() : ToError(result);
        }).WithName("DeleteJournalDraft").Describe().Produces(204).ProducesProblem(404);

        app.MapPost("/accounting/journal-drafts/{draftId:guid}/post", async (Guid draftId, PostDraftRequest request, HttpContext context, GeneralLedger ledger, DatabaseSecurityState securityState, CancellationToken cancellationToken) =>
        {
            if (AccountingEndpoints.Refused(context, securityState, out var tenantId, out var actorId) is { } refused) return refused;
            var (result, entry) = await ledger.PostDraftAsync(tenantId, actorId, draftId, request.Version, cancellationToken);
            return result == LedgerResult.Success ? Results.Ok(entry) : ToError(result);
        }).WithName("PostJournalDraft").Describe().Produces<PostedJournalDto>(200).ProducesProblem(400).ProducesProblem(404).ProducesProblem(409);

        app.MapGet("/accounting/journals", async (DateOnly? from, DateOnly? to, string? q, long? before, int? limit, HttpContext context, GeneralLedger ledger, DatabaseSecurityState securityState, CancellationToken cancellationToken) =>
        {
            if (AccountingEndpoints.Refused(context, securityState, out var tenantId, out var actorId) is { } refused) return refused;
            var (result, rows) = await ledger.ListEntriesAsync(tenantId, actorId, from, to, q, before, limit, cancellationToken);
            return result == LedgerResult.Success ? Results.Ok(rows) : ToError(result);
        }).WithName("ListJournalEntries").Describe().Produces<List<JournalEntryDto>>(200).ProducesProblem(400);

        app.MapGet("/accounting/journals/{entryId:guid}", async (Guid entryId, HttpContext context, GeneralLedger ledger, DatabaseSecurityState securityState, CancellationToken cancellationToken) =>
        {
            if (AccountingEndpoints.Refused(context, securityState, out var tenantId, out var actorId) is { } refused) return refused;
            var (result, entry) = await ledger.GetEntryAsync(tenantId, actorId, entryId, cancellationToken);
            return result == LedgerResult.Success ? Results.Ok(entry) : ToError(result);
        }).WithName("GetJournalEntry").Describe().Produces<JournalDetailDto>(200).ProducesProblem(404);

        app.MapPost("/accounting/journals/{entryId:guid}/reverse", async (Guid entryId, ReverseJournalRequest request, HttpContext context, GeneralLedger ledger, DatabaseSecurityState securityState, CancellationToken cancellationToken) =>
        {
            if (AccountingEndpoints.Refused(context, securityState, out var tenantId, out var actorId) is { } refused) return refused;
            var (result, entry) = await ledger.ReverseAsync(tenantId, actorId, entryId, request, cancellationToken);
            return result == LedgerResult.Success ? Results.Ok(entry) : ToError(result);
        }).WithName("ReverseJournalEntry").Describe().Produces<PostedJournalDto>(200).ProducesProblem(400).ProducesProblem(404).ProducesProblem(409);
    }

    internal static IResult ToError(LedgerResult result) => result switch
    {
        LedgerResult.InvalidData => ApiErrors.Problem(StatusCodes.Status400BadRequest, ApiErrors.InvalidData),
        LedgerResult.NotFound => ApiErrors.Problem(StatusCodes.Status404NotFound, ApiErrors.NotFound),
        LedgerResult.DuplicateCode => ApiErrors.Problem(StatusCodes.Status409Conflict, ApiErrors.DuplicateCode),
        LedgerResult.VersionConflict => ApiErrors.Problem(StatusCodes.Status409Conflict, ApiErrors.ConcurrencyConflict),
        LedgerResult.NotBalanced => ApiErrors.Problem(StatusCodes.Status409Conflict, ApiErrors.JournalNotBalanced),
        LedgerResult.PeriodNotOpen => ApiErrors.Problem(StatusCodes.Status409Conflict, ApiErrors.PeriodNotOpen),
        LedgerResult.NoExchangeRate => ApiErrors.Problem(StatusCodes.Status409Conflict, ApiErrors.NoExchangeRate),
        LedgerResult.AccountNotAllowed => ApiErrors.Problem(StatusCodes.Status409Conflict, ApiErrors.AccountNotAllowed),
        LedgerResult.WrongState => ApiErrors.Problem(StatusCodes.Status409Conflict, ApiErrors.InvalidState),
        LedgerResult.MoreThanOrdered => ApiErrors.Problem(StatusCodes.Status409Conflict, ApiErrors.MoreThanOrdered),
        LedgerResult.BatchRequired => ApiErrors.Problem(StatusCodes.Status409Conflict, ApiErrors.BatchRequired),
        LedgerResult.ApprovalRequired => ApiErrors.Problem(StatusCodes.Status409Conflict, ApiErrors.ApprovalRequired),
        LedgerResult.StockGone => ApiErrors.Problem(StatusCodes.Status409Conflict, ApiErrors.StockGone),
        LedgerResult.InUse => ApiErrors.Problem(StatusCodes.Status409Conflict, ApiErrors.StillInUse),
        LedgerResult.AlreadyReversed => ApiErrors.Problem(StatusCodes.Status409Conflict, ApiErrors.AlreadyReversed),
        _ => Results.Forbid()
    };
}
