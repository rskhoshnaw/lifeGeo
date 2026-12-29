namespace LifeDrop.Mobile.Auth;

// The server stopped the whole company (plan step 5.121). The app shows one page about it; the screens subscribe here because the answer can come from any call.
public static class CompanyAccess
{
    public const string SuspendedCode = "COMPANY_SUSPENDED";
    public const string LockedCode = "ACCOUNT_LOCKED";   // too many wrong passwords (plan step 5.177)
    public static event Action? Suspended;

    // Remembered until the server lets the company in again, also over a restart of the app: no position is recorded meanwhile (plan step 5.122). The app
    // gives a place on the phone to keep it in; without one (tests) it stays in memory.
    private static Func<bool>? _read;
    private static Action<bool>? _write;
    private static bool _inMemory;

    public static void RememberIn(Func<bool> read, Action<bool> write) => (_read, _write) = (read, write);

    public static bool IsSuspended => _read?.Invoke() ?? _inMemory;

    public static void ReportSuspended()
    {
        Set(true);
        Suspended?.Invoke();
    }

    public static void ReportOpen()
    {
        if (IsSuspended) Set(false);
    }

    private static void Set(bool value)
    {
        _inMemory = value;
        _write?.Invoke(value);
    }
}
