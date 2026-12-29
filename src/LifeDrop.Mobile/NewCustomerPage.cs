using LifeDrop.Mobile.Appearance;
using LifeDrop.Mobile.Localization;
using LifeDrop.Mobile.Visits;

namespace LifeDrop.Mobile;

// Registers a customer in the field (plan step 1.23-b): name, type, phone, address, where it is, and the GPS position of
// the place the user stands at. The code is made by the app. Online only. If the customer is created but the details or the
// position could not be saved, the customer's page opens to finish it.
// Two forms (plan step 5.3): a doctor keeps the doctor form; every other type has: type, place name, customer name, mobile, day of the week, hours, cooperates,
// Dealer, city, neighbourhood, address, notes, location. The place name is the customer's name in the lists; the customer name is the contact person.
public sealed class NewCustomerPage : ContentPage
{
    private readonly Entry _name = new() { MaxLength = NewCustomerFlow.MaxNameLength };
    private readonly ChoiceChips _type;
    private IReadOnlyList<string> _types = NewCustomerFlow.Types;
    // Doctor details (plan step 4.27-b): shown only when the type is Doctor.
    private readonly DoctorFieldsView _doctorBox = new() { IsVisible = false };
    private readonly Entry _phone = new() { Keyboard = Keyboard.Telephone, MaxLength = 40 };
    private readonly Label _phoneTaken = new() { FontSize = 13, IsVisible = false };   // who has this number already; a warning only
    private readonly Editor _address = new() { AutoSize = EditorAutoSizeOption.TextChanges, MaxLength = 300, HeightRequest = 80 };
    private readonly Entry _contactName = new() { MaxLength = 100 };
    // Only the form of the other types: day and hours of the visit, cooperates, Dealer.
    private readonly VisitWindowsView _when = new();
    private readonly YesNoView _cooperates = new();
    private readonly YesNoView _dealer = new();
    private readonly Editor _notes = new() { AutoSize = EditorAutoSizeOption.TextChanges, MaxLength = 500, HeightRequest = 80 };
    private readonly PlacePickerView _places = new();
    private readonly Button _locationButton = Ui.Secondary("");
    private readonly Label _locationLabel = new() { FontSize = 13 };
    private readonly Border _locationBox;
    private readonly Button _create = new();
    private readonly ActivityIndicator _spinner = new() { IsVisible = false };
    private readonly Label _message = new() { IsVisible = false };
    private readonly VerticalStackLayout _form = new() { Padding = 16, Spacing = 12 };
    private readonly CaptionedField _typeBox;
    private readonly CaptionedField _nameBox;
    private readonly CaptionedField _contactBox;
    private readonly CaptionedField _phoneBox;
    private readonly CaptionedField _addressBox;
    private readonly CaptionedField _notesBox;
    private readonly CaptionedField _cooperatesBox;
    private readonly CaptionedField _dealerBox;
    private readonly Label _placeTitle = Ui.Section("");
    // The cards of the form: who, visit and cooperation (or the doctor fields), where, the rest of a doctor.
    private readonly VerticalStackLayout[] _groups = [new() { Spacing = 12 }, new() { Spacing = 12 }, new() { Spacing = 12 }, new() { Spacing = 12 }];
    private readonly Border[] _cards;
    private DeviceFix? _fix;
    private bool _placesLoaded;

    public NewCustomerPage()
    {
        FlowDirection = AppLanguage.Direction;
        Title = Texts.Get("app.customer.new");
        _phone.Placeholder = Texts.Get("app.customer.phone");
        _address.Placeholder = Texts.Get("app.customer.address");
        _contactName.Placeholder = Texts.Get("app.customer.contactName");
        _notes.Placeholder = Texts.Get("app.customer.notes");
        _locationButton.Text = Texts.Get("app.customer.useLocation");
        _locationButton.Clicked += async (_, _) => await CaptureLocationAsync();
        _type = new ChoiceChips(TypeLabels(NewCustomerFlow.Types), OnTypeChanged, wrap: true);
        _locationBox = new Border { Padding = 12, StrokeThickness = 0, Content = _locationLabel, IsVisible = false };
        _cards = _groups.Select(g => Ui.Card(g, Ui.Large)).ToArray();
        _create.Text = Texts.Get("app.customer.create");
        _create.Clicked += async (_, _) => await CreateAsync();
        _typeBox = new CaptionedField("app.customer.type", _type);
        _nameBox = new CaptionedField("app.customer.name", _name);
        _contactBox = new CaptionedField("app.customer.contactName", _contactName);
        _phoneBox = new CaptionedField("app.customer.phone", _phone);
        _phoneBox.Children.Add(_phoneTaken.Tint("ErrorText"));
        _phone.TextChanged += (_, _) => _phoneTaken.IsVisible = false;
        _phone.Unfocused += async (_, _) => await CheckPhoneAsync();
        _addressBox = new CaptionedField("app.customer.address", _address);
        _notesBox = new CaptionedField("app.customer.notes", _notes);
        _cooperatesBox = new CaptionedField("app.customer.cooperates", _cooperates);
        _dealerBox = new CaptionedField("app.customer.dealer", _dealer);
        Content = Ui.WithBottomBar(new ScrollView { Content = _form }, _spinner, _message, _create);
        Layout();
    }

