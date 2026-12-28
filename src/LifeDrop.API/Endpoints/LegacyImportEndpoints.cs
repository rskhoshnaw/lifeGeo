using System.IdentityModel.Tokens.Jwt;
using System.Text;
using LifeDrop.Application.Accounting;
using LifeDrop.Domain.Common;

namespace LifeDrop.API.Endpoints;

// Plan step 5.138: POST the file of step 5.137 as text/csv; ?dryRun=true only checks and counts.
public static class LegacyImportEndpoints
{
    public static void MapLegacyImportEndpoints(this WebApplication app)
    {
        // Plan step 5.139: compares the ledger with the balances of the old program (text/csv, read only).
        app.MapPost("/admin/legacy-import/reconcile", async (HttpContext context, LegacyReconcile service, DatabaseSecurityState securityState, CancellationToken cancellationToken) =>
        {
            if (securityState.IsInsecureDbRole) return ApiErrors.Problem(StatusCodes.Status503ServiceUnavailable, ApiErrors.ServiceUnavailable);
            var subject = context.User.FindFirst(JwtRegisteredClaimNames.Sub)?.Value;
            var tenant = context.User.FindFirst("tenant_id")?.Value;
            if (!Guid.TryParse(subject, out var actor) || actor == Guid.Empty || !Guid.TryParse(tenant, out var tenantGuid) || tenantGuid == Guid.Empty) return Results.Forbid();
            if (context.Request.ContentLength > LegacyLedgerImport.MaxChars) return ApiErrors.Problem(StatusCodes.Status400BadRequest, ApiErrors.InvalidData);
            using var reader = new StreamReader(context.Request.Body, Encoding.UTF8, detectEncodingFromByteOrderMarks: true);
            var csv = await reader.ReadToEndAsync(cancellationToken);
            var (outcome, result) = await service.ReconcileAsync(new TenantId(tenantGuid), new UserId(actor), csv, cancellationToken);
            return outcome switch
            {
                LegacyImportOutcome.Success => Results.Ok(result),
                LegacyImportOutcome.InvalidData => ApiErrors.Problem(StatusCodes.Status400BadRequest, ApiErrors.InvalidData),
                _ => Results.Forbid()
            };
        }).RequireAuthorization()
            .WithName("ReconcileLegacyLedger").WithTags("Accounting").Produces<LegacyReconcileResult>(200)
            .ProducesProblem(400).ProducesProblem(401).ProducesProblem(403).ProducesProblem(429).ProducesProblem(503);

        app.MapPost("/admin/legacy-import/ledger", async (bool? dryRun, HttpContext context, LegacyLedgerImport service, DatabaseSecurityState securityState, CancellationToken cancellationToken) =>
        {
            if (securityState.IsInsecureDbRole) return ApiErrors.Problem(StatusCodes.Status503ServiceUnavailable, ApiErrors.ServiceUnavailable);
            var subject = context.User.FindFirst(JwtRegisteredClaimNames.Sub)?.Value;
            var tenant = context.User.FindFirst("tenant_id")?.Value;
            if (!Guid.TryParse(subject, out var actor) || actor == Guid.Empty || !Guid.TryParse(tenant, out var tenantGuid) || tenantGuid == Guid.Empty) return Results.Forbid();
            if (context.Request.ContentLength > LegacyLedgerImport.MaxChars) return ApiErrors.Problem(StatusCodes.Status400BadRequest, ApiErrors.InvalidData);
            using var reader = new StreamReader(context.Request.Body, Encoding.UTF8, detectEncodingFromByteOrderMarks: true);
            var csv = await reader.ReadToEndAsync(cancellationToken);
            var (outcome, result) = await service.ImportAsync(new TenantId(tenantGuid), new UserId(actor), csv, dryRun == true, cancellationToken);
            return outcome switch
            {
                LegacyImportOutcome.Success => Results.Ok(result),
                LegacyImportOutcome.InvalidData => ApiErrors.Problem(StatusCodes.Status400BadRequest, ApiErrors.InvalidData),
                _ => Results.Forbid()
            };
        }).RequireAuthorization()
            .WithName("ImportLegacyLedger").WithTags("Accounting").Produces<LegacyLedgerImportResult>(200)
            .ProducesProblem(400).ProducesProblem(401).ProducesProblem(403).ProducesProblem(429).ProducesProblem(503);
    }
}
