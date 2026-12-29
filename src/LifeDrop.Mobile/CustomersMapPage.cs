using LifeDrop.Mobile.Localization;
using LifeDrop.Mobile.Visits;

namespace LifeDrop.Mobile;

// The user's customers on a map (owner request 2026-11-26): the ones the user owns in red, the other customers of the area in grey, the phone's position in blue. A tap on a marker
// shows the name and "open", which opens the customer. The map is a web page (Leaflet + OpenStreetMap) like the area drawing, so it needs the internet.
public sealed class CustomersMapPage : ContentPage
{
    private WebView? _web;
    private readonly Grid _grid;
    private readonly ActivityIndicator _spinner = new() { IsVisible = false };
    private readonly Label _message = new() { IsVisible = false, HorizontalTextAlignment = TextAlignment.Center };
    private bool _loaded;

    public CustomersMapPage()
    {
        FlowDirection = AppLanguage.Direction;
        Title = Texts.Get("app.map.title");
        _grid = new Grid { RowDefinitions = { new RowDefinition(GridLength.Auto), new RowDefinition(GridLength.Star) }, Padding = 0 };
        _grid.Add(new VerticalStackLayout { Padding = 8, Children = { _spinner, _message } }, 0, 0);
        Content = _grid;
    }

    private WebView NewWeb()
    {
        RemoveWeb();
        var web = new WebView { VerticalOptions = LayoutOptions.Fill };
        web.Navigating += OnNavigating;
        // The browser part runs beside the app and can be ended by the system (a phone short of memory). Then only the map stops and offers to open again; the app and a running shift go on.
        web.ProcessTerminated += (_, _) => Dispatcher.Dispatch(() => Fail(Texts.Get("app.map.stopped")));
#if ANDROID
        web.HandlerChanged += (_, _) =>
        {
            if (web.Handler is Microsoft.Maui.Handlers.WebViewHandler { PlatformView: { } native } handler) native.SetWebViewClient(new SafeWebClient(handler));
        };
#endif
        _grid.Add(web, 0, 1);
        return _web = web;
    }

    private void RemoveWeb()
    {
        for (var i = _grid.Children.Count - 1; i > 0; i--) _grid.Children.RemoveAt(i);
        _web?.Handler?.DisconnectHandler();
        _web = null;
    }

    private void Fail(string text)
    {
        _loaded = false;
        RemoveWeb();
        _grid.Add(Ui.Failed(text, LoadAsync), 0, 1);
    }

#if ANDROID
    // Without an answer to "the browser part has ended" Android closes the whole app.
    private sealed class SafeWebClient(Microsoft.Maui.Handlers.WebViewHandler handler) : Microsoft.Maui.Platform.MauiWebViewClient(handler)
    {
        public override bool OnRenderProcessGone(Android.Webkit.WebView? view, Android.Webkit.RenderProcessGoneDetail? detail)
        {
            base.OnRenderProcessGone(view, detail);
            return true;
        }
    }
#endif

    private async void OnNavigating(object? sender, WebNavigatingEventArgs e)
    {
        if (CustomerMapHtml.CustomerIdOf(e.Url) is not { } id) return;
        e.Cancel = true;
        await Navigation.PushAsync(new CustomerPage(id));
    }

    protected override async void OnAppearing()
    {
        base.OnAppearing();
        if (_loaded) return;
        await LoadAsync();
    }

    private async Task LoadAsync()
    {
        var api = TrackingHost.CustomersApi;
        if (api is null)
        {
            AppLanguage.ShowRoot(new MainPage());
            return;
        }
        _spinner.IsVisible = _spinner.IsRunning = true;
        _message.IsVisible = false;
        try
        {
            using var cts = new CancellationTokenSource(TimeSpan.FromSeconds(30));
            var (result, items) = await api.GetMapCustomersAsync(cts.Token);
            if (result == VisitActionResult.SessionExpired)
            {
                AppLanguage.ShowRoot(new MainPage());
                return;
            }
            if (result != VisitActionResult.Success)
            {
                Fail(VisitLifecycle.Describe(result));
                return;
            }
            double? lat = null, lon = null;
            try
            {
                using var gps = new CancellationTokenSource(TimeSpan.FromSeconds(5));
                if ((await new MauiLocationSource().GetFixAsync(gps.Token)).Fix is { } fix) (lat, lon) = (fix.Latitude, fix.Longitude);
            }
            catch (OperationCanceledException)
            {
                // the map then starts on the customers
            }
            _loaded = true;
            NewWeb().Source = new HtmlWebViewSource { Html = CustomerMapHtml.Build(items, lat, lon, Texts.Get("app.map.open"), Texts.Get("app.map.mine"), Texts.Get("app.map.others"), Texts.Get("app.map.cooperates"), Texts.Get("app.map.notCooperates")) };
            if (items.Count == 0) Show(Texts.Get("app.map.none"));
            else if (!items.Any(c => c.Mine)) Show(Texts.Get("app.map.noneMine"));
        }
        catch (OperationCanceledException)
        {
            Fail(Texts.Get("app.timeout"));
        }
        finally
        {
            _spinner.IsVisible = _spinner.IsRunning = false;
        }
    }

    private void Show(string text)
    {
        _message.Text = text;
        _message.IsVisible = true;
    }
}
