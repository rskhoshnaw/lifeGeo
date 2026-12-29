using System.Globalization;
using LifeDrop.Mobile.Appearance;
using LifeDrop.Mobile.Localization;
using LifeDrop.Mobile.Visits;

namespace LifeDrop.Mobile;

// Goods moving between warehouses (plan step 5.61): the transfers of the user's warehouses with their goods; the receiving worker confirms what arrived (line by line), the sender may cancel what has not
// arrived, and "Send goods" opens the form for a new transfer. Online only; the server decides who may do what (a worker only works with his own warehouses).
public sealed class TransfersPage : ContentPage
{
    private static readonly string[] Statuses = ["", "sent", "received", "cancelled"];
    private readonly ChoiceChips _status;
    private readonly VerticalStackLayout _rows = new() { Spacing = 12 };
    private readonly ActivityIndicator _spinner = new() { IsVisible = false };
    private readonly Label _message = new() { IsVisible = false };
    private bool _loaded;

    public TransfersPage()
    {
        FlowDirection = AppLanguage.Direction;
        Title = Texts.Get("app.transfers.title");
        _status = new ChoiceChips(Statuses.Select(s => Texts.Get(s.Length == 0 ? "app.transfers.all" : "app.transfers.status." + s)).ToList(), async () => { if (_loaded) await LoadAsync(); });
        _status.Select(1);   // what is on the road is what the worker looks for first
        var send = new Button { Text = Texts.Get("app.transfers.new") };
        send.OnClick(() => Navigation.PushAsync(new NewTransferPage()));
        // The list scrolls; the main work of the page stays under the thumb.
        var page = new Grid { RowDefinitions = { new RowDefinition(GridLength.Star), new RowDefinition(GridLength.Auto) } };
        page.Add(new ScrollView { Content = new VerticalStackLayout { Padding = 16, Spacing = 12, Children = { _status, _spinner, _message, _rows } } });
        page.Add(new Grid { Padding = new Thickness(16, 8, 16, 12), Children = { send } }, 0, 1);
        Content = page;
    }

    protected override async void OnAppearing()
    {
        base.OnAppearing();
        _loaded = true;   // coming back from a form shows what changed
        await LoadAsync();
    }

