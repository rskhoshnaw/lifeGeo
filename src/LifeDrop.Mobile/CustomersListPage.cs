using LifeDrop.Mobile.Appearance;
using LifeDrop.Mobile.Localization;
using LifeDrop.Mobile.Visits;

namespace LifeDrop.Mobile;

// "My customers" (plan steps 4.15, 5.2 and 5.28): every customer the user may see, oldest first, 50 at a time ("Show more"), narrowed by name, code or phone, type, city and
// neighbourhood, cooperates, with or without a position, class and the day they were added. Each row shows when the customer was added and whether it still has no position.
// A tap opens the customer's page, where the order, payment, sample and follow-up buttons are, and where the position can be set. Online only; the server limits the answer to the user's area.
public sealed class CustomersListPage : ContentPage
{
    private readonly SearchRow _search;
    private readonly ChoiceChips _type;
    private readonly PlacePickerView _places = new() { AllowAdd = false };
    private readonly YesNoView _cooperates = new();
    private readonly YesNoView _hasLocation = new();
    private readonly ChoiceField _class = new(Texts.Get("app.customer.class"));
    private readonly ChoiceField _since = new(Texts.Get("app.customers.addedSince"));
    private readonly ChoiceField _owner = new(Texts.Get("app.customers.owner"));
    private readonly CaptionedField _ownerBox;
    private IReadOnlyList<(Guid Id, string Name)> _owners = Array.Empty<(Guid, string)>();
    private readonly Button _show = new();
    private readonly Button _clear = Ui.Secondary(Texts.Get("web.customers.clearFilters"));
    private readonly Button _more = Ui.Secondary(Texts.Get("app.customers.more"));
    private readonly Label _count = new() { IsVisible = false, FontAttributes = FontAttributes.Bold };
    private readonly VerticalStackLayout _results = new() { Spacing = 10 };
    private readonly ActivityIndicator _spinner = new() { IsVisible = false };
    private readonly Label _message = new() { IsVisible = false };
    private bool _placesLoaded;
    private CustomerListFilter _filter = new();
    private readonly List<CustomerListItem> _items = new();

    // Days back for "added since": today, 7 days, 30 days.
    private static readonly int[] SinceDays = [0, 7, 30];

    public CustomersListPage()
    {
        FlowDirection = AppLanguage.Direction;
        _ownerBox = new CaptionedField("app.customers.owner", _owner) { IsVisible = false };
        Title = Texts.Get("app.customers.title");
        _type = new ChoiceChips(new[] { Texts.Get("app.customers.all") }.Concat(NewCustomerFlow.Types.Select(t => DailyPlan.TypeLabel(t.ToLowerInvariant()))).ToList(), () => _ = LoadAsync(more: false));
        _class.Items = new[] { Texts.Get("app.customers.all") }.Concat(DoctorOptions.Classes).ToList();
        _since.Items = new[] { Texts.Get("app.customers.all"), Texts.Get("app.customers.sinceToday"), Texts.Get("app.customers.sinceWeek"), Texts.Get("app.customers.sinceMonth") };
        _show.Text = Texts.Get("app.customers.apply");
        _show.Clicked += async (_, _) => await LoadAsync(more: false);
        _clear.Clicked += async (_, _) => await ClearAsync();
        _more.IsVisible = false;
        _more.Clicked += async (_, _) => await LoadAsync(more: true);
        if (Tabs.Menu.Allows(Place.NewCustomer))
        {
            ToolbarItems.Add(Ui.HeaderIcon(Icons.PersonAdd, Texts.Get("app.home.newCustomer"), () => Navigation.PushAsync(new NewCustomerPage())));
        }
        var buttons = new Grid { ColumnDefinitions = { new ColumnDefinition(GridLength.Star), new ColumnDefinition(GridLength.Auto) }, ColumnSpacing = 8 };
        buttons.Add(_show);
        buttons.Add(_clear, 1);
        _search = new SearchRow(Texts.Get("app.customers.search"), new VerticalStackLayout
        {
            Spacing = 12,
            Children =
            {
                new Label { Text = Texts.Get("app.customers.place"), FontAttributes = FontAttributes.Bold },
                _places,
                new CaptionedField("app.customer.cooperates", _cooperates),
                new CaptionedField("app.customers.hasLocation", _hasLocation),
                new CaptionedField("app.customer.class", _class),
                new CaptionedField("app.customers.addedSince", _since),
                _ownerBox,
                buttons
            }
        }, FiltersInUse);
        _search.Field.Completed += async (_, _) => await LoadAsync(more: false);
        Content = new ScrollView { Content = new VerticalStackLayout { Padding = 16, Spacing = 12, Children = { _search, _type, _spinner, _message, _count, _results, _more } } };
    }

