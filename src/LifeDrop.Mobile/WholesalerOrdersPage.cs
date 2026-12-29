using LifeDrop.Mobile.Localization;
using LifeDrop.Mobile.Visits;

namespace LifeDrop.Mobile;

// The wholesaler officer's page (plan step 5.6): choose the wholesaler, see the open orders, press "sent" when an order has gone out, and print
// the list or save it as a PDF on the phone. Online only; the server shows only the officer's own wholesalers.
public sealed class WholesalerOrdersPage : ContentPage
{
    private readonly ChoiceField _wholesaler = new(Texts.Get("app.wholesaler.title"));
    private readonly VerticalStackLayout _list = new() { Spacing = 12 };
    private readonly Button _print = Ui.Secondary("");
    private readonly Button _productList = Ui.Secondary("");
    private readonly Button _excel = Ui.Secondary("");
    private readonly Button _whatsapp = Ui.Secondary("");
    private readonly ActivityIndicator _spinner = new() { IsVisible = false };
    private readonly Label _message = new() { IsVisible = false };
    private IReadOnlyList<WholesalerItem> _wholesalers = [];
    private IReadOnlyList<WholesalerOrderItem> _orders = [];
    private IReadOnlyList<WholesalerProductItem> _products = [];
    private bool _showProducts;
    private bool _busy;

    public WholesalerOrdersPage()
    {
        FlowDirection = AppLanguage.Direction;
        Title = Texts.Get("app.wholesaler.title");
        _print.IsEnabled = _excel.IsEnabled = _whatsapp.IsEnabled = false;
        _print.Text = Texts.Get("app.wholesaler.print");
        _print.Clicked += (_, _) => PrintList();
        _productList.Text = Texts.Get("app.wholesaler.productList");
        _excel.Text = Texts.Get("app.wholesaler.excel");
        _whatsapp.Text = Texts.Get("app.wholesaler.whatsapp");
        _productList.Clicked += async (_, _) => await ToggleProductsAsync();
        _excel.Clicked += async (_, _) => await ShareFileAsync();
        _whatsapp.Clicked += async (_, _) => await SendWhatsAppAsync();
        _wholesaler.SelectedIndexChanged += async (_, _) => await LoadOrdersAsync();
        var buttons = new FlexLayout { Wrap = Microsoft.Maui.Layouts.FlexWrap.Wrap };
        foreach (var button in new[] { _productList, _print, _excel, _whatsapp })
        {
            button.Margin = new Thickness(0, 0, 8, 6);
            buttons.Children.Add(button);
        }
        Content = new ScrollView { Content = new VerticalStackLayout { Padding = 16, Spacing = 12, Children = { Ui.Card(new VerticalStackLayout { Spacing = 10, Children = { _wholesaler, buttons } }, Ui.Large), _spinner, _message, _list } } };
    }

    protected override async void OnAppearing()
    {
        base.OnAppearing();
        await LoadAsync();
    }

    private Guid? ChosenId => _wholesaler.SelectedIndex > 0 && _wholesaler.SelectedIndex <= _wholesalers.Count ? _wholesalers[_wholesaler.SelectedIndex - 1].Id : null;

    private async Task LoadAsync()
    {
        if (TrackingHost.WholesalerApi is not { } api)
        {
            AppLanguage.ShowRoot(new MainPage());
            return;
        }
        var chosen = ChosenId;
        var (result, wholesalers) = await CallAsync(c => api.GetWholesalersAsync(c), Array.Empty<WholesalerItem>());
        if (result != VisitActionResult.Success) return;
        _wholesalers = wholesalers;
        _wholesaler.Items = new[] { Texts.Get("app.wholesaler.all") }.Concat(wholesalers.Select(w => $"{w.Name} ({w.OpenOrders})")).ToList();
        _wholesaler.SelectedIndex = chosen is { } id ? wholesalers.ToList().FindIndex(w => w.Id == id) + 1 : 0;
        await LoadOrdersAsync();
    }

    private async Task LoadOrdersAsync()
    {
        if (TrackingHost.WholesalerApi is not { } api) return;
        var (result, orders) = await CallAsync(c => api.GetOrdersAsync(ChosenId, c), Array.Empty<WholesalerOrderItem>());
        if (result != VisitActionResult.Success) return;
        _orders = orders.Where(o => o.Status == "placed").ToList();
        Render();
    }

