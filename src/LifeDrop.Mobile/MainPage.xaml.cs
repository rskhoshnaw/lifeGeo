using LifeDrop.Mobile.Localization;
using LifeDrop.Mobile.Auth;
using LifeDrop.Mobile.Auth.Models;
using System.Net.Http;
using System.Threading;
using System.Threading.Tasks;
using System;

#if ANDROID
using LifeDrop.Mobile.Auth.Android;
#endif

namespace LifeDrop.Mobile;

public partial class MainPage : ContentPage
{
    public MainPage()
    {
        InitializeComponent();
        FlowDirection = AppLanguage.Direction;
        LanguageItem.Text = AppLanguage.CurrentName;
        // On a small phone the message and the button under the fields must not stay below the edge.
        StatusLabel.PropertyChanged += (_, e) =>
        {
            if (e.PropertyName == nameof(Label.Text) && !string.IsNullOrEmpty(StatusLabel.Text)) Dispatcher.Dispatch(async () => await Scroller.ScrollToAsync(LoginBtn, ScrollToPosition.End, true));
        };
        // A pasted link or deep-link into the company field is replaced by its code (plan step 4.7).
        TenantEntry.TextChanged += (_, e) =>
        {
            if (CompanyJoinLink.LooksLikeLink(e.NewTextValue) && CompanyJoinLink.TryGetCode(e.NewTextValue) is { } code) TenantEntry.Text = code;
        };
        // Remembered after a sign-out (plan steps 4.47 and 5.2b): the company code, the e-mail and, when the box is ticked, the password (in the phone's secure storage).
        RememberLabel.Text = Texts.Get("app.login.remember");
        RememberCheck.IsChecked = RememberedLogin.Enabled;
        RememberCheck.CheckedChanged += async (_, e) =>
        {
            if (!e.Value) await RememberedLogin.SaveAsync(false, null);   // unticked: the stored password goes at once
        };
        TenantEntry.Text = Preferences.Get("CompanyCode", "");
        EmailEntry.Text = Preferences.Get("LastEmail", "");
        QrScanBtn.Text = Icons.QrCodeScanner;
        QrScanBtn.Named(Texts.Get("app.login.scanQr"));
        RegisterBtn.Text = Texts.Get("app.login.register");
        LoginBtn.Text = Texts.Get("app.login.submit");
        StatusLabel.Text = Texts.Get("app.login.checking");
        SupportLabel.Text = Texts.Get("app.support", ("phone", AppConfig.SupportPhone));
        WhatsAppUi.MakeLink(SupportLabel, AppConfig.SupportPhone);

#if !DEBUG
        // Completely hide the URL field in Release
        ApiUrlEntry.IsVisible = false;
        ApiUrlEntry.Text = ""; 
#else
        ApiUrlEntry.Text = Preferences.Get("ApiUrl", "http://127.0.0.1:5256");
#endif
        FieldFrame.Wrap(ApiUrlEntry, Texts.Get("app.login.apiUrl"));
        FieldFrame.Wrap(TenantEntry, Texts.Get("app.login.tenant"));
        FieldFrame.Wrap(EmailEntry, Texts.Get("app.login.email"));
        FieldFrame.Wrap(PasswordEntry, Texts.Get("app.login.password"));
        FieldFrame.Wrap(DeviceLabelEntry, Texts.Get("app.login.deviceLabel"));
    }

    private async void OnLanguageClicked(object? sender, EventArgs e) => await AppLanguage.ChooseAsync(this, () => new MainPage(), fromHeader: true);

    // Login and registration results in the user's language.
    // For the local-state error a short reason code (no personal data) is added so a failure can be told apart without a debugger.
    private static string Describe(AuthStatus status, string? errorCode = null) =>
        status == AuthStatus.Success ? "" :
        errorCode == CompanyAccess.SuspendedCode ? Texts.Get("app.auth.COMPANY_SUSPENDED") :
        errorCode == CompanyAccess.LockedCode ? Texts.Get("app.auth.ACCOUNT_LOCKED") :
        (status == AuthStatus.DeviceNotApproved && errorCode == "DEVICE_UNKNOWN" ? Texts.Get("app.auth.DeviceUnknown")
         : status == AuthStatus.Conflict && errorCode is "DEVICE_PENDING" or "DEVICE_ALREADY_APPROVED" or "DEVICE_BLOCKED" or "ACCOUNT_INACTIVE" ? Texts.Get("app.auth." + errorCode)
         : Texts.Get("app.auth." + status)) + (status == AuthStatus.LocalStateError && !string.IsNullOrEmpty(errorCode) ? "\n[" + errorCode + "]" : "");

