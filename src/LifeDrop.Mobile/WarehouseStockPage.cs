using LifeDrop.Mobile.Appearance;
using System.Globalization;
using LifeDrop.Mobile.Localization;
using LifeDrop.Mobile.Visits;

namespace LifeDrop.Mobile;

// Count the stock of the warehouses the user works in (owner request 2026-11-13): choose the warehouse, find a product, type the quantity, save. Online only;
// the server lists and accepts only the user's own warehouses.
public sealed class WarehouseStockPage : ContentPage
{
    private readonly Grid _warehouseHolder = new() { IsVisible = false };
    private ChoiceChips? _warehouse;
    private readonly SearchRow _search = new(Texts.Get("app.products.search"));
    private readonly VerticalStackLayout _rows = new() { Spacing = 12 };
    private readonly ActivityIndicator _spinner = new() { IsVisible = false };
    private readonly Label _message = new() { IsVisible = false };
    private IReadOnlyList<WarehouseStockItem> _all = Array.Empty<WarehouseStockItem>();
    private List<Guid> _warehouseIds = new();
    private bool _cards = true;   // photos in two columns (default) or the plain list
    private readonly Button _viewButton;
    private readonly Dictionary<(Guid, Guid, decimal), Guid> _asked = new();   // the reference of a request, the same when it is sent again

    public WarehouseStockPage()
    {
        FlowDirection = AppLanguage.Direction;
        Title = Texts.Get("app.stock.title");
        _search.Field.TextChanged += (_, _) => Render();
        _viewButton = _search.AddButton(Icons.FormatListBulleted, Texts.Get("web.catalog.table"));
        _viewButton.Clicked += (_, _) =>
        {
            _cards = !_cards;
            Render();
        };
        _search.AddButton(Icons.BarcodeScanner, Texts.Get("app.scan.button")).Clicked += async (_, _) => await QrScanPage.ScanProductAsync(this, Scanned);
        // Goods between warehouses (step 5.61): list, receive, send.
        ToolbarItems.Add(Ui.HeaderIcon(Icons.SwapHoriz, Texts.Get("app.transfers.open"), () => Navigation.PushAsync(new TransfersPage())));
        Content = new ScrollView { Content = new VerticalStackLayout { Padding = 16, Spacing = 12, Children = { _search, _warehouseHolder, _spinner, _message, _rows } } };
    }

    protected override async void OnAppearing()
    {
        base.OnAppearing();
        if (_all.Count == 0) await LoadAsync();
    }

