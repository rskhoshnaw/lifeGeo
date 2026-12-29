using System.Globalization;
using LifeDrop.Mobile.Appearance;
using LifeDrop.Mobile.Localization;
using LifeDrop.Mobile.Visits;

namespace LifeDrop.Mobile;

// My messages (plan step 5.144-13), the same list as in the web panel, newest first. A tap marks one read; "choose" says which kinds also come to the phone and Telegram.
public sealed class NotificationsPage : ContentPage
{
    private readonly VerticalStackLayout _list = new() { Spacing = 12 };
    private readonly Button _readAll = Ui.Secondary("");
    private readonly ActivityIndicator _spinner = new() { IsVisible = false };
    private readonly Label _message = new() { IsVisible = false };

    public NotificationsPage()
    {
        FlowDirection = AppLanguage.Direction;
        Title = Texts.Get("web.notifications.title");
        _readAll.Text = Texts.Get("web.notifications.markAllRead");
        _readAll.IsVisible = false;
        _readAll.Clicked += async (_, _) => await MarkAsync(null);
        var choose = Ui.Secondary(Texts.Get("web.notifications.preferences"));
        choose.Clicked += async (_, _) => await Navigation.PushAsync(new NotificationChoicesPage());
        Content = new ScrollView { Content = new VerticalStackLayout { Padding = 16, Spacing = 12, Children = { choose, _readAll, _spinner, _message, _list } } };
    }

    protected override async void OnAppearing()
    {
        base.OnAppearing();
        await LoadAsync();
    }

