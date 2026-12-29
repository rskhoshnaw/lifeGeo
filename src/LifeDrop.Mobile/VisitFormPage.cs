using LifeDrop.Mobile.Localization;
using LifeDrop.Mobile.Offline;
using LifeDrop.Mobile.Visits;

namespace LifeDrop.Mobile;

// The specialised visit form (plan step 2.7): purpose, person met and role, products presented, needs, and the fields of the visit's type
// (doctor, pharmacy or wholesaler). Saved while the visit is in progress. Online only for now. The logic is in VisitDetailsDraft (tested).
public sealed class VisitFormPage : ContentPage
{
    private readonly Guid _visitId;
    private readonly string? _customerName;
    private readonly string _visitType;
    private readonly VisitDetailsDraft _draft;
    private readonly ChoiceChips _purpose;
    private readonly ChoiceChips _currency;
    private readonly CollectionView _products = new() { SelectionMode = SelectionMode.Multiple, HeightRequest = 240 };
    private readonly Button _save = new() { IsEnabled = false };
    private readonly ActivityIndicator _spinner = new() { IsVisible = false };
    private readonly Label _message = new() { IsVisible = false };
    private IReadOnlyList<SampleProduct> _list = Array.Empty<SampleProduct>();
    private bool _busy;
    private bool _loaded;

    public VisitFormPage(Guid visitId, string? customerName, string visitType)
    {
        _visitId = visitId;
        _customerName = customerName;
        _visitType = visitType;
        _draft = new VisitDetailsDraft(visitType);
        FlowDirection = AppLanguage.Direction;
        Title = Texts.Get("app.form.title");
        // Nothing is chosen at first.
        _purpose = new ChoiceChips(VisitDetailsDraft.Purposes.Select(p => Texts.Get("app.form.purpose." + p)).ToList(), () =>
        {
            _draft.Purpose = VisitDetailsDraft.Purposes[_purpose!.SelectedIndex];
            Refresh();
        }, wrap: true);
        _purpose.Select(-1);
        _currency = new ChoiceChips(VisitDetailsDraft.Currencies.ToList(), () => _draft.Currency = VisitDetailsDraft.Currencies[Math.Max(0, _currency!.SelectedIndex)], wrap: true);
        _products.ItemTemplate = new DataTemplate(() =>
        {
            var label = new Label { FontSize = 14, VerticalOptions = LayoutOptions.Center };
            label.SetBinding(Label.TextProperty, ".");
            var card = new Border { Content = label, Padding = new Thickness(12, 10), MinimumHeightRequest = 48 }.Styled("SelectableCard");
            card.Margin = new Thickness(0, 0, 0, 8);
            return card;
        });
        _products.SelectionChanged += (_, _) =>
        {
            _draft.ProductIds.Clear();
            foreach (var item in _products.SelectedItems.OfType<string>())
            {
                var product = _list.FirstOrDefault(p => $"{p.Code} · {p.Name}" == item);
                if (product is not null) _draft.ProductIds.Add(product.Id);
            }
            Refresh();
        };
        _save.Text = Texts.Get("app.form.save");
        _save.Clicked += async (_, _) => await SaveAsync();

        View Field(string key, Action<string?> set, Keyboard? keyboard = null, int max = 100)
        {
            var entry = new Entry { Placeholder = Texts.Get(key), MaxLength = max, Keyboard = keyboard ?? Keyboard.Default };
            entry.TextChanged += (_, e) => { set(e.NewTextValue); Refresh(); };
            return new CaptionedField(key, entry);
        }

        var layout = new VerticalStackLayout
        {
            Padding = 16,
            Spacing = 12,
            Children =
            {
                Ui.Card(new Label { Text = customerName ?? "", FontSize = 18, FontFamily = "VazirmatnSemibold" }, Ui.Large),
                Ui.Group(Texts.Get("app.form.purpose"), _purpose, Field("app.form.personMet", v => _draft.PersonMet = v), Field("app.form.personRole", v => _draft.PersonRole = v)),
                Ui.Group(Texts.Get("app.form.products"), _products, Field("app.form.needs", v => _draft.Needs = v, max: 1000))
            }
        };
        // The fields of the visit's type.
        var typed = new List<View>();
        if (_draft.IsDoctor && Texts.Profile != "food")   // medical details do not apply to a food distributor
        {
            typed.Add(Field("app.form.specialty", v => _draft.Specialty = v));
            typed.Add(Field("app.form.dailyPatients", v => _draft.DailyPatientsText = v, Keyboard.Numeric));
        }
        if (_draft.IsPharmacy)
        {
            typed.Add(_currency);
            typed.Add(Field("app.form.monthlySales", v => _draft.MonthlySalesText = v, Keyboard.Numeric));
            typed.Add(Field("app.form.competitors", v => _draft.Competitors = v, max: 500));
        }
        if (_draft.IsWholesaler)
        {
            typed.Add(_currency);
            typed.Add(Field("app.form.monthlyVolume", v => _draft.MonthlyVolumeText = v, Keyboard.Numeric));
            typed.Add(Field("app.form.paymentTerms", v => _draft.PaymentTerms = v, max: 500));
        }
        typed.Add(Field("app.form.note", v => _draft.Note = v, max: 1000));
        layout.Children.Add(Ui.Card(Stack(typed), Ui.Large));
        Content = Ui.WithBottomBar(new ScrollView { Content = layout }, _spinner, _message, _save);
    }

