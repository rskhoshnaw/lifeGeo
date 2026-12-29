using LifeDrop.Mobile.Appearance;
using LifeDrop.Mobile.Localization;
using LifeDrop.Mobile.Visits;
using ZXing.Net.Maui;
using ZXing.Net.Maui.Controls;

namespace LifeDrop.Mobile;

// The QR code of a delivery or a payment (plan step 5.144-14): whoever scans it sees the facts of the document on the panel's check page. Needs the internet.
public sealed class CheckQrPage : ContentPage
{
    private readonly string _kind;
    private readonly Guid _id;
    private readonly VerticalStackLayout _body = new() { Padding = 16, Spacing = 16 };
    private readonly ActivityIndicator _spinner = new() { IsVisible = false };
    private bool _loaded;

    public CheckQrPage(string kind, Guid id)
    {
        (_kind, _id) = (kind, id);
        FlowDirection = AppLanguage.Direction;
        Title = Texts.Get("web.paper.qr");
        _body.Children.Add(_spinner);
        Content = new ScrollView { Content = _body };
    }

    // False: the server told no panel address, so there is nothing a code could open.
    public static bool Available => !string.IsNullOrWhiteSpace(Preferences.Get("PanelUrl", ""));

    protected override async void OnAppearing()
    {
        base.OnAppearing();
        if (_loaded || TrackingHost.AccountApi is not { } api) return;
        _spinner.IsVisible = _spinner.IsRunning = true;
        VisitActionResult result;
        string? token = null;
        try
        {
            using var cts = new CancellationTokenSource(TimeSpan.FromSeconds(20));
            (result, token) = await api.GetCheckTokenAsync(_kind, _id, cts.Token);
        }
        catch (OperationCanceledException)
        {
            result = VisitActionResult.NetworkError;
        }
        _spinner.IsVisible = _spinner.IsRunning = false;
        if (result == VisitActionResult.SessionExpired)
        {
            AppLanguage.ShowRoot(new MainPage());
            return;
        }
        while (_body.Children.Count > 1) _body.Children.RemoveAt(1);
        if (result != VisitActionResult.Success || token is null || DocumentCheckLink.Of(Preferences.Get("PanelUrl", ""), token) is not { } link)
        {
            _body.Children.Add(new Label { Text = VisitLifecycle.Describe(result) });
            return;
        }
        _loaded = true;
        var code = new BarcodeGeneratorView
        {
            Format = BarcodeFormat.QrCode, Value = link, WidthRequest = 260, HeightRequest = 260, HorizontalOptions = LayoutOptions.Center,
            BarcodeMargin = 2,
        };
        // White behind the code in both themes: a scanner needs it.
        _body.Children.Add(new Border { Padding = 16, StrokeThickness = 0, HorizontalOptions = LayoutOptions.Center, Content = code }.Tint(BackgroundColorProperty, "LogoBack"));
        _body.Children.Add(new Label { Text = Texts.Get("web.paper.scan"), HorizontalTextAlignment = TextAlignment.Center });
    }
}
