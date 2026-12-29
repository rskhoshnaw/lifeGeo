using LifeDrop.Mobile.Appearance;
using LifeDrop.Mobile.Localization;
using Microsoft.Maui.Controls.Shapes;
using LifeDrop.Mobile.Visits;

namespace LifeDrop.Mobile;

// The user's customers on a map (owner request 2026-11-26): green cooperates, red does not; the user's own are larger than the others of the area; the phone's position is blue. A tap on a
// marker shows the customer's card at the bottom, whose button opens the customer. The map is a web page (Leaflet + OpenStreetMap) like the area drawing, so it needs the internet.
public sealed class CustomersMapPage : ContentPage
{
    private WebView? _web;
    private readonly Grid _grid;
    // The map and what floats over it.
    private readonly Grid _area = new();
    private readonly ContentView _card = new() { VerticalOptions = LayoutOptions.End, Margin = 12, IsVisible = false };
    private IReadOnlyList<MapCustomerItem> _items = Array.Empty<MapCustomerItem>();
    private readonly ActivityIndicator _spinner = new() { IsVisible = false };
    private readonly Label _message = new() { IsVisible = false, HorizontalTextAlignment = TextAlignment.Center };
    private bool _loaded;

    public CustomersMapPage()
    {
        FlowDirection = AppLanguage.Direction;
        Title = Texts.Get("app.map.title");
        _grid = new Grid { RowDefinitions = { new RowDefinition(GridLength.Auto), new RowDefinition(GridLength.Star) }, Padding = 0 };
        var legend = new FlexLayout { Wrap = Microsoft.Maui.Layouts.FlexWrap.Wrap };
        foreach (var (token, size, key) in new[] { ("SuccessText", 10d, "app.map.cooperates"), ("ErrorText", 10d, "app.map.notCooperates"), ("Muted", 14d, "app.map.mine"), ("Muted", 10d, "app.map.others") })
            legend.Children.Add(LegendItem(token, size, Texts.Get(key)));
        _grid.Add(new VerticalStackLayout { Padding = new Thickness(12, 8), Spacing = 4, Children = { legend, _spinner, _message } }, 0, 0);
        _grid.Add(_area, 0, 1);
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
        _area.Add(web);
        return _web = web;
    }

    private static View LegendItem(string token, double size, string text)
    {
        var dot = new Ellipse { WidthRequest = size, HeightRequest = size, VerticalOptions = LayoutOptions.Center }.Tint(Shape.FillProperty, token + "Brush");
        return new HorizontalStackLayout { Spacing = 6, Margin = new Thickness(0, 2, 12, 2), Children = { dot, new Label { Text = text, FontSize = 12 } } };
    }

    // The buttons over the map: all customers in view, and the phone's position when it is known.
    private void AddMapButtons(bool hasPosition)
    {
        var buttons = new VerticalStackLayout { Spacing = 8, HorizontalOptions = LayoutOptions.End, VerticalOptions = LayoutOptions.Start, Margin = 12 };
        buttons.Children.Add(MapButton(Icons.Map, Texts.Get("app.map.showAll"), "showAll()"));
        if (hasPosition) buttons.Children.Add(MapButton(Icons.MyLocation, Texts.Get("app.map.showMe"), "showMe()"));
        _area.Add(buttons);
        _card.IsVisible = false;
        _area.Add(_card);
    }

    private Button MapButton(string glyph, string name, string script)
    {
        var button = Ui.IconButton(glyph, name).Tint(BackgroundColorProperty, "Card");
        button.WidthRequest = button.HeightRequest = 48;
        button.Clicked += async (_, _) =>
        {
            if (_web is { } web) await web.EvaluateJavaScriptAsync(script);
        };
        return button;
    }

    private void ShowCard(MapCustomerItem item)
    {
        var words = new VerticalStackLayout { Spacing = 4, Children = { new Label { Text = item.Name, FontSize = 16, FontFamily = "VazirmatnSemibold" } } };
        words.Children.Add(new Label { Text = DailyPlan.TypeLabel(item.Type.ToLowerInvariant()), FontSize = 13 }.Tint("Muted"));
        var code = Ui.CodeChip(item.Code);
        code.HorizontalOptions = LayoutOptions.Start;
        words.Children.Add(code);
        words.Children.Add(Ui.Chip(Texts.Get(item.Cooperates ? "app.map.cooperates" : "app.map.notCooperates"), item.Cooperates ? Tone.Success : Tone.Error));
        var close = Ui.IconButton(Icons.Close, Texts.Get("app.map.closeCard"));
        close.VerticalOptions = LayoutOptions.Start;
        close.Clicked += (_, _) => _card.IsVisible = false;
        var open = new Button { Text = Texts.Get("app.map.open") }.OnClick(() => Navigation.PushAsync(new CustomerPage(item.Id, item.Name)));
        _card.Content = Ui.Card(new VerticalStackLayout { Spacing = 12, Children = { Ui.Pair(words, close), open, Contact(item) } }, Ui.Large);
        _card.IsVisible = true;
    }

    // "Directions", and "Call" once the number of the customer is read (the map list has none; plan step 5.178).
    private View Contact(MapCustomerItem item)
    {
        var directions = Ui.Secondary(Texts.Get("app.delivery.navigate")).OnClick(() => ContactUi.DirectionsAsync(item.Latitude, item.Longitude));
        var call = Ui.Secondary(Texts.Get("app.delivery.call"));
        call.IsVisible = false;
        _ = ShowCallAsync(call, item.Id);
        return new VerticalStackLayout { Spacing = 12, Children = { directions, call } };
    }

    private static async Task ShowCallAsync(Button call, Guid customerId)
    {
        if (TrackingHost.CustomersApi is not { } api) return;
        try
        {
            using var cts = new CancellationTokenSource(TimeSpan.FromSeconds(10));
            var (result, customer) = await api.GetCustomerAsync(customerId, cts.Token);
            if (result != VisitActionResult.Success || ContactLinks.Call(customer?.Phone) is null) return;
            var phone = customer!.Phone;
            call.OnClick(() => ContactUi.CallAsync(phone));
            call.IsVisible = true;
        }
        catch (Exception)
        {
            // no button this time
        }
    }

    private void RemoveWeb()
    {
        _area.Children.Clear();
        _web?.Handler?.DisconnectHandler();
        _web = null;
    }

    private void Fail(string text)
    {
        _loaded = false;
        RemoveWeb();
        _area.Add(Ui.Failed(text, LoadAsync));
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

    private void OnNavigating(object? sender, WebNavigatingEventArgs e)
    {
        if (CustomerMapHtml.CustomerIdOf(e.Url) is not { } id) return;
        e.Cancel = true;
        if (_items.FirstOrDefault(c => c.Id == id) is { } item) ShowCard(item);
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
            _items = items;
            NewWeb().Source = new HtmlWebViewSource { Html = CustomerMapHtml.Build(items, lat, lon) };
            AddMapButtons(lat is not null);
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
