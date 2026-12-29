using LifeDrop.Mobile.Appearance;
using System.Globalization;
using LifeDrop.Mobile.Localization;
using LifeDrop.Mobile.Visits;

namespace LifeDrop.Mobile;

// One delivery (plan step 2.4): where to go, then pick up, leave, deliver (receiver, delivered quantities, a reason for less) or fail (reason). Each
// step sends the phone's position as evidence; if the phone has none the step still goes (the server only records it). The logic is in DeliveryDraft.
public sealed class DeliveryPage : ContentPage
{
    private readonly Guid orderId;
    private readonly VerticalStackLayout _body = new() { Spacing = 12, Padding = 16 };
    private readonly VerticalStackLayout _actions = new() { Spacing = 8 };
    private readonly ActivityIndicator _spinner = new() { IsVisible = false };
    private readonly Label _message = new() { IsVisible = false };
    private DeliveryDraft? _draft;
    private Button? _deliver;
    private bool _signing;   // the signature page is open: coming back from it keeps what was typed here
    private bool _busy;

    public DeliveryPage(Guid orderId)
    {
        this.orderId = orderId;
        FlowDirection = AppLanguage.Direction;
        Title = Texts.Get("app.delivery.title");
        Content = Ui.WithBottomBar(new ScrollView { Content = _body }, _spinner, _message, _actions);
    }

    protected override async void OnAppearing()
    {
        base.OnAppearing();
        if (_signing)
        {
            _signing = false;
            return;
        }
        await LoadAsync();
    }

    private async Task LoadAsync()
    {
        var api = TrackingHost.DeliveryApi;
        if (api is null)
        {
            AppLanguage.ShowRoot(new MainPage());
            return;
        }
        SetBusy(true);
        try
        {
            using var cts = new CancellationTokenSource(TimeSpan.FromSeconds(30));
            var (result, order) = await api.GetOrderAsync(orderId, cts.Token);
            if (result != VisitActionResult.Success || order is null)
            {
                Fail(result);
                return;
            }
            _draft = new DeliveryDraft(order);
        }
        catch (OperationCanceledException)
        {
            Fail(VisitActionResult.NetworkError);
            return;
        }
        finally
        {
            SetBusy(false);
        }
        Render();
    }

