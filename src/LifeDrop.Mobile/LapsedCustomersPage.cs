using LifeDrop.Mobile.Localization;
using LifeDrop.Mobile.Visits;

namespace LifeDrop.Mobile;

// Customers who have not ordered for a while (plan step 5.88): the days to look back (30, 60, 90 or 180), then the customers the user may see, longest wait first. A tap opens the customer,
// where the order button is. Read only and online only; the server limits the answer to the user's own customers. The logic is on the server (tested).
public sealed class LapsedCustomersPage : ContentPage
{
    private static readonly int[] Days = [30, 60, 90, 180];
    private readonly Picker _days = new() { ItemsSource = Days.Select(d => d.ToString()).ToList(), SelectedIndex = 0 };
    private readonly VerticalStackLayout _list = new() { Spacing = 8 };
    private readonly ActivityIndicator _spinner = new() { IsVisible = false };
    private readonly Label _message = new() { IsVisible = false };
    private bool _loaded;

    public LapsedCustomersPage()
    {
        FlowDirection = AppLanguage.Direction;
        Title = Texts.Get("app.lapsed.title");
        _days.Title = Texts.Get("app.lapsed.days");
        _days.SelectedIndexChanged += async (_, _) => await LoadAsync();
        Content = new ScrollView
        {
            Content = new VerticalStackLayout
            {
                Padding = 16,
                Spacing = 12,
                Children = { new Label { Text = Texts.Get("app.lapsed.note"), FontSize = 12 }, _days, _spinner, _message, _list }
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
        _list.Children.Clear();
        _message.IsVisible = false;
        _spinner.IsVisible = _spinner.IsRunning = true;
        try
        {
            using var cts = new CancellationTokenSource(TimeSpan.FromSeconds(20));
            var (result, items) = await api.GetLapsedCustomersAsync(days, cts.Token);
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
            Show(Texts.Get("app.timeout"));
        }
        finally
        {
            _spinner.IsVisible = _spinner.IsRunning = false;
        }
    }

    private View Row(LapsedCustomerItem item)
    {
        var since = item.LastOrderAt is { } last
            ? Texts.Get("app.lapsed.since", ("days", item.DaysSince.ToString()), ("date", last.ToOffset(TimeSpan.FromHours(3)).ToString("yyyy-MM-dd", System.Globalization.CultureInfo.InvariantCulture)))
            : Texts.Get("app.lapsed.never", ("days", item.DaysSince.ToString()));
        var stack = new VerticalStackLayout
        {
            Spacing = 2,
            Children =
            {
                new Label { Text = $"{item.Code} · {item.Name}", FontAttributes = FontAttributes.Bold },
                new Label { Text = string.Join(" · ", new[] { item.City, item.OwnerEmail }.Where(x => !string.IsNullOrWhiteSpace(x))), FontSize = 12 },
                new Label { Text = since }
            }
        };
        var border = new Border { Padding = 12, StrokeThickness = 1, Stroke = Colors.Gray, StrokeShape = new Microsoft.Maui.Controls.Shapes.RoundRectangle { CornerRadius = 8 }, Content = stack };
        var tap = new TapGestureRecognizer();
        tap.Tapped += async (_, _) => await Navigation.PushAsync(new CustomerPage(item.Id, item.Name));
        border.GestureRecognizers.Add(tap);
        return border;
    }

    private void Show(string text)
    {
        _message.Text = text;
        _message.IsVisible = true;
    }
}
