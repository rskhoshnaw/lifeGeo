using System.Text.RegularExpressions;
using Npgsql;

namespace LifeDrop.API;

// Company directory for the mobile app (plan step 4.2). The app asks "which server belongs to company code X?" before sign-in, so the
// server address is never built into the app and a company can move servers without a new app version. The answer holds only public
// facts: the company name, the API address (CompanyDirectory:<code>:ApiBaseUrl, default = this server) and the support phone.
// Nothing here is a secret and the token still decides every later request; an unknown code is a plain 404. A suspended company is answered too
// (plan step 5.121): the app can then sign in far enough to be told that access is stopped.
public static partial class CompanyConfigEndpoints
{
    [GeneratedRegex("^[a-z0-9][a-z0-9_-]{1,39}$")]
    private static partial Regex CodePattern();

    public static void MapCompanyConfigEndpoints(this WebApplication app)
    {
        app.MapGet("/company-config/{code}", async (string code, NpgsqlDataSource dataSource, IConfiguration configuration, CancellationToken cancellationToken) =>
        {
            var normalized = (code ?? "").Trim().ToLowerInvariant();
            if (!CodePattern().IsMatch(normalized)) return Results.NotFound();

            await using var command = dataSource.CreateCommand("SELECT code, name, industry, hidden_modules, text_overrides::text FROM tenants WHERE lower(code)=@code");
            command.Parameters.AddWithValue("code", normalized);
            await using var reader = await command.ExecuteReaderAsync(cancellationToken);
            if (!await reader.ReadAsync(cancellationToken)) return Results.NotFound();
            var tenantCode = reader.GetString(0);
            var name = reader.GetString(1);
            var tenantIndustry = reader.IsDBNull(2) ? null : reader.GetString(2);
            var hiddenModules = reader.GetFieldValue<string[]>(3);
            var texts = System.Text.Json.JsonSerializer.Deserialize<Dictionary<string, Dictionary<string, string>>>(reader.GetString(4), new System.Text.Json.JsonSerializerOptions(System.Text.Json.JsonSerializerDefaults.Web)) ?? [];

            var apiBaseUrl = configuration[$"CompanyDirectory:{tenantCode}:ApiBaseUrl"];
            if (!string.IsNullOrWhiteSpace(apiBaseUrl) &&
                !(Uri.TryCreate(apiBaseUrl, UriKind.Absolute, out var uri) && uri.Scheme == Uri.UriSchemeHttps))
                apiBaseUrl = null; // a bad entry must not point the app at an insecure address
            var supportPhone = configuration["Branding:SupportPhone"];
            // Wording profile of the business: "pharma" (default) or "food" (shops and restaurants instead of pharmacies and doctors).
            // The company's own setting wins; without one the server's default (Company:Industry) is used.
            var industry = (tenantIndustry ?? configuration["Company:Industry"])?.ToLowerInvariant() == "food" ? "food" : "pharma";
            // The address of the web panel (the origin the server already lets call it, PANEL_ORIGIN): the app builds the check link of a document from it (plan step 5.144-14).
            var panel = configuration["Cors:AllowedOrigins:0"];
            var panelUrl = Uri.TryCreate(panel, UriKind.Absolute, out var panelUri) && panelUri.Scheme == Uri.UriSchemeHttps ? panelUri.GetLeftPart(UriPartial.Authority) : null;
            return Results.Ok(new CompanyConfigResponse(tenantCode, name, string.IsNullOrWhiteSpace(apiBaseUrl) ? null : apiBaseUrl.TrimEnd('/'),
                string.IsNullOrWhiteSpace(supportPhone) ? null : supportPhone, industry, hiddenModules, texts, panelUrl));
        }).ExcludeFromDescription();
    }

    // HiddenModules and Texts (plan step 4.48): what the company switched off and its own wording (text key -> language -> text).
    public sealed record CompanyConfigResponse(string TenantCode, string Name, string? ApiBaseUrl, string? SupportPhone, string Industry, string[] HiddenModules, Dictionary<string, Dictionary<string, string>> Texts, string? PanelUrl = null);
}
