using LifeDrop.Mobile.Appearance;
using LifeDrop.Mobile.Auth;
using LifeDrop.Mobile.Auth.Models;
using LifeDrop.Mobile.Localization;
#if ANDROID
using LifeDrop.Mobile.Auth.Android;
#endif

namespace LifeDrop.Mobile;

// Access of the company is stopped (plan step 5.121). Nothing is deleted here: the sign-in and the unsent work stay, and "try again" continues where it stopped.
public sealed class SuspendedPage : ContentPage
{
    private readonly Button _retry = new() { Text = Texts.Get("app.suspended.retry") };

    public SuspendedPage()
    {
        Title = Texts.Get("app.suspended.title");
        _retry.Clicked += OnRetry;
        var warning = Ui.IconBox(Icons.Warning, Tone.Warning, 72);
        warning.HorizontalOptions = LayoutOptions.Center;
        Content = new ScrollView
        {
            VerticalOptions = LayoutOptions.Center,
            Content = new VerticalStackLayout
            {
                Padding = 24,
                Spacing = 16,
                Children =
                {
                    warning,
                    new Label { Text = Texts.Get("app.suspended.title"), FontSize = 22, FontFamily = "VazirmatnSemibold", HorizontalTextAlignment = TextAlignment.Center },
                    new Label { Text = Texts.Get("app.suspended.text"), HorizontalTextAlignment = TextAlignment.Center },
                    _retry,
                },
            },
        };
    }

    // Any call may learn that the company is stopped; the page is shown once, when there is a window to show it in.
    public static void Watch() => CompanyAccess.Suspended += () => MainThread.BeginInvokeOnMainThread(() =>
    {
        var window = Application.Current?.Windows.FirstOrDefault();
        if (window is null || window.Page is NavigationPage { CurrentPage: SuspendedPage }) return;
        AppLanguage.ShowRoot(new SuspendedPage());
    });

    private async void OnRetry(object? sender, EventArgs e)
    {
        _retry.IsEnabled = false;
        try
        {
#if ANDROID
            ISecureCredentialStore store = new AndroidSecureCredentialStore(Android.App.Application.Context);
#elif IOS
            ISecureCredentialStore store = new IosSecureCredentialStore();
#else
            ISecureCredentialStore store = null!;
#endif
            using var http = new HttpClient { BaseAddress = new Uri(Preferences.Get("ApiUrl", "")), Timeout = TimeSpan.FromSeconds(20) };
            var result = await new AuthSession(store, new AuthApiClient(http), TimeProvider.System).GetAccessTokenAsync();
            if (result.IsSuccess) AppLanguage.ShowRoot(new HomePage());
            else if (result.Status == AuthStatus.Unauthorized) AppLanguage.ShowRoot(new MainPage());   // the sign-in ran out meanwhile
        }
        catch (Exception)
        {
            // still stopped or offline: stay here and let the user try again
        }
        finally
        {
            _retry.IsEnabled = true;
        }
    }
}
