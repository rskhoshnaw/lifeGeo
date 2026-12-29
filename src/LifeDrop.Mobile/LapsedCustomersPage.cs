using LifeDrop.Mobile.Appearance;
using LifeDrop.Mobile.Localization;
using LifeDrop.Mobile.Visits;

namespace LifeDrop.Mobile;

// Customers who have not ordered for a while (plan step 5.88): the days to look back (30, 60, 90 or 180), then the customers the user may see, longest wait first. A tap opens the customer,
// where the order button is. Read only and online only; the server limits the answer to the user's own customers. The logic is on the server (tested).
public sealed class LapsedCustomersPage : ContentPage
{
    private static readonly int[] Days = [30, 60, 90, 180];
    private readonly ChoiceChips _days;
    private int _run;   // a newer choice of days makes an older answer void
    private readonly VerticalStackLayout _list = new() { Spacing = 8 };
    private readonly ActivityIndicator _spinner = new() { IsVisible = false };
    private readonly Label _message = new() { IsVisible = false };
    private bool _loaded;

    public LapsedCustomersPage()
    {
        FlowDirection = AppLanguage.Direction;
        Title = Texts.Get("app.lapsed.title");
        _days = new ChoiceChips(Days.Select(d => d.ToString()).ToList(), () => _ = LoadAsync(), wrap: true);
        Content = new ScrollView
        {
            Content = new VerticalStackLayout
            {
                Padding = 16,
                Spacing = 12,
                Children = { new Label { Text = Texts.Get("app.lapsed.note"), FontSize = 12 }.Tint("Muted"), Ui.Section(Texts.Get("app.lapsed.days")), _days, _spinner, _message, _list }
            }
        };
    }

    protected override async void OnAppearing()
    {
        base.OnAppearing();
        if (_loaded) return;
        _loaded = true;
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
        var days = Days[Math.Clamp(_days.SelectedIndex, 0, Days.Length - 1)];
        var run = ++_run;
        _list.Children.Clear();
        _message.IsVisible = false;
        _spinner.IsVisible = _spinner.IsRunning = true;
        try
        {
            using var cts = new CancellationTokenSource(TimeSpan.FromSeconds(20));
            var (result, items) = await api.GetLapsedCustomersAsync(days, cts.Token);
            if (run != _run) return;
            if (result == VisitActionResult.SessionExpired)
            {
                AppLanguage.ShowRoot(new MainPage());
                return;
            }
            if (result != VisitActionResult.Success)
            {
                Show(Texts.Get("app.lapsed.loadFailed"));
                return;
            }
            if (items.Count == 0)
            {
                Show(Texts.Get("app.lapsed.none"));
                return;
            }
            foreach (var item in items) _list.Children.Add(Row(item));
        }
        catch (OperationCanceledException)
        {
            if (run == _run) Show(Texts.Get("app.timeout"));
        }
        finally
        {
            if (run == _run) _spinner.IsVisible = _spinner.IsRunning = false;
        }
    }

    private View Row(LapsedCustomerItem item)
    {
        var since = item.LastOrderAt is { } last
            ? Texts.Get("app.lapsed.since", ("days", item.DaysSince.ToString()), ("date", last.ToOffset(TimeSpan.FromHours(3)).ToString("yyyy-MM-dd", System.Globalization.CultureInfo.InvariantCulture)))
            : Texts.Get("app.lapsed.never", ("days", item.DaysSince.ToString()));
        var top = new Grid { ColumnDefinitions = { new ColumnDefinition(GridLength.Star), new ColumnDefinition(GridLength.Auto) }, ColumnSpacing = 12 };
        top.Add(new Label { Text = item.Name, FontSize = 15, FontFamily = "VazirmatnSemibold" });
        top.Add(Ui.CodeChip(item.Code), 1);
        var stack = new VerticalStackLayout
        {
            Spacing = 4,
            Children =
            {
                top,
                new Label { Text = string.Join(" · ", new[] { item.City, item.OwnerEmail }.Where(x => !string.IsNullOrWhiteSpace(x))), FontSize = 12 }.Tint("Muted"),
                new Label { Text = since, FontSize = 13 }.Tint("WarningText")
            }
        };
        return Ui.Card(stack, Ui.Large).Named($"{item.Code} {item.Name}, {since}").OnTap(() => Navigation.PushAsync(new CustomerPage(item.Id, item.Name)));
    }

    private void Show(string text)
    {
        _message.Text = text;
        _message.IsVisible = true;
    }
}
