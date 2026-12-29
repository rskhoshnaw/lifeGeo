using LifeDrop.Mobile.Appearance;
using LifeDrop.Mobile.Localization;
using LifeDrop.Mobile.Visits;

namespace LifeDrop.Mobile;

// The visitor's own targets (plan step 5.5): for a month, every product with its target, what was delivered of the visitor's orders and how far that is. Months go back and up to
// this one. Read only; the managers set the targets in the panel. Online only.
public sealed class MyTargetsPage : ContentPage
{
    private readonly Button _previous = Ui.Secondary("◀");
    private readonly Button _next = Ui.Secondary("▶");
    private readonly Label _monthLabel = new() { FontSize = 18, FontFamily = "VazirmatnSemibold", VerticalOptions = LayoutOptions.Center, HorizontalOptions = LayoutOptions.Center };
    private readonly VerticalStackLayout _list = new() { Spacing = 12 };
    private readonly ActivityIndicator _spinner = new() { IsVisible = false };
    private readonly Label _message = new() { IsVisible = false };
    private DateOnly _month = TargetProgress.FirstOfMonth(IraqTime.Today(TimeProvider.System));
    private bool _loaded;

    public MyTargetsPage()
    {
        FlowDirection = AppLanguage.Direction;
        Title = Texts.Get("app.targets.title");
        _previous.Clicked += async (_, _) => await ShiftAsync(-1);
        _next.Clicked += async (_, _) => await ShiftAsync(1);
        var bar = new Grid { ColumnDefinitions = { new ColumnDefinition(GridLength.Auto), new ColumnDefinition(GridLength.Star), new ColumnDefinition(GridLength.Auto) } };
        bar.Add(_previous);
        bar.Add(_monthLabel, 1);
        bar.Add(_next, 2);
        Content = new ScrollView
        {
            Content = new VerticalStackLayout
            {
                Padding = 16,
                Spacing = 12,
                Children = { Ui.Card(bar), new Label { Text = Texts.Get("app.targets.note"), FontSize = 12 }.Tint("Muted"), _spinner, _message, _list }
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

    private async Task ShiftAsync(int by)
    {
        _month = TargetProgress.Shift(_month, by);
        await LoadAsync();
    }

    private async Task LoadAsync()
    {
        var today = IraqTime.Today(TimeProvider.System);
        _monthLabel.Text = _month.ToString("yyyy-MM", System.Globalization.CultureInfo.InvariantCulture);
        _previous.IsEnabled = TargetProgress.CanGoBack(_month, today);
        _next.IsEnabled = TargetProgress.CanGoNext(_month, today);
        var api = TrackingHost.CustomersApi;
        if (api is null)
        {
            AppLanguage.ShowRoot(new MainPage());
            return;
        }
        _list.Children.Clear();
        _message.IsVisible = false;
        _spinner.IsVisible = _spinner.IsRunning = true;
        try
        {
            using var cts = new CancellationTokenSource(TimeSpan.FromSeconds(20));
            var (result, rows) = await api.GetMyTargetsAsync(TargetProgress.MonthPath(_month), cts.Token);
            if (result == VisitActionResult.SessionExpired)
            {
                AppLanguage.ShowRoot(new MainPage());
                return;
            }
            if (result != VisitActionResult.Success)
            {
                Show(Texts.Get("app.targets.loadFailed"));
                return;
            }
            if (rows.Count == 0) Show(Texts.Get("app.targets.none"));
            foreach (var row in rows.OrderBy(r => r.ProductCode, StringComparer.Ordinal)) _list.Children.Add(Card(row));
            await AddCommissionAsync(cts.Token);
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

    // My own commission of the month (plan step 5.144-13), only for whoever may order; nothing when the server does not answer or no rate counts for him.
    private async Task AddCommissionAsync(CancellationToken cancellationToken)
    {
        var month = _month;
        if (!MyPermissions.Has("orders.create") || TrackingHost.AccountApi is not { } api) return;
        var (accountResult, account) = await api.GetAccountAsync(cancellationToken);
        if (accountResult != VisitActionResult.Success || account is null) return;
        var (result, rows) = await api.GetCommissionsAsync(month, cancellationToken);
        if (result != VisitActionResult.Success || month != _month) return;   // another month was opened meanwhile
        var own = NotificationRules.Own(rows, account.Email);
        if (own.Count == 0) return;
        var stack = new VerticalStackLayout { Spacing = 6, Children = { new Label { Text = Texts.Get("web.commission.title"), FontSize = 15, FontFamily = "VazirmatnSemibold" } } };
        foreach (var row in own)
        {
            stack.Children.Add(new Label { Text = $"{Number(row.Commission)} {row.Currency}", FontSize = 18, FontFamily = "VazirmatnSemibold" });
            stack.Children.Add(new Label { Text = $"{Texts.Get(row.Basis == "collected" ? "web.commission.collected" : "web.commission.sales")}: {Number(row.Base)} {row.Currency} · {Number(row.Percent)}%", FontSize = 13 }.Tint("Muted"));
        }
        _list.Children.Add(Ui.Card(stack, Ui.Large));
    }

    private static string Number(decimal value) => value.ToString("0.###", System.Globalization.CultureInfo.InvariantCulture);

    private static Border Card(MyTargetRow row)
    {
        var stack = new VerticalStackLayout { Spacing = 6 };
        stack.Children.Add(new Label { Text = $"{row.ProductCode} · {row.ProductName}", FontSize = 15, FontFamily = "VazirmatnSemibold" });
        stack.Children.Add(new Label { Text = row.Target is { } target ? Texts.Get("app.targets.target", ("value", Number(target)), ("unit", UnitText.Label(row.Unit))) : Texts.Get("app.targets.noTarget") });
        stack.Children.Add(new Label { Text = Texts.Get("app.targets.delivered", ("value", Number(row.Actual)), ("unit", UnitText.Label(row.Unit))) });
        if (TargetProgress.Percent(row.Target, row.Actual) is { } percent)
        {
            stack.Children.Add(new ProgressBar { Progress = TargetProgress.Fill(row.Target, row.Actual) });
            stack.Children.Add(new Label { Text = $"{percent}%", FontSize = 18, FontFamily = "VazirmatnSemibold" });
        }
        return Ui.Card(stack, Ui.Large);
    }

    private void Show(string text)
    {
        _message.Text = text;
        _message.IsVisible = true;
    }
}