    private async Task CheckPhoneAsync()
    {
        var phone = (_phone.Text ?? "").Trim();
        if (phone.Length < 7 || TrackingHost.CustomersApi is not { } api) return;
        try
        {
            using var cts = new CancellationTokenSource(TimeSpan.FromSeconds(10));
            var owners = await api.FindPhoneOwnersAsync(phone, cts.Token);
            if (owners is null || phone != (_phone.Text ?? "").Trim() || (owners.Customers.Count == 0 && owners.Others == 0)) return;
            var names = owners.Customers.Select(c => $"{c.Code} · {c.Name}").ToList();
            if (owners.Others > 0) names.Add(Texts.Get("web.customers.phoneTakenOthers", ("count", owners.Others)));
            _phoneTaken.Text = Texts.Get("web.customers.phoneTaken") + " " + string.Join("، ", names);
            _phoneTaken.IsVisible = true;
        }
        catch (Exception)
        {
            // no warning this time
        }
    }

    // The fields in the order of the chosen type: the doctor form as before, the other types as listed at the top of this class.
    private void Layout()
    {
        var doctor = NewCustomerFlow.IsDoctor(SelectedType);
        _doctorBox.IsVisible = doctor;
        _nameBox.Caption.Text = Texts.Get(doctor ? "app.customer.doctorName" : "app.customer.placeName");
        _name.Placeholder = _nameBox.Caption.Text;
        _contactBox.Caption.Text = Texts.Get(doctor ? "app.customer.contactName" : "app.customer.name");
        _contactName.Placeholder = _contactBox.Caption.Text;
        _placeTitle.Text = Texts.Get(doctor ? "app.customer.place" : "app.customers.place");
        _form.Children.Clear();
        foreach (var group in _groups) group.Children.Clear();
        View[][] order = doctor
            ? [[_typeBox, _nameBox], [_doctorBox], [_phoneBox, _addressBox, _contactBox, _notesBox], [_placeTitle, _places, _locationButton, _locationBox]]
            : [[_typeBox, _nameBox, _contactBox, _phoneBox], [_when, _cooperatesBox, _dealerBox], [_placeTitle, _places, _addressBox, _notesBox], [_locationButton, _locationBox]];
        for (var i = 0; i < order.Length; i++)
        {
            foreach (var view in order[i]) _groups[i].Children.Add(view);
            _form.Children.Add(_cards[i]);
        }
    }

    private static IReadOnlyList<string> TypeLabels(IEnumerable<string> types) => types.Select(t => DailyPlan.TypeLabel(t.ToLowerInvariant())).ToList();

    protected override async void OnAppearing()
    {
        base.OnAppearing();
        if (_placesLoaded) return;
        var api = TrackingHost.CustomersApi;
        if (api is null)
        {
            AppLanguage.ShowRoot(new MainPage());
            return;
        }
        _placesLoaded = true;
        using var cts = new CancellationTokenSource(TimeSpan.FromSeconds(20));
        try
        {
            // Only the types this user may register (a sales rep has no Doctor; a scientific rep only Doctor). If the permissions cannot be read, all types are offered and the server decides.
            var (permissionsResult, permissions) = await api.GetMyPermissionsAsync(cts.Token);
            if (permissionsResult == VisitActionResult.Success)
            {
                _types = NewCustomerFlow.TypesFor(permissions);
                _type.SetItems(TypeLabels(_types));
                OnTypeChanged();
            }
            await _places.LoadAsync(api, null, cts.Token);
        }
        catch (OperationCanceledException)
        {
            Show(Texts.Get("app.timeout"));
        }
    }

    private string SelectedType => _types[Math.Max(0, Math.Min(_type.SelectedIndex, _types.Count - 1))];

    private void OnTypeChanged() => Layout();

    private DoctorDetails? DoctorFromForm() => NewCustomerFlow.IsDoctor(SelectedType) ? _doctorBox.Read() : null;

