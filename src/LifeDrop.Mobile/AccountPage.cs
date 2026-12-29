using LifeDrop.Mobile.Appearance;
using LifeDrop.Mobile.Localization;
using LifeDrop.Mobile.Visits;

namespace LifeDrop.Mobile;

// "My account" (plan step 4.46): who is signed in, the company, the app version, the look of the app (plan step 5.144) and changing one's own password. The current password is needed; the user's other
// sessions end when the new one is set. Online only.
public sealed class AccountPage : ContentPage
{
    private readonly Label _who = new() { FontAttributes = FontAttributes.Bold, FontSize = 16 };
    private readonly Label _roles = new();
    private readonly Label _company = new();
    private readonly Label _version = new Label { FontSize = 12 }.Tint("Muted");
    private readonly Entry _current = new() { IsPassword = true, MaxLength = PasswordRules.MaxLength };
    private readonly Entry _new = new() { IsPassword = true, MaxLength = PasswordRules.MaxLength };
    private readonly Entry _repeat = new() { IsPassword = true, MaxLength = PasswordRules.MaxLength };
    private readonly Button _change = new();
    private readonly ActivityIndicator _spinner = new() { IsVisible = false };
    private readonly MessageBar _message = new();
    private bool _loaded;

    public AccountPage()
    {
        FlowDirection = AppLanguage.Direction;
        Title = Texts.Get("app.account.title");
        _company.Text = Texts.Get("app.account.company", ("code", Preferences.Get("CompanyCode", "")));
        _version.Text = Texts.Get("app.account.version", ("version", AppInfo.VersionString));
        _change.Text = Texts.Get("app.account.change");
        _change.Clicked += async (_, _) => await ChangeAsync();
        var logo = new Image { Source = "logo.png", WidthRequest = 56, HeightRequest = 56, VerticalOptions = LayoutOptions.Center };
        AutomationProperties.SetIsInAccessibleTree(logo, false);
        var who = new Grid { ColumnDefinitions = { new ColumnDefinition(GridLength.Star), new ColumnDefinition(GridLength.Auto) }, ColumnSpacing = 12 };
        who.Add(new VerticalStackLayout { Spacing = 4, Children = { _who, _roles, _company, new Label { Text = "Pixelo GeoTrack", FontSize = 12, FontAttributes = FontAttributes.Bold, FlowDirection = FlowDirection.LeftToRight, HorizontalOptions = LayoutOptions.Start }, _version } });
        // White behind the logo: its blue does not show on a dark card.
        who.Add(new Border { WidthRequest = 72, HeightRequest = 72, Padding = 0, StrokeShape = new Microsoft.Maui.Controls.Shapes.RoundRectangle { CornerRadius = 16 }, VerticalOptions = LayoutOptions.Start, Content = logo }.Tint(BackgroundColorProperty, "LogoBack"), 1);
        var page = new VerticalStackLayout
        {
            Padding = 16,
            Spacing = 16,
            Children =
            {
                Ui.Card(who, Ui.Large),
                Ui.Card(new ThemePicker(), Ui.Large),
                Ui.Card(new VerticalStackLayout
                {
                    Spacing = 12,
                    Children =
                    {
                        new Label { Text = Texts.Get("app.account.passwordTitle"), FontAttributes = FontAttributes.Bold, FontSize = 16 },
                        new CaptionedField("app.account.current", _current),
                        Captioned(Texts.Get("app.account.new", ("min", PasswordRules.MinLength)), _new),
                        new CaptionedField("app.account.repeat", _repeat),
                        _change, _spinner, _message
                    }
                }, Ui.Large)
            }
        };
        // A role whose bar has no "More" finds the language, the help and the way out here.
        if (!Tabs.Menu.Tabs.Contains(AppTab.More))
        {
            page.Children.Insert(1, Ui.Rows([SignOut.LanguageRow(this), SignOut.SupportRow()]));
            page.Children.Add(new SignOut(this, page));
        }
        Content = new ScrollView { Content = page };
    }

    private static CaptionedField Captioned(string text, View field)
    {
        var box = new CaptionedField("app.account.new", field);
        box.Caption.Text = text;
        return box;
    }

    protected override async void OnAppearing()
    {
        base.OnAppearing();
        if (_loaded) return;
        var api = TrackingHost.AccountApi;
        if (api is null)
        {
            AppLanguage.ShowRoot(new MainPage());
            return;
        }
        try
        {
            using var cts = new CancellationTokenSource(TimeSpan.FromSeconds(20));
            var (result, account) = await api.GetAccountAsync(cts.Token);
            if (result == VisitActionResult.SessionExpired)
            {
                AppLanguage.ShowRoot(new MainPage());
                return;
            }
            if (result != VisitActionResult.Success || account is null)
            {
                Show(VisitLifecycle.Describe(result));
                return;
            }
            _loaded = true;
            _who.Text = account.Email ?? "";
            _roles.Text = string.Join(", ", account.Roles);
        }
        catch (OperationCanceledException)
        {
            Show(Texts.Get("app.timeout"));
        }
    }

    private async Task ChangeAsync()
    {
        var api = TrackingHost.AccountApi;
        if (api is null) return;
        if (PasswordRules.Check(_current.Text, _new.Text, _repeat.Text) is { } problem)
        {
            Show(Texts.Get(_new.Text != _repeat.Text ? "app.account.mismatch" : "app.account.tooShort", ("min", PasswordRules.MinLength)));
            return;
        }
        _spinner.IsVisible = _spinner.IsRunning = true;
        _change.IsEnabled = false;
        try
        {
            using var cts = new CancellationTokenSource(TimeSpan.FromSeconds(30));
            var result = await api.ChangePasswordAsync(_current.Text!, _new.Text!, cts.Token);
            if (result == VisitActionResult.SessionExpired)
            {
                AppLanguage.ShowRoot(new MainPage());
                return;
            }
            if (result != VisitActionResult.Success)
            {
                Show(VisitLifecycle.Describe(result));
                return;
            }
            _current.Text = _new.Text = _repeat.Text = "";
            _message.Show(Texts.Get("app.account.changed"), Tone.Success);
        }
        catch (OperationCanceledException)
        {
            Show(Texts.Get("app.timeout"));
        }
        finally
        {
            _spinner.IsVisible = _spinner.IsRunning = false;
            _change.IsEnabled = true;
        }
    }

    private void Show(string text) => _message.Show(text, Tone.Error);
}
