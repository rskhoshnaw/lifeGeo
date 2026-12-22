using System.IdentityModel.Tokens.Jwt;
using LifeDrop.Application.Platform;
using LifeDrop.Domain.Common;

namespace LifeDrop.API.Endpoints;

// The company's own words (plan step 5.123). The company is always the caller's own, taken from the token.
public static class WordingEndpoints
{
    public static void MapWordingEndpoints(this WebApplication app)
    {
        app.MapGet("/company/wording", async (HttpContext context, CompanyWording wording, DatabaseSecurityState securityState, CancellationToken cancellationToken) =>
        {
            if (securityState.IsInsecureDbRole) return Unavailable();
            if (!TryReadActor(context, out var tenantId, out var actorId)) return Results.Forbid();
            var (result, value) = await wording.ReadAsync(tenantId, actorId, cancellationToken);
            return result == WordingResult.Success ? Results.Ok(value) : Results.Forbid();
        }).RequireAuthorization()
            .WithName("GetCompanyWording").WithTags("Company").Produces<CompanyWordingDto>(200)
            .ProducesProblem(401).ProducesProblem(403).ProducesProblem(429).ProducesProblem(503);

        app.MapPut("/company/wording/{key}", async (string key, SetWordingRequest request, HttpContext context, CompanyWording wording, DatabaseSecurityState securityState,
            CancellationToken cancellationToken) =>
        {
            if (securityState.IsInsecureDbRole) return Unavailable();
            if (!TryReadActor(context, out var tenantId, out var actorId)) return Results.Forbid();
            return await wording.SetAsync(tenantId, actorId, key, request, cancellationToken) switch
            {
                WordingResult.Success => Results.NoContent(),
                WordingResult.InvalidData => ApiErrors.Problem(StatusCodes.Status400BadRequest, ApiErrors.InvalidData),
                _ => Results.Forbid()
            };
        }).RequireAuthorization()
            .WithName("SetCompanyWording").WithTags("Company").Produces(204)
            .ProducesProblem(400).ProducesProblem(401).ProducesProblem(403).ProducesProblem(429).ProducesProblem(503);
    }

    private static IResult Unavailable() => ApiErrors.Problem(StatusCodes.Status503ServiceUnavailable, ApiErrors.ServiceUnavailable);

    private static bool TryReadActor(HttpContext context, out TenantId tenantId, out UserId actorId)
    {
        var subject = context.User.FindFirst(JwtRegisteredClaimNames.Sub)?.Value;
        var tenant = context.User.FindFirst("tenant_id")?.Value;
        var ok = Guid.TryParse(subject, out var actor) && actor != Guid.Empty && Guid.TryParse(tenant, out var t) && t != Guid.Empty;
        tenantId = ok ? new TenantId(Guid.Parse(tenant!)) : default;
        actorId = ok ? new UserId(actor) : default;
        return ok;
    }
}
