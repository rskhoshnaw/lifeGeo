using System.Globalization;
using LifeDrop.Mobile.Appearance;
using LifeDrop.Mobile.Localization;
using LifeDrop.Mobile.Visits;

namespace LifeDrop.Mobile;

// Several ready orders to one driver (plan step 5.144-12): tick them, choose the driver, hand over; every order then shows its own answer. The order of the calls and when to
// stop is BatchHandOver (tested); the server checks every order again.
public sealed class HandOverManyPage : ContentPage
{
    private readonly VerticalStackLayout _rows = new() { Spacing = 12, Padding = 16 };
    private readonly ChoiceField _driver = new(Texts.Get("app.warehouse.chooseDriver"));
    private readonly Button _send = new() { IsEnabled = false };
    private readonly ActivityIndicator _spinner = new() { IsVisible = false };
    private readonly Label _message = new() { IsVisible = false };
    private readonly Dictionary<Guid, (CheckBox Box, VerticalStackLayout Card)> _orders = new();
    private IReadOnlyList<DriverItem> _drivers = Array.Empty<DriverItem>();
    private bool _loaded;
    private bool _busy;

    public HandOverManyPage()
    {
        FlowDirection = AppLanguage.Direction;
        Title = Texts.Get("app.handMany.button");
        _driver.IsVisible = false;
        _driver.Items = [Texts.Get("app.warehouse.chooseDriver")];
        _driver.SelectedIndexChanged += (_, _) => Refresh();
        _send.Clicked += async (_, _) => await SendAsync();
        Content = Ui.WithBottomBar(new ScrollView { Content = _rows }, _spinner, _message, _driver, _send);
        Refresh();
    }

    protected override async void OnAppearing()
    {
        base.OnAppearing();
        if (_loaded) return;
        if (TrackingHost.WarehouseApi is not { } api)
        {
            AppLanguage.ShowRoot(new MainPage());
            return;
        }
        SetBusy(true);
        try
        {
            using var cts = new CancellationTokenSource(TimeSpan.FromSeconds(30));
            var (ordersResult, orders) = await api.GetOrdersAsync("ready", cts.Token);
            var (driversResult, drivers) = await api.GetDriversAsync(cts.Token);
            var failed = ordersResult != VisitActionResult.Success ? ordersResult : driversResult;
            if (failed == VisitActionResult.SessionExpired)
            {
                AppLanguage.ShowRoot(new MainPage());
                return;
            }
            if (failed != VisitActionResult.Success)
            {
                Show(VisitLifecycle.Describe(failed));
                return;
            }
            _loaded = true;
            _drivers = drivers;
            _driver.Items = new[] { Texts.Get("app.warehouse.chooseDriver") }.Concat(drivers.Select(d => d.Name)).ToList();
            _driver.IsVisible = drivers.Count > 0;
            foreach (var order in orders) Add(order);
            Show(orders.Count == 0 ? Texts.Get("app.handMany.none") : drivers.Count == 0 ? Texts.Get("app.warehouse.noDrivers") : null);
        }
        catch (OperationCanceledException)
        {
            Show(Texts.Get("app.timeout"));
        }
        finally
        {
            SetBusy(false);
        }
    }

    private void Add(WarehouseOrderSummary order)
    {
        var box = new CheckBox { MinimumHeightRequest = 48, MinimumWidthRequest = 48, VerticalOptions = LayoutOptions.Center };
        box.Named($"{order.Number} {order.CustomerName}");
        box.CheckedChanged += (_, _) => Refresh();
        var words = new VerticalStackLayout
        {
            Spacing = 2,
            Children = { new Label { Text = order.CustomerName, FontSize = 15, FontFamily = "VazirmatnSemibold" }, new Label { Text = $"\u200E{order.Number}\u200E · {order.WarehouseName}", FontSize = 12 }.Tint("Muted") }
        };
        var row = new Grid { ColumnDefinitions = { new ColumnDefinition(GridLength.Auto), new ColumnDefinition(GridLength.Star) }, ColumnSpacing = 8 };
        row.Add(box);
        row.Add(words, 1);
        var card = new VerticalStackLayout { Spacing = 6, Children = { row } };
        _orders[order.Id] = (box, card);
        _rows.Children.Add(Ui.Card(card, Ui.Medium));
    }

    private List<Guid> Ticked => _orders.Where(o => o.Value.Box is { IsChecked: true, IsEnabled: true }).Select(o => o.Key).ToList();

    private void Refresh()
    {
        var count = Ticked.Count;
        _send.Text = Texts.Get("app.handMany.send", ("count", count.ToString(CultureInfo.InvariantCulture)));
        _send.IsEnabled = !_busy && count > 0 && _driver.SelectedIndex > 0 && _driver.SelectedIndex <= _drivers.Count;
    }

    private async Task SendAsync()
    {
        if (TrackingHost.WarehouseApi is not { } api || _busy || _driver.SelectedIndex <= 0 || _driver.SelectedIndex > _drivers.Count) return;
        var driver = _drivers[_driver.SelectedIndex - 1].Id;
        var ticked = Ticked;
        SetBusy(true);
        var done = await BatchHandOver.RunAsync(ticked, async id =>
        {
            try
            {
                using var cts = new CancellationTokenSource(TimeSpan.FromSeconds(30));
                return await api.HandOverAsync(id, driver, cts.Token);
            }
            catch (OperationCanceledException)
            {
                return VisitActionResult.NetworkError;
            }
        });
        SetBusy(false);
        if (done.Any(d => d.Result == VisitActionResult.SessionExpired))
        {
            AppLanguage.ShowRoot(new MainPage());
            return;
        }
        foreach (var (id, result) in done)
        {
            var (box, card) = _orders[id];
            var ok = result == VisitActionResult.Success;
            var text = ok ? Texts.Get("app.handMany.done") : result is { } failed ? VisitLifecycle.Describe(failed) : Texts.Get("app.handMany.notTried");
            if (card.Children.Count > 1) card.Children.RemoveAt(1);   // the answer of an earlier try
            card.Children.Add(Ui.Chip(text, ok ? Tone.Success : Tone.Error));
            if (ok) box.IsEnabled = false;
        }
        Show(Texts.Get("app.handMany.summary", ("done", done.Count(d => d.Result == VisitActionResult.Success).ToString(CultureInfo.InvariantCulture)), ("total", done.Count.ToString(CultureInfo.InvariantCulture))));
        Refresh();
    }

    private void Show(string? text)
    {
        _message.Text = text;
        _message.IsVisible = !string.IsNullOrEmpty(text);
    }

    private void SetBusy(bool busy)
    {
        _busy = busy;
        _spinner.IsVisible = _spinner.IsRunning = busy;
        _driver.IsEnabled = !busy;
        Refresh();
    }
}
