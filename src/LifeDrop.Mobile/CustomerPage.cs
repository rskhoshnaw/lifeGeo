using LifeDrop.Mobile.Localization;
using LifeDrop.Mobile.Offline;
using LifeDrop.Mobile.Visits;

namespace LifeDrop.Mobile;

// Details of a customer and the profile the field user completes at the first visit (plan step 1.23-b): phone, address
// note and where the customer is (city, neighbourhood, street, alley). Saving needs the internet; a customer that the
// user did not add cannot be changed (the server answers "not found").
public sealed class CustomerPage : ContentPage
{
    private readonly Guid _customerId;
    private readonly Label _titleLabel = new() { FontAttributes = FontAttributes.Bold, FontSize = 20 };
    private readonly Label _typeLabel = new();
    // A registered doctor (plan step 4.27-b follow-up): the name and the doctor fields can be changed here.
    private readonly Entry _name = new() { MaxLength = NewCustomerFlow.MaxNameLength };   // the name and the code of every type can be changed (plan step 5.106)
    private readonly Entry _code = new() { MaxLength = 50 };
    private readonly Entry _phone2 = new() { Keyboard = Keyboard.Telephone, MaxLength = 40 };
    // A position typed or pasted ("36.19, 44.01") next to the one taken from the phone's GPS.
    private readonly Entry _coordinates = new() { Keyboard = Keyboard.Text, MaxLength = 60 };
    private readonly Button _setCoordinates = new();
    private readonly DoctorFieldsView _doctor = new() { IsVisible = false };
    // Cooperates and Dealer of every other type (plan step 5.3); a doctor has them in the doctor fields.
    private readonly YesNoView _flagCooperates = new();
    private readonly YesNoView _flagDealer = new();
    private readonly VerticalStackLayout _flags = new() { Spacing = 12, IsVisible = false };
    private CustomerProfile? _profile;
    private readonly Entry _phone = new() { Keyboard = Keyboard.Telephone, MaxLength = 40 };
    private readonly Editor _address = new() { AutoSize = EditorAutoSizeOption.TextChanges, MaxLength = 300, HeightRequest = 80 };
    private readonly Entry _contactName = new() { MaxLength = 100 };
    private readonly Editor _notes = new() { AutoSize = EditorAutoSizeOption.TextChanges, MaxLength = 500, HeightRequest = 80 };
    private readonly PlacePickerView _places = new();
    private readonly Button _save = new();
    private readonly Button _order = new();
    private readonly Button _return = new();
    private readonly Button _payment = new();
    private readonly Button _sample = new();
    private readonly Button _followUp = new();
    private readonly Button _history = new();
    // "Visited" in one tap, only near the customer (plan step 5.118).
    private readonly Button _visited = new();
    // Sets the position of this customer from the phone's GPS (any customer, also to correct a wrong position).
    private readonly Button _setLocation = new();
    private readonly ActivityIndicator _spinner = new() { IsVisible = false };
    private readonly Label _message = new() { IsVisible = false };
    private bool _loaded;

