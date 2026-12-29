using LifeDrop.Mobile.Appearance;
using LifeDrop.Mobile.Localization;
using LifeDrop.Mobile.Visits;

namespace LifeDrop.Mobile;

// The payments the user recorded (plan step 2.5) and whether the finance manager has confirmed that the money arrived. Online only.
public sealed class MyPaymentsPage : ContentPage
{
    private readonly CollectionView _list = new() { SelectionMode = SelectionMode.None };
    private readonly ActivityIndicator _spinner = new() { IsVisible = false };
    private readonly Label _message = new() { IsVisible = false };

    public MyPaymentsPage()
    {
        FlowDirection = AppLanguage.Direction;
        Title = Texts.Get("app.payment.list.title");
        _list.ItemTemplate = new DataTemplate(() =>
        {
            var host = new ContentView { Padding = new Thickness(0, 0, 0, 8) };
            host.BindingContextChanged += (_, _) => host.Content = host.BindingContext is Row row ? Card(row.Payment) : null;
            return host;
        });
        var grid = new Grid { RowDefinitions = { new RowDefinition(GridLength.Auto), new RowDefinition(GridLength.Star) }, Padding = 12, RowSpacing = 8 };
        grid.Add(new VerticalStackLayout { Spacing = 8, Children = { _spinner, _message } }, 0, 0);
        grid.Add(_list, 0, 1);
        Content = grid;
    }

    private sealed record Row(PaymentSummary Payment);

    private View Card(PaymentSummary p)
    {
        var top = new Grid { ColumnDefinitions = { new ColumnDefinition(GridLength.Star), new ColumnDefinition(GridLength.Auto) }, ColumnSpacing = 12 };
        top.Add(new Label { Text = p.CustomerName, FontSize = 15, FontFamily = "VazirmatnSemibold" });
        top.Add(Ui.CodeChip(p.Number), 1);
        var card = new VerticalStackLayout
        {
            Spacing = 6,
            Children =
            {
                top,
                new Label { Text = $"{p.Amount.ToString("N0", System.Globalization.CultureInfo.InvariantCulture)} {p.Currency}", FontSize = 18, FontFamily = "VazirmatnSemibold" },
                new Label { Text = $"{Texts.Get("app.payment.method." + p.Method)} · {p.CreatedAt.ToLocalTime():yyyy-MM-dd HH:mm}", FontSize = 12 }.Tint("Muted"),
                Ui.Chip(Texts.Get("app.payment.status." + p.Status), StatusTones.ForPayment(p.Status))
            }
        };
        if (CheckQrPage.Available) card.Children.Add(Ui.Secondary(Texts.Get("web.paper.qr")).OnClick(() => Navigation.PushAsync(new CheckQrPage("payment", p.Id))));
        return Ui.Card(card, Ui.Large);
    }

    protected override async void OnAppearing()
    {
        base.OnAppearing();
        var api = TrackingHost.PaymentsApi;
        if (api is null)
        {
            AppLanguage.ShowRoot(new MainPage());
            return;
        }
        _spinner.IsVisible = _spinner.IsRunning = true;
        VisitActionResult result;
        IReadOnlyList<PaymentSummary> payments;
        try
        {
            using var cts = new CancellationTokenSource(TimeSpan.FromSeconds(30));
            (result, payments) = await api.GetMineAsync(cts.Token);
        }
        catch (OperationCanceledException)
        {
            (result, payments) = (VisitActionResult.NetworkError, Array.Empty<PaymentSummary>());
        }
        _spinner.IsVisible = _spinner.IsRunning = false;
        if (result != VisitActionResult.Success)
        {
            Show(VisitLifecycle.Describe(result));
            if (result == VisitActionResult.SessionExpired) AppLanguage.ShowRoot(new MainPage());
            return;
        }
        _list.ItemsSource = payments.Select(p => new Row(p)).ToList();
        Show(payments.Count == 0 ? Texts.Get("app.payment.none") : null);
    }

    private void Show(string? text)
    {
        _message.Text = text;
        _message.IsVisible = !string.IsNullOrEmpty(text);
    }
}