    private async Task LoadAsync()
    {
        var api = TrackingHost.WarehouseApi;
        if (api is null)
        {
            AppLanguage.ShowRoot(new MainPage());
            return;
        }
        _spinner.IsVisible = _spinner.IsRunning = true;
        try
        {
            using var cts = new CancellationTokenSource(TimeSpan.FromSeconds(30));
            var (result, items) = await api.GetStockAsync(cts.Token);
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
            _all = items;
            var warehouses = items.GroupBy(i => i.WarehouseId).Select(g => (Id: g.Key, Name: g.First().WarehouseName)).ToList();
            _warehouseIds = warehouses.Select(w => w.Id).ToList();
            _warehouseHolder.Children.Clear();
            _warehouse = new ChoiceChips(warehouses.Select(w => w.Name).ToList(), Render);
            _warehouseHolder.Add(_warehouse);
            _warehouseHolder.IsVisible = warehouses.Count > 0;
            Show(null);
            Render();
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

    // The scanned barcode goes into the search, which shows that product.
    private void Scanned(string code)
    {
        _search.Field.Text = code;
        Show(_all.Any(i => Barcodes.Matches(i.Barcode, code)) ? null : Texts.Get("app.scan.unknown", ("code", code)));
    }

    private void Render()
    {
        _rows.Children.Clear();
        _viewButton.Text = _cards ? Icons.FormatListBulleted : Icons.GridView;
        _viewButton.Named(Texts.Get(_cards ? "web.catalog.table" : "web.catalog.gallery"));
        if (_warehouse is null) return;
        if (_warehouse.SelectedIndex >= _warehouseIds.Count)
        {
            _rows.Children.Add(Ui.Card(Ui.State(Icons.Warehouse, Texts.Get("app.stock.none"))));
            return;
        }
        var id = _warehouseIds[_warehouse.SelectedIndex];
        var text = (_search.Field.Text ?? "").Trim();
        var shown = _all.Where(i => i.WarehouseId == id && (text.Length == 0 || i.ProductCode.Contains(text, StringComparison.OrdinalIgnoreCase) || i.ProductName.Contains(text, StringComparison.OrdinalIgnoreCase) || Barcodes.Matches(i.Barcode, text))).ToList();
        if (shown.Count == 0) _rows.Children.Add(Ui.Card(Ui.Empty(Texts.Get("app.products.none"))));
        else if (_cards) RenderCards(shown);
        else RenderList(shown);
    }

    // The plain list: code and name, the unit under it, the quantity box and the save button.
    private void RenderList(IReadOnlyList<WarehouseStockItem> shown)
    {
        foreach (var item in shown)
        {
            var (quantity, save) = Controls(item);
            var title = new Label { Text = item.ProductName, FontFamily = "VazirmatnSemibold", FontSize = 15 };
            var status = new Label { Text = Under(item), FontSize = 12 }.Tint("Muted");
            _rows.Children.Add(Ui.Card(new VerticalStackLayout { Spacing = 10, Children = { new VerticalStackLayout { Spacing = 2, Children = { title, status } }, Ui.Pair(new FieldFrame(quantity), save) } }, 14));
        }
    }

    private static string Under(WarehouseStockItem item) => $"\u200E{item.ProductCode}\u200E · {(item.Counted ? UnitText.Label(item.Unit) : Texts.Get("app.stock.notCounted"))}";

    // Cards, two to a row: the photo whole on top, the name, what is free (not taken by open orders), the quantity box and the save button.
    private void RenderCards(IReadOnlyList<WarehouseStockItem> shown)
    {
        var grid = new Grid { ColumnDefinitions = { new ColumnDefinition(GridLength.Star), new ColumnDefinition(GridLength.Star) }, ColumnSpacing = 12, RowSpacing = 12 };
        var today = DateOnly.FromDateTime(DateTime.Today);
        for (var i = 0; i < shown.Count; i++)
        {
            var item = shown[i];
            if (i % 2 == 0) grid.RowDefinitions.Add(new RowDefinition(GridLength.Auto));
            var (quantity, save) = Controls(item);
            var product = new ProductItem(item.ProductId, item.ProductCode, item.ProductName, null, null, null, item.Unit, "", 0m, null, null, item.ExpiryDate, item.Quantity, item.Quantity > 0, null, item.PhotoKey, true);
            var info = new VerticalStackLayout { Spacing = 4, Padding = new Thickness(12, 10, 12, 12) };
            info.Children.Add(new Label { Text = item.ProductName, FontFamily = "VazirmatnSemibold", FontSize = 14 });
            info.Children.Add(new Label { Text = Under(item), FontSize = 12 }.Tint("Muted"));
            if (item.ExpiryDate is { } expiry && product.ExpiryStatusOn(today) is ExpiryStatus.Expired or ExpiryStatus.Soon)
                info.Children.Add(new Label { Text = ProductsPage.Day(expiry), FontSize = 12 }.Tint(StatusTones.ForExpiry(product.ExpiryStatusOn(today))));
            // Damaged / expired goods of this warehouse are held apart from the quantity that can be sold (step 5.56).
            if (item.Damaged > 0)
                info.Children.Add(new Label { Text = Texts.Get("app.stock.damaged", ("quantity", item.Damaged.ToString("0.###", CultureInfo.InvariantCulture)), ("unit", UnitText.Label(item.Unit))), FontSize = 12 }.Tint(Tone.Error));
            info.Children.Add(new VerticalStackLayout { Spacing = 8, Margin = new Thickness(0, 6, 0, 0), Children = { new FieldFrame(quantity), save } });
            var card = new Border
            {
                Padding = 0,
                Content = new VerticalStackLayout { Spacing = 0, Children = { ProductsPage.Photo(product, 110), info } }
            };
            grid.Add(card, i % 2, i / 2);
        }
        _rows.Children.Add(grid);
    }

    private (Entry Quantity, Button Save) Controls(WarehouseStockItem item)
    {
        var quantity = new Entry { Keyboard = Keyboard.Numeric, Text = item.Quantity.ToString("0.###", CultureInfo.InvariantCulture), HorizontalTextAlignment = TextAlignment.Center };
        quantity.Named(item.ProductName);
        var save = Ui.Secondary(Texts.Get("app.stock.save"));
        save.Clicked += async (_, _) => await SaveAsync(item, quantity, save);
        return (quantity, save);
    }

    private async Task SaveAsync(WarehouseStockItem item, Entry box, Button button)
    {
        var api = TrackingHost.WarehouseApi;
        if (api is null) return;
        // Digits of any script and a comma or dot are accepted as in the order form; anything else is refused.
        if (OrderDraft.ParseQuantity(box.Text) is not { } quantity)
        {
            Show(Texts.Get("app.stock.invalid"));
            return;
        }
        button.IsEnabled = false;
        try
        {
            using var cts = new CancellationTokenSource(TimeSpan.FromSeconds(20));
            var result = await api.SetStockAsync(item.WarehouseId, item.ProductId, quantity, cts.Token);
            if (result == VisitActionResult.SessionExpired)
            {
                AppLanguage.ShowRoot(new MainPage());
                return;
            }
            if (result == VisitActionResult.ApprovalRequired)
            {
                // The manager switched approvals of stock corrections on: the count is sent to whoever approves; the stock changes then.
                var key = (item.WarehouseId, item.ProductId, quantity);
                if (!_asked.TryGetValue(key, out var requestId)) _asked[key] = requestId = Guid.NewGuid();
                var sent = await ApprovalAsk.SendAsync(this, new NewWorkRequest(requestId, "stock_correction", null, WarehouseId: item.WarehouseId, ProductId: item.ProductId, Counted: quantity), result);
                if (sent == VisitActionResult.Success) _asked.Remove(key);
                if (sent is { } answer) Show(answer == VisitActionResult.Success ? Texts.Get("web.work.sent") : VisitLifecycle.Describe(answer));
                return;
            }
            if (result != VisitActionResult.Success)
            {
                Show(VisitLifecycle.Describe(result));
                return;
            }
            _all = _all.Select(i => i.WarehouseId == item.WarehouseId && i.ProductId == item.ProductId ? i with { Quantity = quantity, Counted = true } : i).ToList();
            Show(Texts.Get("app.stock.saved", ("name", item.ProductName)));
        }
        catch (OperationCanceledException)
        {
            Show(Texts.Get("app.timeout"));
        }
        finally
        {
            button.IsEnabled = true;
        }
    }

    private void Fail(string? text)
    {
        _rows.Children.Clear();
        _rows.Children.Add(Ui.Card(Ui.Failed(text ?? "", LoadAsync)));
    }

    private void Show(string? text)
    {
        _message.Text = text;
        _message.IsVisible = !string.IsNullOrEmpty(text);
    }
}