    // The type is chosen in the row of chips and is not counted here.
    private int FiltersInUse() => new[] { _places.PlaceId is not null, _cooperates.Value is not null, _hasLocation.Value is not null, _class.SelectedIndex > 0, _since.SelectedIndex > 0, _owner.SelectedIndex > 0 }.Count(x => x);

    private async Task ClearAsync()
    {
        _cooperates.Value = _hasLocation.Value = null;
        _class.SelectedIndex = _since.SelectedIndex = _owner.SelectedIndex = 0;
        if (_places.PlaceId is not null && TrackingHost.CustomersApi is { } api)
        {
            using var cts = new CancellationTokenSource(TimeSpan.FromSeconds(20));
            try { await _places.LoadAsync(api, null, cts.Token); }
            catch (OperationCanceledException) { }
        }
        await LoadAsync(more: false);
    }

    protected override async void OnAppearing()
    {
        base.OnAppearing();
        if (_placesLoaded) return;
        var api = TrackingHost.CustomersApi;
        if (api is null) return;
        _placesLoaded = true;
        // The list opens with the first customers of the user's area (all of the company for a manager); no need to press "show" first.
        _ = LoadAsync(more: false);
        try
        {
            using var ownersCts = new CancellationTokenSource(TimeSpan.FromSeconds(15));
            _owners = await api.GetOwnersAsync(ownersCts.Token);
            if (_owners.Count > 0)
            {
                _owner.Items = new[] { Texts.Get("app.customers.all") }.Concat(_owners.Select(o => o.Name)).ToList();
                _ownerBox.IsVisible = true;
            }
        }
        catch (OperationCanceledException)
        {
            // No owner filter then.
        }
        using var cts = new CancellationTokenSource(TimeSpan.FromSeconds(20));
        try
        {
            await _places.LoadAsync(api, null, cts.Token);
        }
        catch (OperationCanceledException)
        {
            // The place lists stay empty; the text search still works.
        }
    }

    // more = false: a new list with the filters as they are now; true: the next page of the same list.
    private async Task LoadAsync(bool more)
    {
        var api = TrackingHost.CustomersApi;
        if (api is null)
        {
            AppLanguage.ShowRoot(new MainPage());
            return;
        }
        if (!more)
        {
            var text = (_search.Field.Text ?? "").Trim();
            if (text.Length == 1)   // the server wants two characters at least
            {
                Show(Texts.Get("app.customers.searchShort"));
                return;
            }
            _filter = new CustomerListFilter(
                text.Length == 0 ? null : text,
                _type.SelectedIndex > 0 ? NewCustomerFlow.Types[_type.SelectedIndex - 1] : null,
                _places.PlaceId,
                _cooperates.Value,
                _hasLocation.Value,
                _class.SelectedIndex > 0 ? DoctorOptions.Classes[_class.SelectedIndex - 1] : null,
                _since.SelectedIndex > 0 ? IraqTime.Today(TimeProvider.System).AddDays(-SinceDays[_since.SelectedIndex - 1]) : null,
                OwnerId: _owner.SelectedIndex > 0 && _owner.SelectedIndex - 1 < _owners.Count ? _owners[_owner.SelectedIndex - 1].Id : null);
            _search.Close();
            _search.Refresh();
            _items.Clear();
            _results.Children.Clear();
        }

        _message.IsVisible = false;
        _more.IsVisible = false;
        _spinner.IsVisible = _spinner.IsRunning = true;
        try
        {
            using var cts = new CancellationTokenSource(TimeSpan.FromSeconds(20));
            var (result, page) = await api.ListCustomersAsync(_filter, more && _items.Count > 0 ? _items[^1] : null, cts.Token);
            if (result == VisitActionResult.SessionExpired)
            {
                AppLanguage.ShowRoot(new MainPage());
                return;
            }
            if (result != VisitActionResult.Success)
            {
                Fail(more, VisitLifecycle.Describe(result));
                return;
            }
            foreach (var item in page)
            {
                _items.Add(item);
                _results.Children.Add(Card(item));
            }
            if (_items.Count == 0) _results.Children.Add(Ui.Card(Ui.Empty(Texts.Get("app.customers.none"))));
            _count.IsVisible = _items.Count > 0;
            _count.Text = Texts.Get("app.customers.count", ("count", _items.Count.ToString(System.Globalization.CultureInfo.InvariantCulture)));
            _more.IsVisible = page.Count == 50;   // a full page: there may be more
        }
        catch (OperationCanceledException)
        {
            Fail(more, Texts.Get("app.timeout"));
        }
        finally
        {
            _spinner.IsVisible = _spinner.IsRunning = false;
        }
    }

