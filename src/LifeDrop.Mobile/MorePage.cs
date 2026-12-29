using LifeDrop.Mobile.Appearance;
using LifeDrop.Mobile.Auth;
using LifeDrop.Mobile.Auth.Models;
using LifeDrop.Mobile.Localization;
using LifeDrop.Mobile.Tracking;
using LifeDrop.Mobile.Visits;

#if ANDROID
using LifeDrop.Mobile.Auth.Android;
#endif

namespace LifeDrop.Mobile;

// "More" (plan step 5.144): every work that has no tab of its own, in groups, the language, the help and the way out. What a user may not open is not shown (AppMenu).
public sealed class MorePage : ContentPage
{
    private readonly VerticalStackLayout _groups = new() { Spacing = 20 };
    private readonly Button _logout = Ui.Danger(Texts.Get("app.home.logout"));
    private readonly MessageBar _message = new();

    public MorePage()
    {
        FlowDirection = AppLanguage.Direction;
        Title = Texts.Get("app.tab.more");
        _logout.Clicked += async (_, _) => await LogoutAsync();
        Content = new ScrollView { Content = new VerticalStackLayout { Padding = 16, Spacing = 20, Children = { _groups, _message, _logout } } };
        Render();
    }

    protected override void OnAppearing()
    {
        base.OnAppearing();
        Render();   // the waiting items and the permissions may have changed
    }

    private void Render()
    {
        _groups.Children.Clear();
        _groups.Children.Add(Who());
        foreach (var (group, places) in Tabs.Menu.More)
        {
            var rows = places.Select(Row).ToList();
            if (group == MenuGroup.Phone) rows.Add(Ui.MenuRow(Icons.Language, Texts.Get("app.language"), () => AppLanguage.ChooseAsync(this, () => new HomePage()), end: new Label { Text = AppLanguage.CurrentName, FontSize = 13 }.Tint("Muted")));
            if (group == MenuGroup.Help) rows.Add(Support());
            _groups.Children.Add(new VerticalStackLayout
            {
                Spacing = 8,
                Children = { new Label { Text = Texts.Get("app.menu." + group.ToString().ToLowerInvariant()), FontSize = 13, FontAttributes = FontAttributes.Bold, Margin = new Thickness(4, 0) }.Tint("Muted"), Ui.Rows(rows) },
            });
        }
    }

    private View Row(Place place)
    {
        var (glyph, text) = Places.Face(place);
        if (place != Place.Pending) return Ui.MenuRow(glyph, text, () => Places.OpenAsync(place, Navigation), Places.ToneOf(place));
        // "On the phone (3)": the work kept for the internet; refused items are counted apart so they are not missed.
        var counts = TrackingHost.WorkQueue?.Counts ?? new LifeDrop.Mobile.Offline.WorkCounts(0, 0, 0);
        text = counts.NeedsAttention > 0 ? Texts.Get("app.pending.buttonAttention", ("waiting", counts.Waiting), ("attention", counts.NeedsAttention)) : Texts.Get("app.pending.button", ("waiting", counts.Waiting));
        return Ui.MenuRow(glyph, text, () => Places.OpenAsync(place, Navigation), counts.NeedsAttention > 0 ? Tone.Error : counts.Waiting > 0 ? Tone.Warning : Tone.Success);
    }

    private View Who()
    {
        var email = Preferences.Get("LastEmail", "");
        var row = Ui.MenuRow(Icons.Person, email, () => Places.OpenAsync(Place.Account, Navigation));
        return Ui.Card(row, 0);
    }

    private static View Support()
    {
        var phone = new Label { Text = AppConfig.SupportPhone, FontSize = 13, FlowDirection = FlowDirection.LeftToRight }.Tint("Muted");
        return Ui.MenuRow(Icons.SupportAgent, Texts.Get("app.menu.supportWhatsApp"), () => WhatsAppUi.OpenAsync(AppConfig.SupportPhone), Tone.Success, phone);
    }

    private void SetBusy(bool isBusy) => _logout.IsEnabled = _groups.IsEnabled = !isBusy;

    private async Task LogoutAsync()
    {
        // Steps or points not yet sent are lost at logout; say so first.
        var unsent = (TrackingHost.Outbox?.Counts is { } c ? c.Local + c.Sent : 0) + (TrackingHost.Tracker?.QueuedPoints ?? 0);
        var question = unsent > 0
            ? Texts.Get("app.home.logoutUnsent", ("count", unsent))
            : Texts.Get("app.home.logoutQuestion");
        bool confirm = await DisplayAlertAsync(Texts.Get("app.home.logout"), question, Texts.Get("app.yes"), Texts.Get("app.no"));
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