    private async Task LoadAsync()
    {
        var api = TrackingHost.TransfersApi;
        if (api is null)
        {
            AppLanguage.ShowRoot(new MainPage());
            return;
        }
        _spinner.IsVisible = _spinner.IsRunning = true;
        try
        {
            using var cts = new CancellationTokenSource(TimeSpan.FromSeconds(30));
            var (result, items) = await api.ListAsync(Statuses[_status.SelectedIndex], cts.Token);
            if (result == VisitActionResult.SessionExpired) { AppLanguage.ShowRoot(new MainPage()); return; }
            if (result != VisitActionResult.Success) { Fail(VisitLifecycle.Describe(result)); return; }
            Show(null);
            Render(items);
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

    private void Render(IReadOnlyList<TransferItem> items)
    {
        _rows.Children.Clear();
        if (items.Count == 0) _rows.Children.Add(Ui.Card(Ui.State(Icons.SwapHoriz, Texts.Get("app.transfers.none"))));
        foreach (var t in items)
        {
            var card = new VerticalStackLayout { Spacing = 10 };
            var tone = t.Status switch { "received" => Tone.Success, "cancelled" => Tone.Neutral, _ => Tone.Visit };
            card.Children.Add(Ui.Pair(new HorizontalStackLayout { Children = { Ui.CodeChip(t.Number) } }, Ui.Chip(Texts.Get("app.transfers.status." + t.Status), tone)));
            card.Children.Add(Route(t.FromName, t.ToName));
            card.Children.Add(Ui.Divider());
            foreach (var line in t.Lines)
            {
                var under = $"\u200E{line.ProductCode}\u200E" + (line.Bucket == "damaged" ? $" · {Texts.Get("app.transfers.damaged")}" : "");
                if (line.ReceivedQuantity is { } got && got != line.Quantity) under += " · " + Texts.Get("app.transfers.arrived", ("quantity", Number(got)));
                card.Children.Add(Ui.Pair(
                    new VerticalStackLayout { Children = { new Label { Text = line.ProductName, FontSize = 14 }, new Label { Text = under, FontSize = 12 }.Tint("Muted") } },
                    new Label { Text = $"{Number(line.Quantity)} {UnitText.Label(line.Unit)}", FontSize = 14, FontFamily = "VazirmatnSemibold", VerticalOptions = LayoutOptions.Center }));
            }
            if (!string.IsNullOrEmpty(t.Note)) card.Children.Add(new Label { Text = t.Note, FontSize = 12 }.Tint("Muted"));
            if (!string.IsNullOrEmpty(t.CloseNote)) card.Children.Add(new Label { Text = t.CloseNote, FontSize = 12 }.Tint("Muted"));
            if (t.Status == "sent")
            {
                var receive = new Button { Text = Texts.Get("app.transfers.receive") };
                receive.OnClick(() => Navigation.PushAsync(new ReceiveTransferPage(t)));
                var cancel = Ui.Danger(Texts.Get("app.transfers.cancel"));
                cancel.OnClick(() => CancelAsync(t));
                card.Children.Add(Ui.Pair(receive, cancel));
            }
            _rows.Children.Add(Ui.Card(card, 14));
        }
    }

    // From where to where, one under the other, so two long names fit.
    internal static Grid Route(string from, string to)
    {
        var grid = new Grid { ColumnDefinitions = { new ColumnDefinition(GridLength.Auto), new ColumnDefinition(GridLength.Star) }, RowDefinitions = { new RowDefinition(GridLength.Auto), new RowDefinition(GridLength.Auto) }, ColumnSpacing = 8, RowSpacing = 4 };
        grid.Add(Ui.Icon(Icons.Warehouse, 20));
        grid.Add(new Label { Text = from, FontSize = 14 }.Tint("Muted"), 1);
        grid.Add(Ui.Icon(Icons.ArrowDownward, 20, "Primary"), 0, 1);
        grid.Add(new Label { Text = to, FontSize = 15, FontFamily = "VazirmatnSemibold" }, 1, 1);
        return grid.Named($"{Texts.Get("app.transfers.from")} {from}, {Texts.Get("app.transfers.to")} {to}");
    }

    private async Task CancelAsync(TransferItem t)
    {
        var api = TrackingHost.TransfersApi;
        if (api is null) return;
        var note = await this.WriteAsync(Texts.Get("app.transfers.cancel"), Texts.Get("app.transfers.cancelNote"));
        if (note is null) return;
        using var cts = new CancellationTokenSource(TimeSpan.FromSeconds(20));
        var result = await api.CancelAsync(t.Id, string.IsNullOrWhiteSpace(note) ? null : note.Trim(), cts.Token);
        if (result == VisitActionResult.SessionExpired) { AppLanguage.ShowRoot(new MainPage()); return; }
        if (result != VisitActionResult.Success) { Show(VisitLifecycle.Describe(result)); return; }
        await LoadAsync();
    }

    internal static string Number(decimal value) => value.ToString("0.###", CultureInfo.InvariantCulture);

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

// Confirm what arrived: every line starts with the full quantity; lower a line that came short, then confirm.
public sealed class ReceiveTransferPage : ContentPage
{
    private readonly TransferItem _transfer;
    private readonly ReceiveDraft _draft;
    private readonly Dictionary<int, Entry> _boxes = new();
    private readonly Editor _note = new() { MaxLength = 500, HeightRequest = 70 };
    private readonly Button _confirm = new() { FontSize = 14 };
    private readonly Label _message = new() { IsVisible = false };

    public ReceiveTransferPage(TransferItem transfer)
    {
        _transfer = transfer;
        _draft = new ReceiveDraft(transfer.Lines);
        FlowDirection = AppLanguage.Direction;
        Title = Texts.Get("app.transfers.receiveTitle", ("number", transfer.Number));
        var rows = new VerticalStackLayout { Spacing = 12, Padding = 16 };
        rows.Children.Add(TransfersPage.Route(transfer.FromName, transfer.ToName));
        foreach (var line in transfer.Lines)
        {
            var box = new Entry { Keyboard = Keyboard.Numeric, WidthRequest = 90, Text = TransfersPage.Number(line.Quantity), HorizontalTextAlignment = TextAlignment.Center };
            box.TextChanged += (_, _) => Check();
            _boxes[line.LineNo] = box;
            box.Named(line.ProductName);
            var title = new Label { Text = line.ProductName, FontFamily = "VazirmatnSemibold", FontSize = 15 };
            var sent = new Label { Text = $"\u200E{line.ProductCode}\u200E · " + Texts.Get("app.transfers.sentQty", ("quantity", TransfersPage.Number(line.Quantity)), ("unit", UnitText.Label(line.Unit))) + (line.Bucket == "damaged" ? $" ({Texts.Get("app.transfers.damaged")})" : ""), FontSize = 12 }.Tint("Muted");
            rows.Children.Add(Ui.Card(Ui.Pair(new VerticalStackLayout { Spacing = 2, VerticalOptions = LayoutOptions.Center, Children = { title, sent } }, new FieldFrame(box)), 14));
        }
        _confirm.Text = Texts.Get("app.transfers.confirm");
        _confirm.Clicked += async (_, _) => await ConfirmAsync();
        rows.Children.Add(new CaptionedField("app.transfers.note", _note));
        rows.Children.Add(_message);
        rows.Children.Add(_confirm);
        Content = new ScrollView { Content = rows };
    }

    private bool Check()
    {
        var ok = true;
        foreach (var (lineNo, box) in _boxes) ok &= _draft.Set(lineNo, box.Text);
        _message.Text = ok ? null : Texts.Get("app.transfers.invalidArrived");
        _message.IsVisible = !ok;
        _confirm.IsEnabled = ok;
        return ok;
    }

    private async Task ConfirmAsync()
    {
        var api = TrackingHost.TransfersApi;
        if (api is null || !Check()) return;
        _confirm.IsEnabled = false;
        try
        {
            using var cts = new CancellationTokenSource(TimeSpan.FromSeconds(20));
            var result = await api.ReceiveAsync(_transfer.Id, _draft.Lines(), string.IsNullOrWhiteSpace(_note.Text) ? null : _note.Text.Trim(), cts.Token);
            if (result == VisitActionResult.SessionExpired) { AppLanguage.ShowRoot(new MainPage()); return; }
            if (result != VisitActionResult.Success) { _message.Text = VisitLifecycle.Describe(result); _message.IsVisible = true; return; }
            await this.TellAsync(Texts.Get("app.transfers.title"), Texts.Get("app.transfers.received", ("number", _transfer.Number)), Icons.CheckCircle);
            await Navigation.PopAsync();
        }
        catch (OperationCanceledException)
        {
            _message.Text = Texts.Get("app.timeout");
            _message.IsVisible = true;
        }
        finally
        {
            _confirm.IsEnabled = true;
        }
    }
}

// Send goods to another warehouse: the sender (one of the user's warehouses), the receiver, then the quantity of every product (sellable and damaged apart), never more than the sender holds.
public sealed class NewTransferPage : ContentPage
{
    private readonly TransferDraft _draft = new(Guid.NewGuid());
    private readonly ChoiceField _from = new(Texts.Get("app.transfers.from"));
    private readonly ChoiceField _to = new(Texts.Get("app.transfers.to"));
    private readonly SearchRow _search = new(Texts.Get("app.products.search"));
    private readonly VerticalStackLayout _rows = new() { Spacing = 12 };
    private readonly Editor _note = new() { MaxLength = 500, HeightRequest = 70 };
    private readonly Button _send = new() { FontSize = 14, IsEnabled = false };
    private readonly ActivityIndicator _spinner = new() { IsVisible = false };
    private readonly Label _message = new() { IsVisible = false };
    private IReadOnlyList<WarehouseStockItem> _stock = Array.Empty<WarehouseStockItem>();
    private List<(Guid Id, string Name)> _mine = new();
    private List<TransferWarehouse> _destinations = new();
    private List<TransferWarehouse> _targets = new();

    public NewTransferPage()
    {
        FlowDirection = AppLanguage.Direction;
        Title = Texts.Get("app.transfers.new");
        _send.Text = Texts.Get("app.transfers.send");
        // The first row of both lists is the name of the field, so the warehouses start at 1.
        _from.Items = [Texts.Get("app.transfers.from")];
        _to.Items = [Texts.Get("app.transfers.to")];
        _from.SelectedIndexChanged += (_, _) => OnFromChanged();
        _to.SelectedIndexChanged += (_, _) =>
        {
            _draft.ToWarehouseId = _to.SelectedIndex > 0 && _to.SelectedIndex <= _targets.Count ? _targets[_to.SelectedIndex - 1].Id : null;
            Refresh();
        };
        _search.Field.TextChanged += (_, _) => Render();
        _search.AddButton(Icons.BarcodeScanner, Texts.Get("app.scan.button")).Clicked += async (_, _) => await QrScanPage.ScanProductAsync(this, code =>
        {
            _search.Field.Text = code;
            var found = _stock.Any(s => s.WarehouseId == _draft.FromWarehouseId && _draft.Products.Contains(s.ProductId) && Barcodes.Matches(s.Barcode, code));
            Show(found ? null : Texts.Get("app.scan.unknown", ("code", code)));
        });
        _send.Clicked += async (_, _) => await SendAsync();
        Content = new ScrollView { Content = new VerticalStackLayout { Padding = 16, Spacing = 12, Children = { new CaptionedField("app.transfers.from", _from), new CaptionedField("app.transfers.to", _to), _search, _spinner, _rows, new CaptionedField("app.transfers.note", _note), _message, _send } } };
    }

    protected override async void OnAppearing()
    {
        base.OnAppearing();
        if (_stock.Count == 0) await LoadAsync();
    }

    private async Task LoadAsync()
    {
        var warehouseApi = TrackingHost.WarehouseApi;
        var api = TrackingHost.TransfersApi;
        if (warehouseApi is null || api is null) { AppLanguage.ShowRoot(new MainPage()); return; }
        _spinner.IsVisible = _spinner.IsRunning = true;
        try
        {
            using var cts = new CancellationTokenSource(TimeSpan.FromSeconds(30));
            var (stockResult, stock) = await warehouseApi.GetStockAsync(cts.Token);
            var (destResult, destinations) = await api.ListWarehousesAsync(cts.Token);
            var failed = stockResult != VisitActionResult.Success ? stockResult : destResult;
            if (failed == VisitActionResult.SessionExpired) { AppLanguage.ShowRoot(new MainPage()); return; }
            if (failed != VisitActionResult.Success) { Show(VisitLifecycle.Describe(failed)); return; }
            _stock = stock;
            _destinations = destinations.ToList();
            _mine = stock.GroupBy(i => i.WarehouseId).Select(g => (g.Key, g.First().WarehouseName)).ToList();
            _from.Items = new[] { Texts.Get("app.transfers.from") }.Concat(_mine.Select(w => w.Name)).ToList();
            if (_mine.Count == 0) Show(Texts.Get("app.stock.none"));
            else if (_mine.Count == 1)
            {
                _from.SelectedIndex = 1;
                OnFromChanged();
            }
        }
        catch (OperationCanceledException)
        {
            Show(Texts.Get("app.timeout"));
        }
        finally
        {
            _spinner.IsVisible = _spinner.IsRunning = false;
        }
    }

    private void OnFromChanged()
    {
        if (_from.SelectedIndex <= 0 || _from.SelectedIndex > _mine.Count) return;
        var from = _mine[_from.SelectedIndex - 1].Id;
        _draft.SetFrom(from, _stock);
        _targets = _destinations.Where(w => w.Id != from).ToList();
        _to.Items = new[] { Texts.Get("app.transfers.to") }.Concat(_targets.Select(w => $"{w.Code} · {w.Name}" + (string.IsNullOrEmpty(w.CityName) ? "" : $" ({w.CityName})"))).ToList();
        _to.SelectedIndex = 0;
        _draft.ToWarehouseId = null;
        Render();
        Refresh();
    }

    private void Render()
    {
        _rows.Children.Clear();
        var text = (_search.Field.Text ?? "").Trim();
        foreach (var product in _draft.Products)
        {
            var item = _stock.First(s => s.WarehouseId == _draft.FromWarehouseId && s.ProductId == product);
            if (text.Length > 0 && !item.ProductCode.Contains(text, StringComparison.OrdinalIgnoreCase) && !item.ProductName.Contains(text, StringComparison.OrdinalIgnoreCase) && !Barcodes.Matches(item.Barcode, text)) continue;
            var row = new VerticalStackLayout { Spacing = 8 };
            row.Children.Add(Ui.Pair(new Label { Text = item.ProductName, FontFamily = "VazirmatnSemibold", FontSize = 15 }, Ui.CodeChip(item.ProductCode)));
            foreach (var bucket in new[] { "sellable", "damaged" })
            {
                var available = _draft.Available(product, bucket);
                if (available <= 0) continue;
                var box = new Entry { Keyboard = Keyboard.Numeric, WidthRequest = 90, Placeholder = "0", HorizontalTextAlignment = TextAlignment.Center };
                var current = _draft.Quantity(product, bucket);
                if (current > 0) box.Text = TransfersPage.Number(current);
                box.TextChanged += (_, _) =>
                {
                    var ok = _draft.Set(product, bucket, box.Text);
                    box.Tint(Entry.TextColorProperty, ok ? "OnSurface" : "ErrorText");
                    Refresh();
                };
                var label = Texts.Get(bucket == "damaged" ? "app.transfers.damagedOf" : "app.transfers.sellableOf", ("quantity", TransfersPage.Number(available)), ("unit", UnitText.Label(item.Unit)));
                box.Named($"{item.ProductName}, {label}");
                row.Children.Add(Ui.Pair(new Label { Text = label, FontSize = 13, VerticalOptions = LayoutOptions.Center }.Tint("Muted"), new FieldFrame(box)));
            }
            _rows.Children.Add(Ui.Card(row, 14));
        }
    }

    private void Refresh() => _send.IsEnabled = _draft.CanSend;

    private async Task SendAsync()
    {
        var api = TrackingHost.TransfersApi;
        if (api is null || !_draft.CanSend) return;
        _send.IsEnabled = false;
        try
        {
            using var cts = new CancellationTokenSource(TimeSpan.FromSeconds(30));
            // The same reference for every try of this form: a lost answer never sends the goods twice.
            var (result, number) = await api.CreateAsync(_draft.FromWarehouseId!.Value, _draft.ToWarehouseId!.Value, _draft.ClientRef, string.IsNullOrWhiteSpace(_note.Text) ? null : _note.Text.Trim(), _draft.Lines(), cts.Token);
            if (result == VisitActionResult.SessionExpired) { AppLanguage.ShowRoot(new MainPage()); return; }
            if (result != VisitActionResult.Success) { Show(result == VisitActionResult.Conflict ? Texts.Get("app.transfers.tooMuch") : VisitLifecycle.Describe(result)); return; }
            await this.TellAsync(Texts.Get("app.transfers.title"), Texts.Get("app.transfers.sent", ("number", number ?? "")), Icons.CheckCircle);
            await Navigation.PopAsync();
        }
        catch (OperationCanceledException)
        {
            Show(Texts.Get("app.timeout"));
        }
        finally
        {
            Refresh();
        }
    }

    private void Show(string? text)
    {
        _message.Text = text;
        _message.IsVisible = !string.IsNullOrEmpty(text);
    }
}
