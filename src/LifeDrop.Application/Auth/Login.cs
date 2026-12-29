using LifeDrop.Domain.Common;

namespace LifeDrop.Application.Auth;

public sealed record LoginRequest(string TenantCode, string Email, string Password,
    Guid? DeviceId = null, string? DeviceSecret = null);
public sealed record LoginIdentity(TenantId TenantId, UserId UserId, bool RequiresDeviceBinding);

// Access of the whole company is stopped (plan step 5.121): the platform switched the company off. Thrown only after the caller proved who they are (right
// password, or a good refresh token), so a stranger learns nothing; nothing is revoked, so turning the company on again lets everybody continue.
public sealed class CompanySuspendedException : Exception;

// Plan step 5.177: after MaxFailures wrong passwords within Minutes the address is refused, whatever password comes, until the oldest of them is that old.
// The same for an address that has no account, so a stranger learns nothing about who exists.
public static class LoginLock
{
    public const int MaxFailures = 5;
    public const int Minutes = 15;
}

public sealed class AccountLockedException : Exception;

public interface ILoginStore
{
    Task<LoginIdentity?> AuthenticateAsync(LoginRequest request, CancellationToken cancellationToken);
}

public sealed class Login(ILoginStore store)
{
    public Task<LoginIdentity?> ExecuteAsync(LoginRequest request, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(request);
        if (string.IsNullOrWhiteSpace(request.TenantCode) ||
            string.IsNullOrWhiteSpace(request.Email) ||
            string.IsNullOrEmpty(request.Password) ||
            request.TenantCode.Length > 100 || request.Email.Length > 320 || request.Password.Length > 1024)
            throw new ArgumentException("Tenant code, email, and password are required within supported lengths.");
        return store.AuthenticateAsync(request with
        {
            TenantCode = request.TenantCode.Trim(),
            Email = request.Email.Trim().ToLowerInvariant()
        }, cancellationToken);
    }
}