    private Border Card(CustomerListItem item)
    {
        var glyph = item.Type.ToLowerInvariant() switch { "pharmacy" => Icons.Medication, "doctor" => Icons.Person, "wholesaler" => Icons.Warehouse, _ => Icons.Storefront };
        var words = new VerticalStackLayout { Spacing = 2, VerticalOptions = LayoutOptions.Center, Children = { new Label { Text = item.Name, FontSize = 16, FontFamily = "VazirmatnSemibold" } } };
        words.Children.Add(new Label { Text = DailyPlan.TypeLabel(item.Type.ToLowerInvariant()) + (string.IsNullOrWhiteSpace(item.OwnerEmail) ? "" : " · " + item.OwnerEmail), FontSize = 13 }.Tint("Muted"));
        var top = new Grid { ColumnDefinitions = { new ColumnDefinition(GridLength.Auto), new ColumnDefinition(GridLength.Star), new ColumnDefinition(GridLength.Auto) }, ColumnSpacing = 12 };
        top.Add(Ui.IconBox(glyph, size: 44));
        top.Add(words, 1);
        top.Add(Ui.CodeChip(item.Code), 2);
        var foot = new Grid { ColumnDefinitions = { new ColumnDefinition(GridLength.Star), new ColumnDefinition(GridLength.Auto), new ColumnDefinition(GridLength.Auto) }, ColumnSpacing = 6 };
        var phone = string.IsNullOrWhiteSpace(item.Phone) ? Added(item) : item.Phone!;
        foot.Add(new HorizontalStackLayout
        {
            Spacing = 6,
            Children = { Ui.Icon(string.IsNullOrWhiteSpace(item.Phone) ? Icons.CalendarMonth : Icons.Call, 18), new Label { Text = phone, FontSize = 13, FlowDirection = FlowDirection.LeftToRight, VerticalOptions = LayoutOptions.Center }.Tint("Muted") },
        });
        foot.Add(item.HasLocation ? new Label { Text = string.IsNullOrWhiteSpace(item.Phone) ? "" : Added(item), FontSize = 12, VerticalOptions = LayoutOptions.Center }.Tint("Muted") : Ui.Chip(Texts.Get("app.customers.noLocationMark"), Tone.Warning), 1);
        foot.Add(Ui.Icon(Icons.Forward, 20), 2);
        return Ui.Card(new VerticalStackLayout { Spacing = 10, Children = { top, Ui.Divider(), foot } }, 14).Named(RowText(item)).OnTap(() => Navigation.PushAsync(new CustomerPage(item.Id, item.Name)));
    }

    // The day in Iraq (UTC+3 all year) the customer was added.
    private static string Added(CustomerListItem item) => item.CreatedAt is { } at ? at.ToOffset(TimeSpan.FromHours(3)).ToString("yyyy-MM-dd", System.Globalization.CultureInfo.InvariantCulture) : "";

    // "D-0001 · Dr. Ali · 0750…" and, below, the day it was added (Iraq is UTC+3 all year) and a note when it has no position yet.
    internal static string RowText(CustomerListItem item)
    {
        var line = $"{item.Code} · {item.Name}" + (string.IsNullOrWhiteSpace(item.Phone) ? "" : $" · {item.Phone}");
        var added = Added(item);
        var detail = string.Join(" · ", new[] { added, item.OwnerEmail ?? "", item.HasLocation ? "" : Texts.Get("app.customers.noLocationMark") }.Where(x => x.Length > 0));
        return detail.Length == 0 ? line : line + "\n" + detail;
    }

    // A new list that failed shows the reason and "try again"; the next page keeps what is already there.
    private void Fail(bool more, string text)
    {
        if (more)
        {
            Show(text);
            _more.IsVisible = true;
            return;
        }
        _count.IsVisible = false;
        _results.Children.Add(Ui.Card(Ui.Failed(text, () => LoadAsync(more: false))));
    }

    private void Show(string text)
    {
        _message.Text = text;
        _message.IsVisible = true;
    }
}