    private void Render()
    {
        var order = _draft!.Order;
        _body.Children.Clear();
        _actions.Children.Clear();
        _deliver = null;
        var top = new Grid { ColumnDefinitions = { new ColumnDefinition(GridLength.Star), new ColumnDefinition(GridLength.Auto) }, ColumnSpacing = 12 };
        top.Add(new Label { Text = order.CustomerName, FontSize = 20, FontFamily = "VazirmatnSemibold" });
        top.Add(Ui.CodeChip(order.Number), 1);
        var header = new VerticalStackLayout { Spacing = 6, Children = { top, Ui.Chip(Texts.Get("app.delivery.status." + order.Status), StatusTones.ForOrder(order.Status)) } };
        if (!string.IsNullOrWhiteSpace(order.Address)) header.Children.Add(new Label { Text = order.Address });
        if (!string.IsNullOrWhiteSpace(order.Note)) header.Children.Add(new Label { Text = order.Note, FontSize = 13 }.Tint("Muted"));
        var contact = new FlexLayout { Wrap = Microsoft.Maui.Layouts.FlexWrap.Wrap };
        if (!string.IsNullOrWhiteSpace(order.Phone))
        {
            var call = Ui.Secondary(Texts.Get("app.delivery.call") + " \u200E" + order.Phone + "\u200E");
            call.Margin = new Thickness(0, 0, 8, 4);
            call.Clicked += async (_, _) => await ContactUi.CallAsync(order.Phone);
            contact.Children.Add(call);
        }
        if (order.Latitude is { } lat && order.Longitude is { } lon)
        {
            var navigate = Ui.Secondary(Texts.Get("app.delivery.navigate"));
            navigate.Margin = new Thickness(0, 0, 8, 4);
            navigate.Clicked += async (_, _) => await ContactUi.DirectionsAsync(lat, lon);
            contact.Children.Add(navigate);
        }
        if (CheckQrPage.Available)
        {
            var qr = Ui.Secondary(Texts.Get("web.paper.qr")).OnClick(() => Navigation.PushAsync(new CheckQrPage("delivery", orderId)));
            qr.Margin = new Thickness(0, 0, 8, 4);
            contact.Children.Add(qr);
        }
        if (contact.Children.Count > 0) header.Children.Add(contact);
        _body.Children.Add(Ui.Card(header, Ui.Large));
        if (OrderSteps.DeliveryDone(order.Status) is { } done)
            _body.Children.Add(Ui.Card(Ui.Steps(OrderSteps.Delivery.Select(s => Texts.Get("app.delivery.status." + s)).ToList(), done)));

        var delivering = order.Status == "on_the_way";
        foreach (var line in order.Lines)
        {
            var box = new VerticalStackLayout { Spacing = 6 };
            box.Children.Add(new Label { Text = $"{line.Code} · {line.Name}", FontSize = 14, FontFamily = "VazirmatnSemibold" });
            box.Children.Add(new Label { Text = Texts.Get("app.delivery.prepared", ("quantity", Format(line.Prepared)), ("unit", UnitText.Label(line.Unit))) });
            if (line.Bonus > 0) box.Children.Add(new Label { Text = Texts.Get("app.delivery.bonus", ("quantity", Format(line.Bonus)), ("unit", UnitText.Label(line.Unit))) }.Tint(Tone.Success));   // step 5.103: the free units go with it
            if (delivering)
            {
                var quantity = new Entry { Keyboard = Keyboard.Numeric, Placeholder = Format(line.Prepared) };
                quantity.Named(line.Name);
                var reason = new Entry { Placeholder = Texts.Get("app.delivery.reason"), MaxLength = 300, IsVisible = false };
                quantity.TextChanged += (_, e) =>
                {
                    if (!_draft.SetQuantity(line.LineNo, e.NewTextValue))
                    {
                        var old = _draft.QuantityOf(line.LineNo);
                        quantity.Text = old == line.Prepared ? "" : Format(old);
                    }
                    reason.IsVisible = _draft.IsShort(line.LineNo);
                    UpdateDeliver();
                };
                reason.TextChanged += (_, e) =>
                {
                    _draft.SetReason(line.LineNo, e.NewTextValue);
                    UpdateDeliver();
                };
                box.Children.Add(new FieldFrame(quantity));
                var reasonBox = new FieldFrame(reason) { IsVisible = false };
                reason.PropertyChanged += (_, e) => { if (e.PropertyName == nameof(VisualElement.IsVisible)) reasonBox.IsVisible = reason.IsVisible; };
                box.Children.Add(reasonBox);
            }
            else if (line.Delivered is { } delivered)
            {
                box.Children.Add(new Label { Text = $"{Texts.Get("app.delivery.delivered")}: {Format(delivered)}{(string.IsNullOrWhiteSpace(line.Reason) ? "" : " (" + line.Reason + ")")}" });
            }
            _body.Children.Add(Ui.Card(box, Ui.Large));
        }

        switch (order.Status)
        {
            case "handed_over":
                AddStep(Texts.Get("app.delivery.pickUp"), (api, location) => api.PickUpAsync(orderId, location));
                AddFail();
                break;
            case "picked_up":
                AddStep(Texts.Get("app.delivery.depart"), (api, location) => api.DepartAsync(orderId, location));
                AddFail();
                break;
            case "on_the_way":
                var receiver = new Entry { Placeholder = Texts.Get("app.delivery.receiver"), MaxLength = 100 };
                receiver.TextChanged += (_, e) => { _draft!.ReceiverName = e.NewTextValue; UpdateDeliver(); };
                var note = new Entry { Placeholder = Texts.Get("app.delivery.note"), MaxLength = 500 };
                note.TextChanged += (_, e) => _draft!.Note = e.NewTextValue;
                _body.Children.Add(Ui.Card(new VerticalStackLayout { Spacing = 12, Children = { new CaptionedField("app.delivery.receiver", receiver), new CaptionedField("app.delivery.note", note), SignatureRow() } }, Ui.Large));
                _deliver = new Button { Text = Texts.Get("app.delivery.deliver"), IsEnabled = false };
                _deliver.Clicked += async (_, _) => await RunAsync((api, location) =>
                    api.DeliverAsync(orderId, _draft!.ReceiverName!.Trim(), string.IsNullOrWhiteSpace(_draft.Note) ? null : _draft.Note.Trim(), _draft.Lines, location, signature: _draft.Signature));
                _actions.Children.Add(_deliver);
                AddFail();
                break;
            case "delivered" when !string.IsNullOrWhiteSpace(order.ReceiverName):
                _body.Children.Add(Ui.Card(new Label { Text = order.ReceiverName }, Ui.Large));
                break;
            case "delivery_failed" when !string.IsNullOrWhiteSpace(order.FailureReason):
                _body.Children.Add(Ui.Card(new Label { Text = order.FailureReason }.Tint("ErrorText"), Ui.Large));
                break;
        }
        UpdateDeliver();
    }