    private bool HasData => _showProducts ? _products.Count > 0 : _orders.Count > 0;

    private WholesalerItem? Chosen => ChosenId is { } id ? _wholesalers.FirstOrDefault(w => w.Id == id) : null;

    private void Render()
    {
        _print.IsEnabled = _excel.IsEnabled = HasData;
        _whatsapp.IsEnabled = HasData && Chosen is not null;
        _productList.Text = Texts.Get(_showProducts ? "app.wholesaler.showOrders" : "app.wholesaler.productList");
        _list.Children.Clear();
        if (_showProducts && _products.Count > 0)
        {
            var rows = new VerticalStackLayout { Spacing = 8 };
            foreach (var p in _products)
            {
                if (rows.Children.Count > 0) rows.Children.Add(Ui.Divider());
                rows.Children.Add(new Label { Text = $"{p.Name} ({p.Code}) · {UnitText.Label(p.Unit)}{(string.IsNullOrWhiteSpace(p.Manufacturer) ? "" : " · " + p.Manufacturer)}", FontSize = 13 });
            }
            _list.Children.Add(Ui.Card(rows, Ui.Large));
        }
        else if (!_showProducts)
            foreach (var order in _orders) _list.Children.Add(Card(order));
        Show(!HasData ? Texts.Get("app.wholesaler.none") : null);
    }

    private async Task ToggleProductsAsync()
    {
        if (!_showProducts)
        {
            if (TrackingHost.WholesalerApi is not { } api) return;
            var (result, products) = await CallAsync(c => api.GetProductsAsync(c), Array.Empty<WholesalerProductItem>());
            if (result != VisitActionResult.Success) return;
            _products = products;
        }
        _showProducts = !_showProducts;
        Render();
    }

    private string MessageTitle => Texts.Get(_showProducts ? "app.wholesaler.messageProducts" : "app.wholesaler.messageOrders", ("name", Chosen?.Name ?? ""));
    private string FileText => _showProducts ? WholesalerSheet.ProductsText(MessageTitle, _products) : WholesalerSheet.OrdersText(MessageTitle, _orders);
    private string Csv => _showProducts ? WholesalerSheet.ProductsCsv(_products) : WholesalerSheet.OrdersCsv(_orders);

    // The Excel file (CSV) goes to the phone's share sheet: WhatsApp, e-mail, Drive...
    private async Task ShareFileAsync()
    {
        try
        {
            var path = Path.Combine(FileSystem.CacheDirectory, (_showProducts ? "medicines-" : "orders-") + DateTime.Now.ToString("yyyyMMdd-HHmm") + ".csv");
            await File.WriteAllTextAsync(path, Csv, new System.Text.UTF8Encoding(false));
            await Share.Default.RequestAsync(new ShareFileRequest { Title = MessageTitle, File = new ShareFile(path, "text/csv") });
        }
        catch (Exception) { Show(VisitLifecycle.Describe(VisitActionResult.ServerError)); }
    }

    // WhatsApp opens on the wholesaler's own number with the text ready; a long text goes as a file through the share sheet instead.
    private async Task SendWhatsAppAsync()
    {
        if (Chosen is not { } wholesaler) return;
        if (WholesalerSheet.WhatsAppUrl(wholesaler.Phone, FileText, MessageTitle, Texts.Get("app.wholesaler.fileAttached")) is not { } link)
        {
            Show(Texts.Get("app.wholesaler.noPhone"));
            return;
        }
        if (link.Short) await ShareFileAsync();
        else
        {
            try { await Launcher.Default.OpenAsync(new Uri(link.Url)); }
            catch (Exception) { Show(VisitLifecycle.Describe(VisitActionResult.ServerError)); }
        }
    }