    // Technical reason (exception type/message) is shown in debug builds only; release users get the plain message.
    private static string TechnicalDetail(string? detail) =>
#if DEBUG
        string.IsNullOrEmpty(detail) ? "" : "\n(" + detail + ")";
#else
        "";
#endif

    // Called by MainActivity when the app is opened via a lifedrop:// deep link (plan step 4.7).
    public void ApplyJoinCode(string code) => TenantEntry.Text = code;

    protected override async void OnAppearing()
    {
        base.OnAppearing();
        var pending = AppConfig.ConsumePendingJoinCode();
        if (pending is not null) TenantEntry.Text = pending;
        if (string.IsNullOrEmpty(PasswordEntry.Text) && await RememberedLogin.LoadPasswordAsync() is { } saved) PasswordEntry.Text = saved;
        await CheckStatusAsync();
    }

    private string GetInstallId()
    {
        var id = Preferences.Get("AppInstallId", (string?)null);
        if (string.IsNullOrEmpty(id))
        {
            id = Guid.NewGuid().ToString();
            Preferences.Set("AppInstallId", id);
        }
        return id!;
    }

    private async Task CheckStatusAsync()
    {
        try
        {
#if ANDROID
            var store = new AndroidSecureCredentialStore(Android.App.Application.Context);
#elif IOS
            ISecureCredentialStore store = new IosSecureCredentialStore();
#else
            ISecureCredentialStore store = null!;
#endif

            if (store == null)
            {
                StatusLabel.Text = Texts.Get("app.login.storageMissing");
                return;
            }

            var device = await store.LoadDeviceAsync();
            var session = await store.LoadSessionAsync();

            StatusLabel.Text = (device != null ? Texts.Get("app.login.registered", ("id", device.DeviceId)) : Texts.Get("app.login.notRegistered"))
                + "\n" + Texts.Get(session != null ? "app.login.signedIn" : "app.login.notSignedIn");
        }
        catch
        {
            StatusLabel.Text = Texts.Get("app.login.storageError");
        }
    }

    private void SetBusy(bool isBusy)
    {
        RegisterBtn.IsEnabled = !isBusy;
        LoginBtn.IsEnabled = !isBusy;
    }

    // Connection errors (plan step 5.10): DNS, timeout and similar failures never reach the server, so they are kept on the phone and sent to the company's server when a later lookup works.
    // The report holds the typed company code and e-mail, the device and app version; never the password.
    private static ClientErrorOutbox ErrorOutbox => CrashGuard.Outbox;   // shared with the crash reports (step 5.12)

    private void RecordError(string stage, NetworkFailure failure)
    {
        try
        {
            ErrorOutbox.Add(new PendingClientError(DateTimeOffset.UtcNow, stage, failure.Kind, failure.Type, failure.Message,
                (TenantEntry.Text ?? "").Trim(), (EmailEntry.Text ?? "").Trim(), GetInstallId(), AppInfo.VersionString,
                DeviceInfo.Platform == DevicePlatform.iOS ? "ios" : "android"));
        }
        catch (Exception)
        {
            // Reporting must never break sign-in.
        }
    }

    private static async Task FlushErrorsAsync(string apiBaseUrl, string companyCode)
    {
        try
        {
            if (ErrorOutbox.Pending().Count == 0) return;
            using var http = new HttpClient { BaseAddress = new Uri(apiBaseUrl), Timeout = TimeSpan.FromSeconds(8) };
            using var cts = new CancellationTokenSource(TimeSpan.FromSeconds(8));
            await ClientErrorSender.FlushAsync(http, ErrorOutbox, companyCode, cts.Token);
        }
        catch (Exception)
        {
            // Try again at the next sign-in.
        }
    }