    private async Task LoadAsync()
    {
        if (TrackingHost.AccountApi is not { } api)
        {
            AppLanguage.ShowRoot(new MainPage());
            return;
        }
        _spinner.IsVisible = _spinner.IsRunning = true;
        _message.IsVisible = false;
        try
        {
            using var cts = new CancellationTokenSource(TimeSpan.FromSeconds(30));
            var (result, items) = await api.GetNotificationsAsync(cts.Token);
            if (result == VisitActionResult.SessionExpired)
            {
                AppLanguage.ShowRoot(new MainPage());
                return;
            }
            if (result != VisitActionResult.Success)
            {
                Show(VisitLifecycle.Describe(result));
                return;
            }
            _list.Children.Clear();
            foreach (var item in items) _list.Children.Add(Card(item));
            _readAll.IsVisible = items.Any(n => n.ReadAt is null);
            if (items.Count == 0) Show(Texts.Get("web.notifications.none"));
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

    private View Card(MyNotification item)
    {
        var (key, args) = NotificationRules.Text(item, Texts.Get("web.notifications.someone"), Texts.Get("web.notifications.aCustomer"));
        var text = Texts.Get(key, args);
        var card = new VerticalStackLayout
        {
            Spacing = 6,
            Children =
            {
                new Label { Text = text, FontSize = 14, FontFamily = item.ReadAt is null ? "VazirmatnSemibold" : "VazirmatnRegular" },
                new Label { Text = item.CreatedAt.ToLocalTime().ToString("yyyy-MM-dd HH:mm", CultureInfo.InvariantCulture), FontSize = 12 }.Tint("Muted"),
            }
        };
        if (item.ReadAt is not null) return Ui.Card(card, Ui.Medium);
        card.Children.Add(Ui.Chip(Texts.Get("web.notifications.isUnread"), Tone.Visit));
        return Ui.Card(card, Ui.Medium).Named($"{text}, {Texts.Get("web.notifications.markRead")}").OnTap(() => MarkAsync(item.Id));
    }

    private async Task MarkAsync(Guid? id)
    {
        if (TrackingHost.AccountApi is not { } api) return;
        VisitActionResult result;
        try
        {
            using var cts = new CancellationTokenSource(TimeSpan.FromSeconds(20));
            result = await api.MarkReadAsync(id, cts.Token);
        }
        catch (OperationCanceledException)
        {
            result = VisitActionResult.NetworkError;
        }
        if (result == VisitActionResult.SessionExpired)
        {
            AppLanguage.ShowRoot(new MainPage());
            return;
        }
        if (result != VisitActionResult.Success)
        {
            Show(VisitLifecycle.Describe(result));
            return;
        }
        await LoadAsync();
    }

    private void Show(string text)
    {
        _message.Text = text;
        _message.IsVisible = true;
    }
}

// Which messages also come to the phone and Telegram; every one stays in the list. One switch for the kinds that belong together.
public sealed class NotificationChoicesPage : ContentPage
{
    private readonly VerticalStackLayout _rows = new() { Spacing = 8 };
    private readonly Label _message = new() { IsVisible = false };
    private IReadOnlyList<string> _muted = Array.Empty<string>();
    private bool _loaded;

    public NotificationChoicesPage()
    {
        FlowDirection = AppLanguage.Direction;
        Title = Texts.Get("web.notifications.preferences");
        Content = new ScrollView
        {
            Content = new VerticalStackLayout
            {
                Padding = 16,
                Spacing = 12,
                Children = { new Label { Text = Texts.Get("web.choices.note"), FontSize = 13 }.Tint("Muted"), _message, _rows, new Label { Text = Texts.Get("web.choices.always"), FontSize = 13 }.Tint("Muted") }
            }
        };
    }

    protected override async void OnAppearing()
    {
        base.OnAppearing();
        if (_loaded) return;
        if (TrackingHost.AccountApi is not { } api)
        {
            AppLanguage.ShowRoot(new MainPage());
            return;
        }
        try
        {
            using var cts = new CancellationTokenSource(TimeSpan.FromSeconds(30));
            var (result, choices) = await api.GetChoicesAsync(cts.Token);
            if (result == VisitActionResult.SessionExpired)
            {
                AppLanguage.ShowRoot(new MainPage());
                return;
            }
            if (result != VisitActionResult.Success || choices is null)
            {
                Show(VisitLifecycle.Describe(result));
                return;
            }
            _loaded = true;
            _muted = choices.Muted;
            foreach (var (textKey, kinds) in NotificationRules.Groups) Add(textKey, kinds);
        }
        catch (OperationCanceledException)
        {
            Show(Texts.Get("app.timeout"));
        }
    }

    private void Add(string textKey, string[] kinds)
    {
        var name = Texts.Get(textKey);
        var on = new Switch { IsToggled = !kinds.All(_muted.Contains), MinimumHeightRequest = 48, VerticalOptions = LayoutOptions.Center }.Named(name);
        var undoing = false;
        on.Toggled += async (_, e) =>
        {
            if (undoing) return;
            var muted = NotificationRules.Muted(_muted, kinds, e.Value);
            _rows.IsEnabled = false;
            var result = VisitActionResult.NetworkError;
            try
            {
                using var cts = new CancellationTokenSource(TimeSpan.FromSeconds(20));
                if (TrackingHost.AccountApi is { } api) result = await api.SetChoicesAsync(muted, cts.Token);
            }
            catch (OperationCanceledException)
            {
                // reported below like no internet
            }
            _rows.IsEnabled = true;
            if (result == VisitActionResult.SessionExpired)
            {
                AppLanguage.ShowRoot(new MainPage());
                return;
            }
            if (result == VisitActionResult.Success)
            {
                _muted = muted;
                _message.IsVisible = false;
                return;
            }
            // Not saved: the switch goes back to what the server has.
            undoing = true;
            on.IsToggled = !e.Value;
            undoing = false;
            Show(VisitLifecycle.Describe(result));
        };
        _rows.Children.Add(Ui.Card(Ui.Pair(new Label { Text = name, FontSize = 14, VerticalOptions = LayoutOptions.Center }, on), Ui.Medium));
    }

    private void Show(string text)
    {
        _message.Text = text;
        _message.IsVisible = true;
    }
}