    private async Task CaptureLocationAsync()
    {
        SetBusy(true);
        try
        {
            var result = await new MauiLocationSource().GetFixAsync();
            _fix = result.Fix;
            _locationLabel.Text = result.Fix is { } fix
                ? Texts.Get("app.customer.locationSet", ("meters", Math.Round(fix.AccuracyMeters).ToString(System.Globalization.CultureInfo.InvariantCulture)))
                : Texts.Get("app.customer.locationFailed");
            var (background, ink) = StatusTones.Container(result.Fix is null ? Tone.Warning : Tone.Success);
            _locationBox.Tint(BackgroundColorProperty, background);
            _locationLabel.Tint(ink);
            _locationBox.IsVisible = true;
        }
        finally
        {
            SetBusy(false);
        }
    }

    private async Task CreateAsync()
    {
        var api = TrackingHost.CustomersApi;
        if (api is null) return;
        var isDoctor = NewCustomerFlow.IsDoctor(SelectedType);
        IReadOnlyList<VisitWindowItem>? windows = null;
        if (!isDoctor)
        {
            var (plan, items) = _when.Read();
            if (plan != VisitWindowPlanResult.Ok)
            {
                Show(Texts.Get(plan == VisitWindowPlanResult.NoDays ? "app.customer.daysNone" : "app.customer.hoursInvalid"));
                return;
            }
            windows = items;
        }
        var request = isDoctor
            ? new NewCustomerRequest(_name.Text ?? "", SelectedType, _phone.Text, _address.Text, _places.PlaceId, _fix, _contactName.Text, null, _notes.Text, DoctorFromForm())
            : new NewCustomerRequest(_name.Text ?? "", SelectedType, _phone.Text, _address.Text, _places.PlaceId, _fix, _contactName.Text, null, _notes.Text,
                new DoctorDetails(null, null, _cooperates.Value, _dealer.Value, null), windows);
        if (!NewCustomerFlow.IsValid(request))
        {
            Show(Texts.Get("app.customer.nameRequired"));
            return;
        }

        SetBusy(true);
        NewCustomerOutcome outcome;
        try
        {
            using var cts = new CancellationTokenSource(TimeSpan.FromSeconds(40));
            outcome = await new NewCustomerFlow(api, TimeProvider.System).CreateAsync(request, cts.Token);
        }
        catch (OperationCanceledException)
        {
            SetBusy(false);
            Show(Texts.Get("app.timeout"));
            return;
        }
        SetBusy(false);

        if (outcome.Create != VisitActionResult.Success || outcome.CustomerId is not { } customerId)
        {
            Show(outcome.Create switch
            {
                VisitActionResult.Conflict => Texts.Get("app.customer.codeFailed"),
                VisitActionResult.SessionExpired => Texts.Get("app.sessionEnded"),
                _ => VisitLifecycle.Describe(outcome.Create)
            });
            if (outcome.Create == VisitActionResult.SessionExpired) AppLanguage.ShowRoot(new MainPage());
            return;
        }

        if (outcome.Complete)
        {
            await this.TellAsync(Texts.Get("app.customer.new"), Texts.Get("app.customer.created", ("code", outcome.Code ?? "")), Icons.CheckCircle);
            await Navigation.PopAsync();
            return;
        }

        // Created, but something was not saved: open the customer to finish.
        var notes = new List<string>();
        if (outcome.Profile is not null and not VisitActionResult.Success) notes.Add(Texts.Get("app.customer.partialProfile", ("code", outcome.Code ?? "")));
        if (outcome.Location is not null and not VisitActionResult.Success) notes.Add(Texts.Get("app.customer.partialLocation", ("code", outcome.Code ?? "")));
        if (outcome.Contact is not null and not VisitActionResult.Success) notes.Add(Texts.Get("app.customer.partialContact", ("code", outcome.Code ?? "")));
        if (outcome.Windows is not null and not VisitActionResult.Success) notes.Add(Texts.Get("app.customer.partialWindows", ("code", outcome.Code ?? "")));
        await this.TellAsync(Texts.Get("app.customer.new"), string.Join("\n\n", notes));
        Navigation.InsertPageBefore(new CustomerPage(customerId, _name.Text?.Trim()), this);
        await Navigation.PopAsync();
    }

    private void Show(string text)
    {
        _message.Text = text;
        _message.IsVisible = true;
    }

    private void SetBusy(bool busy)
    {
        _spinner.IsVisible = _spinner.IsRunning = busy;
        _create.IsEnabled = _locationButton.IsEnabled = !busy;
        _name.IsEnabled = _phone.IsEnabled = _address.IsEnabled = _type.IsEnabled = _contactName.IsEnabled = _notes.IsEnabled = _when.IsEnabled = _cooperates.IsEnabled = _dealer.IsEnabled = !busy;
        _places.SetEnabled(!busy);
        if (busy) _message.IsVisible = false;
    }
}