    public CustomerPage(Guid customerId, string? name = null)
    {
        _customerId = customerId;
        FlowDirection = AppLanguage.Direction;
        Title = Texts.Get("app.customer.details");
        _titleLabel.Text = name ?? "";
        _name.Placeholder = Texts.Get("app.customer.name");
        _code.Placeholder = Texts.Get("app.customer.codeLabel");
        _phone2.Placeholder = Texts.Get("app.customer.phone2");
        _coordinates.Placeholder = Texts.Get("app.customer.coordinates");
        _setCoordinates.Text = Texts.Get("app.customer.setCoordinates");
        _setCoordinates.Clicked += async (_, _) => await SetCoordinatesAsync();
        _setCoordinates.IsEnabled = false;
        _phone.Placeholder = Texts.Get("app.customer.phone");
        _address.Placeholder = Texts.Get("app.customer.address");
        _contactName.Placeholder = Texts.Get("app.customer.contactName");
        _notes.Placeholder = Texts.Get("app.customer.notes");
        _save.Text = Texts.Get("app.customer.save");
        _save.Clicked += async (_, _) => await SaveAsync();
        _save.IsEnabled = false;
        _order.Text = Texts.Get("app.order.button");
        _order.Clicked += async (_, _) => await Navigation.PushAsync(new OrderPage(_customerId, _titleLabel.Text));
        _return.Text = Texts.Get("app.return.button");
        _return.Clicked += async (_, _) => await Navigation.PushAsync(new ReturnPage(_customerId, _titleLabel.Text));
        _payment.Text = Texts.Get("app.payment.button");
        _payment.Clicked += async (_, _) => await Navigation.PushAsync(new PaymentPage(_customerId, _titleLabel.Text));
        _sample.Text = Texts.Get("app.sample.button");
        _sample.Clicked += async (_, _) => await Navigation.PushAsync(new SamplePage(_customerId, _titleLabel.Text));
        _setLocation.Text = Texts.Get("app.customer.setLocation");
        _setLocation.Clicked += async (_, _) => await SetLocationAsync();
        _setLocation.IsEnabled = false;
        _visited.Text = Texts.Get("app.visited.button");
        _visited.Clicked += async (_, _) => await MarkVisitedAsync();
        _visited.IsVisible = MyPermissions.Has("visits.create_unplanned");
        _history.Text = Texts.Get("app.customer.history");
        _history.Clicked += async (_, _) => await Navigation.PushAsync(new CustomerHistoryPage(_customerId, _profile?.Name));
        _followUp.Text = Texts.Get("app.followup.new");
        _followUp.Clicked += async (_, _) => await Navigation.PushAsync(new FollowUpPage(_customerId, _titleLabel.Text));
        // Parts of the product this company switched off (plan step 4.48) have no button.
        var hidden = CompanyModules.Parse(Preferences.Get("HiddenModules", ""));
        _order.IsVisible = CompanyModules.Shows(hidden, "orders");
        _return.IsVisible = CompanyModules.Shows(hidden, "orders") && MyPermissions.Has("returns.create");
        _payment.IsVisible = CompanyModules.Shows(hidden, "payments");
        _sample.IsVisible = CompanyModules.Shows(hidden, "samples");
        _followUp.IsVisible = CompanyModules.Shows(hidden, "followups");
        _flags.Children.Add(new CaptionedField("app.customer.cooperates", _flagCooperates));
        _flags.Children.Add(new CaptionedField("app.customer.dealer", _flagDealer));
        Content = new ScrollView
        {
            Content = new VerticalStackLayout
            {
                Padding = 16,
                Spacing = 12,
                Children =
                {
                    _titleLabel, _typeLabel, _visited, new CaptionedField("app.customer.name", _name), new CaptionedField("app.customer.codeLabel", _code), _doctor, new CaptionedField("app.customer.phone", new PhoneWithWhatsApp(_phone)), new CaptionedField("app.customer.phone2", _phone2), new CaptionedField("app.customer.address", _address),
                    new CaptionedField("app.customer.contactName", _contactName), new CaptionedField("app.customer.notes", _notes), _flags,
                    new Label { Text = Texts.Get("app.customer.place"), FontAttributes = FontAttributes.Bold },
                    _places, _save, _setLocation, new CaptionedField("app.customer.coordinates", _coordinates), _setCoordinates, _history, _order, _return, _payment, _sample, _followUp, _spinner, _message
                }
            }
        };
    }

    protected override async void OnAppearing()
    {
        base.OnAppearing();
        if (_loaded) return;
        var api = TrackingHost.CustomersApi;
        if (api is null)
        {
            AppLanguage.ShowRoot(new MainPage());
            return;
        }

        SetBusy(true);
        try
        {
            using var cts = new CancellationTokenSource(TimeSpan.FromSeconds(20));
            var (result, customer) = await api.GetCustomerAsync(_customerId, cts.Token);
            if (result != VisitActionResult.Success || customer is null)
            {
                Show(result == VisitActionResult.NotFound ? Texts.Get("app.customer.notYours") : Texts.Get("app.customer.loadFailed"), result);
                return;
            }
            _loaded = true;
            _titleLabel.Text = $"{customer.Name} ({customer.Code})";
            _typeLabel.Text = DailyPlan.TypeLabel(customer.Type.ToLowerInvariant());
            _profile = customer;
            var isDoctor = NewCustomerFlow.IsDoctor(customer.Type);
            _doctor.IsVisible = isDoctor;
            _name.Text = customer.Name;
            _code.Text = customer.Code;
            _phone2.Text = customer.Phone2;
            _flags.IsVisible = !isDoctor;
            if (!isDoctor)
            {
                _flagCooperates.Value = customer.Doctor?.Cooperates;
                _flagDealer.Value = customer.Doctor?.Dealer;
            }
            if (isDoctor) _doctor.Show(customer.Doctor);
            _phone.Text = customer.Phone;
            _address.Text = customer.Address;
            _contactName.Text = customer.ContactName;
            _notes.Text = customer.Notes;
            await _places.LoadAsync(api, customer.PlacePath, cts.Token);
            _save.IsEnabled = _setLocation.IsEnabled = _setCoordinates.IsEnabled = true;
        }
        catch (OperationCanceledException)
        {
            Show(Texts.Get("app.timeout"), VisitActionResult.NetworkError);
        }
        finally
        {
            SetBusy(false);
        }
    }