    // The receiver may sign (plan step 5.144-10); a delivery without a signature goes as before.
    private VerticalStackLayout SignatureRow()
    {
        var taken = Ui.Chip(Texts.Get("app.delivery.signed"), Tone.Success);
        var sign = Ui.Secondary(Texts.Get("app.delivery.signature"));
        var remove = Ui.Danger(Texts.Get("app.delivery.signRemove"));
        var draft = _draft!;
        void Show() => taken.IsVisible = remove.IsVisible = draft.Signature is not null;
        sign.Clicked += async (_, _) =>
        {
            if (_busy) return;
            _signing = true;
            await Navigation.PushAsync(new SignaturePage(png =>
            {
                draft.Signature = Convert.ToBase64String(png);
                Show();
            }));
        };
        remove.Clicked += (_, _) =>
        {
            draft.Signature = null;
            Show();
        };
        Show();
        return new VerticalStackLayout { Spacing = 8, Children = { sign, taken, remove } };
    }

    private void AddStep(string text, Func<IDeliveryApiClient, PhoneLocation?, Task<VisitActionResult>> step)
    {
        var button = new Button { Text = text };
        button.Clicked += async (_, _) => await RunAsync(step);
        _actions.Children.Add(button);
    }

    private void AddFail()
    {
        var button = Ui.Danger(Texts.Get("app.delivery.fail"));
        button.Clicked += async (_, _) =>
        {
            var reason = await this.WriteAsync(Texts.Get("app.delivery.fail"), Texts.Get("app.delivery.failPrompt"), 300);
            if (string.IsNullOrWhiteSpace(reason)) return;
            await RunAsync((api, location) => api.FailAsync(orderId, reason.Trim(), location));
        };
        _actions.Children.Add(button);
    }

    private void UpdateDeliver()
    {
        if (_deliver is null || _draft is null) return;
        _deliver.IsEnabled = !_busy && _draft.CanDeliver;
        if (!_draft.CanDeliver && _draft.Order.Status == "on_the_way" && _draft.Order.Lines.Any(l => _draft.IsShort(l.LineNo))) Show(Texts.Get("app.delivery.needDetails"));
        else if (_message.Text == Texts.Get("app.delivery.needDetails")) Show(null);
    }

    private async Task RunAsync(Func<IDeliveryApiClient, PhoneLocation?, Task<VisitActionResult>> step)
    {
        var api = TrackingHost.DeliveryApi;
        if (api is null || _busy) return;
        SetBusy(true);
        VisitActionResult result;
        try
        {
            // The position is evidence: a fresh fix when the phone has one within a few seconds; otherwise the step goes without it.
            PhoneLocation? location = null;
            try
            {
                using var fixCts = new CancellationTokenSource(TimeSpan.FromSeconds(8));
                location = PhoneLocation.From((await new MauiLocationSource().GetFixAsync(fixCts.Token)).Fix);
            }
            catch (OperationCanceledException)
            {
            }
            using var cts = new CancellationTokenSource(TimeSpan.FromSeconds(30));
            result = await step(api, location);
        }
        catch (OperationCanceledException)
        {
            result = VisitActionResult.NetworkError;
        }
        SetBusy(false);
        if (result == VisitActionResult.Success)
        {
            await LoadAsync();
            Show(Texts.Get("app.delivery.done"));
            return;
        }
        Show(result == VisitActionResult.GpsMocked ? Texts.Get("app.result.GpsMockedDelivery") : VisitLifecycle.Describe(result));
        if (result == VisitActionResult.SessionExpired) AppLanguage.ShowRoot(new MainPage());
        if (result is VisitActionResult.Conflict or VisitActionResult.InvalidState) await LoadAsync();
    }

    private void Fail(VisitActionResult result)
    {
        Show(VisitLifecycle.Describe(result));
        if (result == VisitActionResult.SessionExpired) AppLanguage.ShowRoot(new MainPage());
    }

    private static string Format(decimal value) => value.ToString("0.###", CultureInfo.InvariantCulture);

    private void Show(string? text)
    {
        _message.Text = text;
        _message.IsVisible = !string.IsNullOrEmpty(text);
    }

    private void SetBusy(bool busy)
    {
        _busy = busy;
        _spinner.IsVisible = _spinner.IsRunning = busy;
        if (_deliver is not null)
        {
            if (busy) _deliver.IsEnabled = false;
            else UpdateDeliver();
        }
    }
}
