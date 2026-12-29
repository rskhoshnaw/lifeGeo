using LifeDrop.Mobile.Appearance;
using LifeDrop.Mobile.Auth;
using LifeDrop.Mobile.Auth.Models;
using LifeDrop.Mobile.Localization;
using LifeDrop.Mobile.Tracking;

#if ANDROID
using LifeDrop.Mobile.Auth.Android;
#endif

namespace LifeDrop.Mobile;

// The way out and the rows that belong to it: at the end of "More", and of "My account" for the roles whose bar has no "More" (AppMenu).
public sealed class SignOut : VerticalStackLayout
{
    private readonly Button _logout = Ui.Danger(Texts.Get("app.home.logout"));
    private readonly MessageBar _message = new();
    private readonly Page _page;
    private readonly VisualElement _others;

    // "others" cannot be pressed while the user is signed out.
    public SignOut(Page page, VisualElement others)
    {
        _page = page;
        _others = others;
        Spacing = 20;
        _logout.Clicked += async (_, _) => await LogoutAsync();
        Children.Add(_message);
        Children.Add(_logout);
    }

    public static View LanguageRow(Page page) => Ui.MenuRow(Icons.Language, Texts.Get("app.language"), () => AppLanguage.ChooseAsync(page, () => new HomePage()), end: new Label { Text = AppLanguage.CurrentName, FontSize = 13 }.Tint("Muted"));

    public static View SupportRow()
    {
        var phone = new Label { Text = AppConfig.SupportPhone, FontSize = 13, FlowDirection = FlowDirection.LeftToRight }.Tint("Muted");
        return Ui.MenuRow(Icons.SupportAgent, Texts.Get("app.menu.supportWhatsApp"), () => WhatsAppUi.OpenAsync(AppConfig.SupportPhone), Tone.Success, phone);
    }

    private void SetBusy(bool isBusy) => _logout.IsEnabled = _others.IsEnabled = !isBusy;

    private async Task LogoutAsync()
    {
        // Steps or points not yet sent are lost at logout; say so first.
        var unsent = (TrackingHost.Outbox?.Counts is { } c ? c.Local + c.Sent : 0) + (TrackingHost.Tracker?.QueuedPoints ?? 0);
        var question = unsent > 0
            ? Texts.Get("app.home.logoutUnsent", ("count", unsent))
            : Texts.Get("app.home.logoutQuestion");
        bool confirm = await _page.AskAsync(Texts.Get("app.home.logout"), question, Texts.Get("app.home.logout"), Texts.Get("app.cancel"), Icons.Logout, danger: true);
        if (!confirm) return;

        SetBusy(true);
        // An open shift is ended before logout; tracking never continues without a signed-in user.
        if (TrackingHost.Tracker is { State: ShiftState.On } tracker)
        {
            using var endCts = new CancellationTokenSource(TimeSpan.FromSeconds(20));
            try { await tracker.EndAsync(endCts.Token); } catch (OperationCanceledException) { }
        }
        HomePage.StopTrackingService();
        await PushHost.RemoveAsync();   // the server stops pushing to this phone for this user
        TrackingHost.Reset();
        _message.Show(Texts.Get("app.home.loggingOut"), Tone.Neutral);

        try
        {
            var url = Preferences.Get("ApiUrl", "");
            if (string.IsNullOrEmpty(url))
            {
                _message.Show(Texts.Get("app.home.urlMissing"), Tone.Neutral);
                SetBusy(false);
                return;
            }

            var client = new HttpClient { BaseAddress = new Uri(url) };
            var apiClient = new AuthApiClient(client);

#if ANDROID
            var store = new AndroidSecureCredentialStore(Android.App.Application.Context);
#elif IOS
            ISecureCredentialStore store = new IosSecureCredentialStore();
#else
            ISecureCredentialStore store = null!;
#endif
            var coord = new LogoutCoordinator(apiClient, store);
            using var cts = new CancellationTokenSource(TimeSpan.FromSeconds(15));

            var result = await coord.LogoutAsync(cts.Token);
            if (result.Status == AuthStatus.Success)
            {
                // Return to login screen
                AppLanguage.ShowRoot(new MainPage());
            }
            else
            {
                _message.Show(Texts.Get("app.home.logoutFailed"), Tone.Neutral);
            }
        }
        catch (OperationCanceledException)
        {
            _message.Show(Texts.Get("app.timeout"), Tone.Neutral);
        }
        catch
        {
            _message.Show(Texts.Get("app.home.logoutFailed"), Tone.Neutral);
        }
        finally
        {
            SetBusy(false);
        }
    }
}