    // Company code -> the company's own API address (plan step 4.2). Nothing about a company is built into the app: the bootstrap server
    // answers for the code, and the answer is kept on the phone. Changing to another company wipes the old company's session and offline data first.
    private async Task<(AuthApiClient? Client, ISecureCredentialStore? Store)> SetupServicesAsync(CancellationToken cancellationToken)
    {
#if ANDROID
        var store = new AndroidSecureCredentialStore(Android.App.Application.Context);
#elif IOS
        ISecureCredentialStore store = new IosSecureCredentialStore();
#else
        ISecureCredentialStore store = null!;
#endif
        var fallback = ApiUrlEntry.IsVisible && !string.IsNullOrWhiteSpace(ApiUrlEntry.Text) ? ApiUrlEntry.Text.Trim() : AppConfig.BootstrapUrl;
        // A development address typed into the debug field wins; otherwise the company code names the company's own server.
        var bootstrap = ApiUrlEntry.IsVisible && !string.IsNullOrWhiteSpace(ApiUrlEntry.Text) ? fallback : CompanyDirectory.ServerFor(TenantEntry.Text, AppConfig.BaseDomain, fallback);
#if DEBUG
        const bool allowInsecure = true;
#else
        const bool allowInsecure = false;
#endif
        using var lookupHttp = new HttpClient { Timeout = TimeSpan.FromSeconds(15) };
        var lookup = await CompanyDirectory.ResolveAsync(lookupHttp, bootstrap, TenantEntry.Text, allowInsecure, cancellationToken);
        if (lookup.Status != CompanyLookupStatus.Found || lookup.Config is null)
        {
            if (lookup.Status == CompanyLookupStatus.Unavailable && lookup.Failure is { } lookupFailure) RecordError("company_lookup", lookupFailure);
            StatusLabel.Text = lookup.Status switch
            {
                CompanyLookupStatus.InvalidCode => Texts.Get("app.login.companyInvalid"),
                CompanyLookupStatus.NotFound => Texts.Get("app.login.companyNotFound"),
                CompanyLookupStatus.NotConfigured => Texts.Get("app.login.notConfigured"),
                CompanyLookupStatus.InsecureAddress => Texts.Get("app.login.httpNotAllowed"),
                _ => Texts.Get(lookup.Failure?.Kind switch
                {
                    "dns" => "app.login.companyDns",
                    "timeout" => "app.login.companyTimeout",
                    _ => "app.login.companyUnavailable",
                }) + TechnicalDetail(lookup.Detail),
            };
            return (null, null);
        }

        var config = lookup.Config;
        await FlushErrorsAsync(config.ApiBaseUrl, config.TenantCode);
        if (CompanyDirectory.IsCompanyChange(Preferences.Get("CompanyCode", (string?)null), config.TenantCode))
        {
            await store.ClearAllAsync(cancellationToken);
            TrackingHost.Reset();
            Preferences.Remove("LastEmail");   // another company: the old e-mail and password are not offered
            RememberedLogin.Forget();
        }
        Preferences.Set("CompanyCode", config.TenantCode);
        Preferences.Set("CompanyName", config.Name);
        Preferences.Set("ApiUrl", config.ApiBaseUrl);
        if (config.SupportPhone is { } phone) Preferences.Set("SupportPhone", phone);
        Preferences.Set("Industry", config.Industry);
        Preferences.Set("PanelUrl", config.PanelUrl ?? "");   // for the QR code of a document (empty: no button)
        Texts.Profile = config.Industry == "food" ? "food" : "";
        // What the company switched off and its own wording (plan step 4.48); kept for the next run.
        Preferences.Set("HiddenModules", CompanyModules.Serialize(config.HiddenModules));
        Preferences.Set("TextOverrides", Texts.OverridesJson(config.Texts));
        Texts.SetOverrides(config.Texts);

        return (new AuthApiClient(new HttpClient { BaseAddress = new Uri(config.ApiBaseUrl) }), store);
    }