    private View Card(WholesalerOrderItem order)
    {
        var lines = string.Join("\n", order.Lines.Select(l => $"{l.ProductName} × {l.Quantity:0.###} {UnitText.Label(l.Unit)}"));
        var details = string.Join("\n", new[] { order.WholesalerName, order.Address, order.Phone, $"{order.Total:0.###} {order.Currency}", lines }.Where(s => !string.IsNullOrWhiteSpace(s)));
        var sent = new Button { Text = Texts.Get("app.wholesaler.dispatch") };
        sent.Clicked += async (_, _) => await DispatchAsync(order);
        var top = new Grid { ColumnDefinitions = { new ColumnDefinition(GridLength.Star), new ColumnDefinition(GridLength.Auto) }, ColumnSpacing = 12 };
        top.Add(new VerticalStackLayout { Spacing = 2, Children = { new Label { Text = order.CustomerName, FontSize = 16, FontFamily = "VazirmatnSemibold" }, new Label { Text = $"{order.CreatedAt.ToLocalTime():yyyy-MM-dd}", FontSize = 13 }.Tint("Muted") } });
        top.Add(Ui.CodeChip(order.Number), 1);
        return Ui.Card(new VerticalStackLayout { Spacing = 10, Children = { top, Ui.Divider(), new Label { Text = details, FontSize = 13 }, sent } }, Ui.Large);
    }

    private async Task DispatchAsync(WholesalerOrderItem order)
    {
        if (TrackingHost.WholesalerApi is not { } api) return;
        var (result, _) = await CallAsync(async c => (await api.DispatchAsync(order.Id, c), 0), 0);
        if (result != VisitActionResult.Success) return;
        await LoadAsync();
        Show(Texts.Get("app.wholesaler.dispatched"));
    }

    private void PrintList()
    {
        var headings = new WholesalerReport.Headings(Texts.Get("app.wholesaler.title"), Texts.Get("app.wholesaler.report.customer"), Texts.Get("app.wholesaler.report.address"),
            Texts.Get("app.wholesaler.report.product"), Texts.Get("app.wholesaler.report.quantity"), Texts.Get("app.wholesaler.report.date"), Texts.Get("app.wholesaler.report.price"),
            Texts.Get("app.wholesaler.report.phone"));
        var html = _showProducts
            ? ProductsHtml()
            : WholesalerReport.BuildHtml(_orders, headings, AppLanguage.Direction == FlowDirection.RightToLeft, includePrice: false);
        if (!HtmlPrinter.Print($"{Texts.Get("app.wholesaler.title")} {DateTime.Now:yyyy-MM-dd}", html)) Show(VisitLifecycle.Describe(VisitActionResult.ServerError));
    }

    private string ProductsHtml()
    {
        var rows = string.Concat(_products.Select(p => $"<tr><td>{System.Net.WebUtility.HtmlEncode(p.Code)}</td><td>{System.Net.WebUtility.HtmlEncode(p.Name)}</td><td>{System.Net.WebUtility.HtmlEncode(UnitText.Label(p.Unit))}</td><td>{System.Net.WebUtility.HtmlEncode(p.Manufacturer ?? "")}</td></tr>"));
        return $"<!DOCTYPE html><html dir=\"{(AppLanguage.Direction == FlowDirection.RightToLeft ? "rtl" : "ltr")}\"><head><meta charset=\"utf-8\"><style>body{{font-family:sans-serif;font-size:12px}}table{{width:100%;border-collapse:collapse}}th,td{{border:1px solid #888;padding:4px;text-align:start}}</style></head><body><h2>{System.Net.WebUtility.HtmlEncode(MessageTitle)}</h2><table>{rows}</table></body></html>";
    }

    private async Task<(VisitActionResult Result, T Data)> CallAsync<T>(Func<CancellationToken, Task<(VisitActionResult, T)>> call, T empty)
    {
        if (_busy) return (VisitActionResult.NetworkError, empty);
        _busy = true;
        _spinner.IsVisible = _spinner.IsRunning = true;
        (VisitActionResult Result, T Data) outcome;
        try
        {
            using var cts = new CancellationTokenSource(TimeSpan.FromSeconds(30));
            outcome = await call(cts.Token);
        }
        catch (OperationCanceledException)
        {
            outcome = (VisitActionResult.NetworkError, empty);
        }
        _busy = false;
        _spinner.IsVisible = _spinner.IsRunning = false;
        if (outcome.Result != VisitActionResult.Success)
        {
            Show(VisitLifecycle.Describe(outcome.Result));
            if (outcome.Result == VisitActionResult.SessionExpired) AppLanguage.ShowRoot(new MainPage());
        }
        return outcome;
    }

    private void Show(string? text)
    {
        _message.Text = text;
        _message.IsVisible = !string.IsNullOrEmpty(text);
    }
}
