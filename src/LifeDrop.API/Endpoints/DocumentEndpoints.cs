using LifeDrop.Application.Documents;
using static LifeDrop.API.Endpoints.TreasuryEndpoints;

namespace LifeDrop.API.Endpoints;

// How papers look, their QR codes and sending them (step 5.171).
public static class DocumentEndpoints
{
    public static void MapDocumentEndpoints(this WebApplication app)
    {
        app.MapGet("/documents/templates", (HttpContext context, DocumentPapers papers, DatabaseSecurityState securityState, CancellationToken cancellationToken) =>
            ValueAsync(context, securityState, (tenant, actor) => papers.TemplatesAsync(tenant, actor, cancellationToken))).WithName("GetDocumentTemplates").Describe().WithTags("Documents").Produces<DocumentTemplatesDto>(200);
        app.MapPut("/documents/templates/{kind}", (string kind, DocumentTemplateDto request, HttpContext context, DocumentPapers papers, DatabaseSecurityState securityState, CancellationToken cancellationToken) =>
            DoneAsync(context, securityState, (tenant, actor) => papers.SetTemplateAsync(tenant, actor, kind, request, cancellationToken))).WithName("SetDocumentTemplate").Describe().WithTags("Documents").Produces(204).ProducesProblem(400);
        app.MapPost("/documents/checks", (DocumentCheckRequest request, HttpContext context, DocumentPapers papers, DatabaseSecurityState securityState, CancellationToken cancellationToken) =>
            ValueAsync(context, securityState, (tenant, actor) => papers.ChecksAsync(tenant, actor, request, cancellationToken))).WithName("GetDocumentCheckLinks").Describe().WithTags("Documents").Produces<List<DocumentCheckLinkDto>>(200).ProducesProblem(400);
        app.MapGet("/documents/shares", (Guid? recordId, long? before, int? limit, HttpContext context, DocumentPapers papers, DatabaseSecurityState securityState, CancellationToken cancellationToken) =>
            ValueAsync(context, securityState, (tenant, actor) => papers.SharesAsync(tenant, actor, recordId, before, limit, cancellationToken))).WithName("ListDocumentShares").Describe().WithTags("Documents").Produces<List<DocumentShareDto>>(200).ProducesProblem(400);
        app.MapPost("/documents/shares", (ShareDocumentRequest request, HttpContext context, DocumentPapers papers, DatabaseSecurityState securityState, CancellationToken cancellationToken) =>
            ValueAsync(context, securityState, (tenant, actor) => papers.ShareAsync(tenant, actor, request, cancellationToken))).RequireRateLimiting("upload")
            .WithName("ShareDocument").Describe().WithTags("Documents").Produces<SharedDocumentDto>(200).ProducesProblem(400).ProducesProblem(404).ProducesProblem(409);
        app.MapPost("/documents/shares/{shareId:guid}/close", (Guid shareId, HttpContext context, DocumentPapers papers, DatabaseSecurityState securityState, CancellationToken cancellationToken) =>
            DoneAsync(context, securityState, (tenant, actor) => papers.RevokeAsync(tenant, actor, shareId, cancellationToken))).WithName("CloseDocumentShare").Describe().WithTags("Documents").Produces(204).ProducesProblem(404);

        // Public (reviewed): whoever holds the paper or the link has the secret in it (128 random bits). The first tells number, day, amount and state only; the second shows the one paper that was sent, until it expires or is closed.
        // The token travels in the body, so it stands in no log of addresses.
        app.MapPost("/public/document-check", (PublicTokenRequest request, HttpContext context, DocumentPapers papers, DatabaseSecurityState securityState, CancellationToken cancellationToken) =>
            PublicAsync(context, securityState, () => papers.CheckAsync(request.Token ?? "", cancellationToken))).AllowAnonymous().RequireRateLimiting("login")
            .WithName("CheckDocument").WithTags("Documents").Produces<DocumentFactsDto>(200).ProducesProblem(404).ProducesProblem(429).ProducesProblem(503);
        app.MapPost("/public/shared-paper", (PublicTokenRequest request, HttpContext context, DocumentPapers papers, DatabaseSecurityState securityState, CancellationToken cancellationToken) =>
            PublicAsync(context, securityState, () => papers.OpenAsync(request.Token ?? "", cancellationToken))).AllowAnonymous().RequireRateLimiting("login")
            .WithName("OpenSharedPaper").WithTags("Documents").Produces<OpenedPaperDto>(200).ProducesProblem(404).ProducesProblem(429).ProducesProblem(503);
    }

    public sealed record PublicTokenRequest(string? Token);

    private static async Task<IResult> PublicAsync<T>(HttpContext context, DatabaseSecurityState securityState, Func<Task<T?>> read) where T : class
    {
        if (securityState.IsInsecureDbRole) return ApiErrors.Problem(StatusCodes.Status503ServiceUnavailable, ApiErrors.ServiceUnavailable);
        context.Response.Headers.CacheControl = "no-store";
        return await read() is { } value ? Results.Ok(value) : ApiErrors.Problem(StatusCodes.Status404NotFound, ApiErrors.NotFound);
    }
}