    private async void OnQrScanClicked(object sender, EventArgs e)
    {
        var status = await Permissions.CheckStatusAsync<Permissions.Camera>();
        if (status != PermissionStatus.Granted)
            status = await Permissions.RequestAsync<Permissions.Camera>();
        if (status != PermissionStatus.Granted) return;
        await Navigation.PushAsync(new QrScanPage(code => TenantEntry.Text = code));
    }

    private async void OnRegisterClicked(object sender, EventArgs e)
    {
        SetBusy(true);
        StatusLabel.Text = Texts.Get("app.login.registering");

        try
        {
            using var lookupCts = new CancellationTokenSource(TimeSpan.FromSeconds(20));
            var (apiClient, store) = await SetupServicesAsync(lookupCts.Token);
            if (apiClient == null || store == null) return;

            var installId = GetInstallId();
            var req = new RegisterDeviceRequest(
                CompanyDirectory.Normalize(TenantEntry.Text),
                (EmailEntry.Text ?? "").Trim(),
                PasswordEntry.Text ?? "",
                DeviceLabelEntry.Text ?? "",
                DeviceInfo.Platform == DevicePlatform.iOS ? "ios" : "android",
                installId,
                $"{AppInfo.VersionString} ({AppInfo.BuildString})",   // the panel shows it per phone: which build a user really runs (step 5.64)
                DeviceInfo.Model,
                DeviceInfo.Platform + " " + DeviceInfo.VersionString);

            var coord = new DeviceRegistrationCoordinator(apiClient, store);
            using var cts = new CancellationTokenSource(TimeSpan.FromSeconds(15));

            var result = await coord.RegisterDeviceAsync(req, cts.Token);
            if (result.Status == AuthStatus.Success)
            {
                StatusLabel.Text = Texts.Get("app.login.registerDone");
            }
            else
            {
                if (result.Failure is { } failure) RecordError("device_register", failure);
                StatusLabel.Text = Describe(result.Status, result.ErrorCode);
            }
        }
        catch (OperationCanceledException timeout)
        {
            RecordError("device_register", NetworkFailure.Timeout(timeout));
            StatusLabel.Text = Texts.Get("app.timeout");
        }
        catch (Exception ex)
        {
            RecordError("device_register", NetworkFailure.From(ex));
            StatusLabel.Text = Texts.Get("app.unexpected");
        }
        finally
        {
            PasswordEntry.Text = string.Empty;
            SetBusy(false);
        }
    }

    private async void OnLoginClicked(object sender, EventArgs e)
    {
        SetBusy(true);
        StatusLabel.Text = Texts.Get("app.login.loggingIn");

        try
        {
            using var lookupCts = new CancellationTokenSource(TimeSpan.FromSeconds(20));
            var (apiClient, store) = await SetupServicesAsync(lookupCts.Token);
            if (apiClient == null || store == null) return;

            var coord = new LoginCoordinator(apiClient, store);
            using var cts = new CancellationTokenSource(TimeSpan.FromSeconds(15));

            var result = await coord.LoginAsync(
                CompanyDirectory.Normalize(TenantEntry.Text),
                (EmailEntry.Text ?? "").Trim(),
                PasswordEntry.Text ?? "",
                cts.Token);

            if (result.Status == AuthStatus.Success)
            {
                Preferences.Set("LastEmail", (EmailEntry.Text ?? "").Trim());
                await RememberedLogin.SaveAsync(RememberCheck.IsChecked, PasswordEntry.Text);
                MyPermissions.Forget();   // the next home page fetches this user's permissions
                // Navigate to HomePage
                AppLanguage.ShowRoot(new HomePage());
            }
            else
            {
                if (result.Failure is { } failure) RecordError("login", failure);
                StatusLabel.Text = Describe(result.Status, result.ErrorCode);
            }
        }
        catch (OperationCanceledException timeout)
        {
            RecordError("login", NetworkFailure.Timeout(timeout));
            StatusLabel.Text = Texts.Get("app.timeout");
        }
        catch (Exception ex)
        {
            RecordError("login", NetworkFailure.From(ex));
            StatusLabel.Text = Texts.Get("app.unexpected");
        }
        finally
        {
            if (!RememberCheck.IsChecked) PasswordEntry.Text = string.Empty;
            SetBusy(false);
        }
    }
}
