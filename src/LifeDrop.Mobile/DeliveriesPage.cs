using LifeDrop.Mobile.Appearance;
using LifeDrop.Mobile.Localization;
using LifeDrop.Mobile.Visits;

namespace LifeDrop.Mobile;

// The deliveries assigned to the driver (plan step 2.4): the open ones, or one status. Tap one to work on it. Online only.
public sealed class DeliveriesPage : ContentPage
{
    private static readonly string[] Filters = ["", "delivered", "delivery_failed"];

    private readonly ChoiceChips _filter;
    private readonly CollectionView _list = new() { SelectionMode = SelectionMode.Single };
    private readonly ActivityIndicator _spinner = new() { IsVisible = false };
    private readonly Label _message = new() { IsVisible = false };

    public DeliveriesPage()
    {
        FlowDirection = AppLanguage.Direction;
        Title = Texts.Get("app.delivery.title");
        _filter = new ChoiceChips(Filters.Select(f => f == "" ? Texts.Get("app.delivery.open") : Texts.Get("app.delivery.status." + f)).ToList(), () => _ = LoadAsync(), wrap: true);
        _list.ItemTemplate = new DataTemplate(() =>
        {
            var host = new ContentView { Padding = new Thickness(0, 0, 0, 8) };
            host.BindingContextChanged += (_, _) => host.Content = host.BindingContext is Row row
                ? Ui.WorkCard(null, row.Order.CustomerName, row.Order.Number, "", Ui.When(row.Order.CreatedAt), Texts.Get("app.delivery.status." + row.Order.Status), StatusTones.ForOrder(row.Order.Status))
                : null;
            return host;
        });
        _list.SelectionChanged += async (_, e) =>
        {
            if (e.CurrentSelection.FirstOrDefault() is not Row row) return;
            _list.SelectedItem = null;
            await Navigation.PushAsync(new DeliveryPage(row.Order.Id));
        };
        var grid = new Grid { RowDefinitions = { new RowDefinition(GridLength.Auto), new RowDefinition(GridLength.Star) }, Padding = 12, RowSpacing = 8 };
        grid.Add(new VerticalStackLayout { Spacing = 8, Children = { _filter, _spinner, _message } }, 0, 0);
        grid.Add(_list, 0, 1);
        Content = grid;
    }

    private sealed record Row(DeliverySummary Order);

    protected override async void OnAppearing()
    {
        base.OnAppearing();
        await LoadAsync();   // also after coming back from an order, so the new status shows
    }

    private async Task LoadAsync()
    {
        var api = TrackingHost.DeliveryApi;
        if (api is null)
        {
            AppLanguage.ShowRoot(new MainPage());
            return;
        }
        _spinner.IsVisible = _spinner.IsRunning = true;
        VisitActionResult result;
        IReadOnlyList<DeliverySummary> orders;
        try
        {
            using var cts = new CancellationTokenSource(TimeSpan.FromSeconds(30));
            (result, orders) = await api.GetOrdersAsync(Filters[Math.Max(0, _filter.SelectedIndex)], cts.Token);
        }
        catch (OperationCanceledException)
        {
            (result, orders) = (VisitActionResult.NetworkError, Array.Empty<DeliverySummary>());
        }
        _spinner.IsVisible = _spinner.IsRunning = false;
        if (result != VisitActionResult.Success)
        {
            Show(VisitLifecycle.Describe(result));
            if (result == VisitActionResult.SessionExpired) AppLanguage.ShowRoot(new MainPage());
            return;
        }
        _list.ItemsSource = orders.Select(o => new Row(o)).ToList();
        Show(orders.Count == 0 ? Texts.Get("app.delivery.none") : null);
    }

    private void Show(string? text)
    {
        _message.Text = text;
        _message.IsVisible = !string.IsNullOrEmpty(text);
    }
}