    private static VerticalStackLayout Stack(IEnumerable<View> views)
    {
        var stack = new VerticalStackLayout { Spacing = 12 };
        foreach (var view in views) stack.Children.Add(view);
        return stack;
    }

    protected override async void OnAppearing()
    {
        base.OnAppearing();
        if (_loaded) return;
        var api = TrackingHost.SamplesApi;   // the same catalogue list as the samples
        if (api is null) return;
        try
        {
            using var cts = new CancellationTokenSource(TimeSpan.FromSeconds(20));
            var (result, products) = await api.GetProductsAsync(cts.Token);
            if (result != VisitActionResult.Success) return;
            _list = products;
            _products.ItemsSource = products.Select(p => $"{p.Code} · {p.Name}").ToList();
            _loaded = true;
        }
        catch (OperationCanceledException)
        {
            // The form can still be saved without products.
        }
    }

    private void Refresh() => _save.IsEnabled = !_busy && _draft.CanSave;

    private void Show(string? text)
    {
        _message.Text = text;
        _message.IsVisible = !string.IsNullOrEmpty(text);
    }

    private async Task SaveAsync()
    {
        var api = TrackingHost.VisitDetailsApi;
        if (api is null || _busy) return;
        _busy = true;
        _spinner.IsVisible = _spinner.IsRunning = true;
        Refresh();
        Show(null);
        VisitActionResult result;
        try
        {
            using var cts = new CancellationTokenSource(TimeSpan.FromSeconds(30));
            result = await api.SaveAsync(_visitId, _draft, cts.Token);
        }
        catch (OperationCanceledException)
        {
            result = VisitActionResult.NetworkError;
        }
        _busy = false;
        _spinner.IsVisible = _spinner.IsRunning = false;
        // No internet: kept on the phone; it is sent after the steps of its visit (plan step 2.13).
        if (result == VisitActionResult.NetworkError && TrackingHost.WorkQueue is { } queue)
        {
            queue.Enqueue(WorkKind.VisitForm, $"{Texts.Get("app.form.title")}: {_customerName}",
                new VisitFormPayload(_visitId, _visitType, _draft.Purpose, _draft.PersonMet, _draft.PersonRole, _draft.Needs, _draft.ProductIds.ToList(), _draft.Specialty, _draft.DailyPatientsText,
                    _draft.MonthlySalesText, _draft.Competitors, _draft.MonthlyVolumeText, _draft.PaymentTerms, _draft.Currency, _draft.Note), _visitId);
            Show(Texts.Get("app.offline.saved"));
            Refresh();
            return;
        }
        Show(result == VisitActionResult.Success ? Texts.Get("app.form.saved") : VisitLifecycle.Describe(result));
        if (result == VisitActionResult.SessionExpired) AppLanguage.ShowRoot(new MainPage());
        Refresh();
    }
}
