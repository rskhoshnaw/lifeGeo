using LifeDrop.Mobile.Appearance;
using LifeDrop.Mobile.Localization;
using LifeDrop.Mobile.Visits;

namespace LifeDrop.Mobile;

// What happened with one customer (plan step 5.4), the "history" tab of the customer's page: every visit with its result (status, report outcome and note, the reason of a failed one,
// check-in and check-out time) and the orders with their products. The customer must be inside the user's area; the orders show only to users who may read orders. Online only.
public sealed class CustomerHistoryView : VerticalStackLayout
{
    private readonly Guid _customerId;
    private int _asked;

    public CustomerHistoryView(Guid customerId)
    {
        _customerId = customerId;
        Spacing = 10;
    }

    // Asks the server again each time the tab is opened, so what was just done is in the list.
    public async Task LoadAsync()
    {
        var api = TrackingHost.CustomersApi;
        if (api is null)
        {
            AppLanguage.ShowRoot(new MainPage());
            return;
        }
        var asked = ++_asked;
        Children.Clear();
        Children.Add(new ActivityIndicator { IsRunning = true });
        try
        {
            using var cts = new CancellationTokenSource(TimeSpan.FromSeconds(20));
            var (result, history) = await api.GetCustomerHistoryAsync(_customerId, cts.Token);
            if (asked != _asked) return;
            if (result == VisitActionResult.SessionExpired)
            {
                AppLanguage.ShowRoot(new MainPage());
                return;
            }
            Children.Clear();
            if (result != VisitActionResult.Success || history is null) Children.Add(Ui.Card(Ui.Failed(Texts.Get("app.history.loadFailed"), LoadAsync)));
            else Render(history);
        }
        catch (OperationCanceledException)
        {
            if (asked != _asked) return;
            Children.Clear();
            Children.Add(Ui.Card(Ui.Failed(Texts.Get("app.timeout"), LoadAsync)));
        }
    }

    private static string Time(DateTimeOffset time) => time.ToOffset(TimeSpan.FromHours(3)).ToString("HH:mm", System.Globalization.CultureInfo.InvariantCulture);

    private void Render(CustomerHistoryData history)
    {
        Children.Add(Ui.Section(Texts.Get("app.history.visits")));
        if (history.Visits.Count == 0) Children.Add(Ui.Card(Ui.Empty(Texts.Get("app.history.none"))));
        foreach (var visit in history.Visits)
        {
            var lines = new List<string>();
            // The marks keep the two hours in their order in a right-to-left line.
            if (visit.CheckInAt is { } checkIn) lines.Add("\u200E" + Time(checkIn) + (visit.CheckOutAt is { } checkOut ? $" – {Time(checkOut)}" : "") + "\u200E");
            if (!string.IsNullOrWhiteSpace(visit.Outcome)) lines.Add(Texts.Get("app.outcome." + visit.Outcome));
            if (!string.IsNullOrWhiteSpace(visit.Note)) lines.Add(visit.Note!);
            if (!string.IsNullOrWhiteSpace(visit.Reason)) lines.Add(visit.Reason!);
            if (!string.IsNullOrWhiteSpace(visit.UserEmail)) lines.Add(visit.UserEmail!);
            Children.Add(Entry(Icons.Place, visit.Date, Texts.Get("app.status." + visit.Status), StatusTones.ForVisit(visit.Status), lines));
        }

        Children.Add(Ui.Section(Texts.Get("app.history.orders")));
        if (history.Orders is null) Children.Add(Ui.Card(Ui.Empty(Texts.Get("app.history.ordersHidden"))));
        else if (history.Orders.Count == 0) Children.Add(Ui.Card(Ui.Empty(Texts.Get("app.history.none"))));
        else
        {
            foreach (var order in history.Orders)
            {
                var lines = new List<string> { Ui.When(order.CreatedAt) };
                if (!order.PricesHidden) lines.Add($"{order.Total.ToString("N0", System.Globalization.CultureInfo.InvariantCulture)} {order.Currency}");
                lines.AddRange(order.Lines.Select(l => $"{l.ProductName} × {l.Quantity:0.###}" + (l.DeliveredQuantity is { } delivered && delivered != l.Quantity ? $" ({delivered:0.###})" : "")));
                Children.Add(Entry(Icons.ReceiptLong, order.Number, Texts.Get("app.history.order." + order.Status), StatusTones.ForOrder(order.Status), lines));
            }
        }
    }

    // One event: icon, its day or number, the state, and the lines under them.
    private static Border Entry(string glyph, string title, string status, Tone tone, IReadOnlyList<string> lines)
    {
        var words = new VerticalStackLayout { Spacing = 4, Children = { new Label { Text = title, FontSize = 15, FontFamily = "VazirmatnSemibold" }, Ui.Chip(status, tone) } };
        foreach (var line in lines) words.Children.Add(new Label { Text = line, FontSize = 13 }.Tint("Muted"));
        var row = new Grid { ColumnDefinitions = { new ColumnDefinition(GridLength.Auto), new ColumnDefinition(GridLength.Star) }, ColumnSpacing = 12 };
        var box = Ui.IconBox(glyph, tone);
        box.VerticalOptions = LayoutOptions.Start;
        row.Add(box);
        row.Add(words, 1);
        return Ui.Card(row, 14);
    }
}