    private async Task SaveAsync()
    {
        var api = TrackingHost.CustomersApi;
        if (api is null) return;
        SetBusy(true);
        try
        {
            using var cts = new CancellationTokenSource(TimeSpan.FromSeconds(20));
            // The name and the code (every type): checked here, sent only when one changed.
            var name = (_name.Text ?? "").Trim();
            var code = (_code.Text ?? "").Trim();
            if (_profile is not { } current) return;
            if (name.Length == 0 || name.Length > NewCustomerFlow.MaxNameLength || code.Length == 0 || code.Length > 50)
            {
                Show(Texts.Get("app.customer.nameRequired"), VisitActionResult.InvalidData);
                return;
            }
            var result = await api.SetProfileAsync(_customerId, _phone.Text, _address.Text, _places.PlaceId, cts.Token);
            if (result == VisitActionResult.Success)
                result = await api.SetContactAsync(_customerId, _contactName.Text, _phone2.Text, _notes.Text, cts.Token);
            if (result == VisitActionResult.Success && (name != current.Name || code != current.Code))
            {
                result = await api.EditCustomerAsync(_customerId, current.Type, code, name, cts.Token);
                if (result == VisitActionResult.Success)
                {
                    _profile = current with { Name = name, Code = code };
                    _titleLabel.Text = $"{name} ({code})";
                }
            }
            // A doctor: the doctor fields; any other type: cooperates and dealer.
            if (result == VisitActionResult.Success)
                result = NewCustomerFlow.IsDoctor(current.Type) ? await api.SetDoctorAsync(_customerId, _doctor.Read(), cts.Token)
                    : await api.SetDoctorAsync(_customerId, new DoctorDetails(null, null, _flagCooperates.Value, _flagDealer.Value, null), cts.Token);
            Show(result == VisitActionResult.Success ? Texts.Get("app.customer.saved")
                : result == VisitActionResult.NotFound ? Texts.Get("app.customer.notYours") : VisitLifecycle.Describe(result), result);
        }
        catch (OperationCanceledException)
        {
            Show(Texts.Get("app.timeout"), VisitActionResult.NetworkError);
        }
        finally
        {
            SetBusy(false);
        }
    }

    // The user stands at the customer: take the GPS position and save it (server: customers.location.write, accuracy up to 100 m).
    // Works although the customer could not be loaded: without internet the press is kept and sent later (the server checks the distance).
    private async Task MarkVisitedAsync()
    {
        var api = TrackingHost.VisitsApi;
        if (api is null) return;
        var note = await DisplayPromptAsync(Texts.Get("app.visited.button"), Texts.Get("app.visited.note"), Texts.Get("app.yes"), Texts.Get("app.cancel"),
            maxLength: 2000);
        if (note is null) return;
        note = note.Trim();
        if (note.Length is > 0 and < 3)
        {
            Show(Texts.Get("app.visited.noteShort"), VisitActionResult.InvalidData);
            return;
        }
        _visited.IsEnabled = false;
        SetBusy(true);
        try
        {
            var position = await new MauiLocationSource().GetFixAsync();
            if (position.Fix is not { } fix)
            {
                Show(Texts.Get("app.customer.locationFailed"), VisitActionResult.NetworkError);
                return;
            }
            var capturedMs = TrackingHost.Monotonic?.ElapsedMs;
            var bootId = TrackingHost.Monotonic?.BootId;
            var key = Guid.NewGuid().ToString("N");
            var text = note.Length == 0 ? null : note;
            using var cts = new CancellationTokenSource(TimeSpan.FromSeconds(20));
            var result = await api.MarkVisitedAsync(_customerId, fix, key, text, cancellationToken: cts.Token);
            if (result == VisitActionResult.NetworkError && TrackingHost.WorkQueue is { } queue)
            {
                queue.Enqueue(WorkKind.Visited, $"{Texts.Get("app.visited.button")}: {_titleLabel.Text}",
                    new VisitedPayload(_customerId, key, fix, capturedMs, bootId, text));
                Show(Texts.Get("app.offline.saved"));
                return;
            }
            Show(result == VisitActionResult.Success ? Texts.Get("app.visited.saved") : VisitLifecycle.Describe(result), result);
            if (result == VisitActionResult.SessionExpired) AppLanguage.ShowRoot(new MainPage());
        }
        finally
        {
            _visited.IsEnabled = true;
            SetBusy(false);
        }
    }

