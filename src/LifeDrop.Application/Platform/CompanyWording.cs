using LifeDrop.Application.Roles;
using LifeDrop.Domain.Common;

namespace LifeDrop.Application.Platform;

// A company's own words (plan step 5.123, "terminology management"): its administrator changes any built-in text, per language, for their own company only.
// The same stored wording the platform can edit (plan step 4.48). The administrator is whoever may manage roles.
public sealed record CompanyWordingDto(IReadOnlyDictionary<string, IReadOnlyDictionary<string, string>> Texts);

// Every language of one text at once; a language that is left out or empty goes back to the built-in text.
public sealed record SetWordingRequest(IReadOnlyDictionary<string, string>? Texts);

public enum WordingResult { Success, Forbidden, InvalidData }

public interface IWordingStore
{
    Task<IReadOnlyDictionary<string, IReadOnlyDictionary<string, string>>> ReadAsync(TenantId tenantId, CancellationToken cancellationToken);
    // False when the company would then hold more texts than allowed. Writes the company's audit row in the same transaction.
    Task<bool> SetAsync(TenantId tenantId, UserId actorId, string key, IReadOnlyDictionary<string, string> byLanguage, CancellationToken cancellationToken);
}

public sealed class CompanyWording(IWordingStore store, IPermissionStore permissions)
{
    public async Task<(WordingResult Result, CompanyWordingDto? Wording)> ReadAsync(TenantId tenantId, UserId actorId, CancellationToken cancellationToken)
    {
        if (!await AllowedAsync(tenantId, actorId, cancellationToken)) return (WordingResult.Forbidden, null);
        return (WordingResult.Success, new CompanyWordingDto(await store.ReadAsync(tenantId, cancellationToken)));
    }

    public async Task<WordingResult> SetAsync(TenantId tenantId, UserId actorId, string key, SetWordingRequest request, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(request);
        if (!await AllowedAsync(tenantId, actorId, cancellationToken)) return WordingResult.Forbidden;
        if (!CompanyModules.IsTextKey(key) || request.Texts is null) return WordingResult.InvalidData;
        var clean = new Dictionary<string, string>(StringComparer.Ordinal);
        foreach (var (language, text) in request.Texts)
        {
            var value = text?.Trim() ?? "";
            if (!CompanyModules.Languages.Contains(language) || value.Length > CompanyModules.MaxTextLength) return WordingResult.InvalidData;
            if (value.Length > 0) clean[language] = value;
        }
        return await store.SetAsync(tenantId, actorId, key, clean, cancellationToken) ? WordingResult.Success : WordingResult.InvalidData;
    }

    private async Task<bool> AllowedAsync(TenantId tenantId, UserId actorId, CancellationToken cancellationToken) =>
        !tenantId.IsEmpty && !actorId.IsEmpty &&
        (await permissions.HasPermissionAsync(tenantId, actorId, PermissionKeys.UserManageRoles, cancellationToken) ||
         await permissions.HasPermissionAsync(tenantId, actorId, PermissionKeys.SystemAdmin, cancellationToken));
}
