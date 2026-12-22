namespace LifeDrop.Mobile.Auth;

// The server stopped the whole company (plan step 5.121). The app shows one page about it; the screens subscribe here because the answer can come from any call.
public static class CompanyAccess
{
    public const string SuspendedCode = "COMPANY_SUSPENDED";
    public static event Action? Suspended;
    public static void ReportSuspended() => Suspended?.Invoke();
}