    private async Task SetLocationAsync()
    {
        var api = TrackingHost.CustomersApi;
        if (api is null) return;
        if (!await DisplayAlertAsync(Texts.Get("app.customer.setLocation"), Texts.Get("app.customer.setLocationQuestion"), Texts.Get("app.yes"), Texts.Get("app.cancel"))) return;
        SetBusy(true);
        try
        {
            var position = await new MauiLocationSource().GetFixAsync();
            if (position.Fix is not { } fix)
            {
                Show(Texts.Get("app.customer.locationFailed"), VisitActionResult.NetworkError);
                return;
            }
            if (fix.AccuracyMeters > NewCustomerFlow.MaxLocationAccuracyMeters)
            {
                Show(VisitLifecycle.Describe(VisitActionResult.GpsLowAccuracy), VisitActionResult.GpsLowAccuracy);
                return;
            }
            using var cts = new CancellationTokenSource(TimeSpan.FromSeconds(20));
            var result = await api.SetLocationAsync(_customerId, fix, cts.Token);
            Show(result == VisitActionResult.Success ? Texts.Get("app.customer.locationSaved")
                : result == VisitActionResult.NotFound ? Texts.Get("app.customer.notYours") : VisitLifecycle.Describe(result), result);
        }
        catch (OperationCanceledException)
        {
            Show(Texts.Get("app.timeout"), VisitActionResult.NetworkError);
        }
        finally
        {
            SetBusy(false);
        }
    }

    // A position typed or pasted by the user (plan step 5.106): "latitude, longitude"; the server checks customers.location.write and the customer's area.
    private async Task SetCoordinatesAsync()
    {
        var api = TrackingHost.CustomersApi;
        if (api is null) return;
        if (!CoordinateInput.TryParse(_coordinates.Text, out var latitude, out var longitude))
        {
            Show(Texts.Get("app.customer.coordinatesInvalid"), VisitActionResult.InvalidData);
            return;
        }
        SetBusy(true);
        try
        {
            using var cts = new CancellationTokenSource(TimeSpan.FromSeconds(20));
            var result = await api.SetManualLocationAsync(_customerId, latitude, longitude, cts.Token);
            Show(result == VisitActionResult.Success ? Texts.Get("app.customer.locationSaved")
                : result == VisitActionResult.NotFound ? Texts.Get("app.customer.notYours") : VisitLifecycle.Describe(result), result);
        }
        catch (OperationCanceledException)
        {
            Show(Texts.Get("app.timeout"), VisitActionResult.NetworkError);
        }
        finally
        {
            SetBusy(false);
        }
    }

    private void Show(string text, VisitActionResult result)
    {
        _message.Text = text;
        _message.IsVisible = true;
        if (result == VisitActionResult.SessionExpired) AppLanguage.ShowRoot(new MainPage());
    }

    private void SetBusy(bool busy)
    {
        _spinner.IsVisible = _spinner.IsRunning = busy;
        _save.IsEnabled = _setLocation.IsEnabled = _loaded && !busy;
        _phone.IsEnabled = _address.IsEnabled = _contactName.IsEnabled = _notes.IsEnabled = !busy;
        _places.SetEnabled(!busy);
        if (busy) _message.IsVisible = false;
    }
}
