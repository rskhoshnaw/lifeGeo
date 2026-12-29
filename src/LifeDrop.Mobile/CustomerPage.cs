using LifeDrop.Mobile.Appearance;
using LifeDrop.Mobile.Localization;
using LifeDrop.Mobile.Offline;
using LifeDrop.Mobile.Visits;

namespace LifeDrop.Mobile;

// Details of a customer and the profile the field user completes at the first visit (plan step 1.23-b): phone, address
// note and where the customer is (city, neighbourhood, street, alley). Saving needs the internet; a customer that the
// user did not add cannot be changed (the server answers "not found").
// The look (plan step 5.144-2): who the customer is and the quick actions on top, then three tabs: summary (balance, facts, position), history, details (every field that can be changed).
public sealed class CustomerPage : ContentPage
{
    private readonly Guid _customerId;
    // The name as the other pages get it: "name (code)" once the customer is loaded.
    private string _displayName;
    private readonly Label _nameLabel = new() { FontSize = 20, FontFamily = "VazirmatnSemibold" };
    private readonly Label _typeLabel = new() { FontSize = 13 };
    private readonly ContentView _codeHolder = new() { VerticalOptions = LayoutOptions.Start };
    private readonly VerticalStackLayout _headerFacts = new() { Spacing = 8, IsVisible = false };
    private readonly Grid _tiles = new();
    private readonly ChoiceChips _tabs;
    private readonly VerticalStackLayout _summary = new() { Spacing = 12 };
    private readonly CustomerHistoryView _historyView;
    private readonly VerticalStackLayout _details = new() { Spacing = 12, IsVisible = false };
    private readonly VerticalStackLayout _balanceLines = new() { Spacing = 4 };
    private readonly Border _balance;
    private readonly VerticalStackLayout _facts = new() { Spacing = 12 };
    private readonly Border _factsCard;
    // A registered doctor (plan step 4.27-b follow-up): the name and the doctor fields can be changed here.
    private readonly Entry _name = new() { MaxLength = NewCustomerFlow.MaxNameLength };   // the name and the code of every type can be changed (plan step 5.106)
    private readonly Entry _code = new() { MaxLength = 50 };
    private readonly Entry _phone2 = new() { Keyboard = Keyboard.Telephone, MaxLength = 40 };
    // A position typed or pasted ("36.19, 44.01") next to the one taken from the phone's GPS.
    private readonly Entry _coordinates = new() { Keyboard = Keyboard.Text, MaxLength = 60 };
    private readonly Button _setCoordinates = Ui.Secondary("");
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
    // Parts of the product the company switched off (plan step 4.48) have no tile.
    private readonly bool _canOrder, _canReturn, _canPay, _canSample, _canFollowUp;
    // "Visited" in one tap, only near the customer (plan step 5.118).
    private readonly Button _visited = new();
    // Sets the position of this customer from the phone's GPS (any customer, also to correct a wrong position).
    private readonly Button _setLocation = Ui.Secondary("");
    private readonly ActivityIndicator _spinner = new() { IsVisible = false };
    private readonly Label _message = new() { IsVisible = false };
    private bool _loaded;
    private string _phoneShown = "";

    public CustomerPage(Guid customerId, string? name = null)
    {
        _customerId = customerId;
        FlowDirection = AppLanguage.Direction;
        Title = Texts.Get("app.customer.details");
        _displayName = name ?? "";
        _nameLabel.Text = _displayName;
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
        _setLocation.Text = Texts.Get("app.customer.setLocation");
        _setLocation.Clicked += async (_, _) => await SetLocationAsync();
        _setLocation.IsEnabled = false;
        _visited.Text = Texts.Get("app.visited.button");
        _visited.Clicked += async (_, _) => await MarkVisitedAsync();
        _visited.IsVisible = MyPermissions.Has("visits.create_unplanned");
        var hidden = CompanyModules.Parse(Preferences.Get("HiddenModules", ""));
        _canOrder = CompanyModules.Shows(hidden, "orders");
        _canReturn = CompanyModules.Shows(hidden, "orders") && MyPermissions.Has("returns.create");
        _canPay = CompanyModules.Shows(hidden, "payments");
        _canSample = CompanyModules.Shows(hidden, "samples");
        _canFollowUp = CompanyModules.Shows(hidden, "followups");
        _flags.Children.Add(new CaptionedField("app.customer.cooperates", _flagCooperates));
        _flags.Children.Add(new CaptionedField("app.customer.dealer", _flagDealer));

        _historyView = new CustomerHistoryView(customerId) { IsVisible = false };
        _tabs = new ChoiceChips(new[] { Texts.Get("app.customer.tab.summary"), Texts.Get("app.history.title"), Texts.Get("app.customer.tab.details") }, ShowTab, wrap: true);

        var top = new Grid { ColumnDefinitions = { new ColumnDefinition(GridLength.Star), new ColumnDefinition(GridLength.Auto) }, ColumnSpacing = 12 };
        top.Add(new VerticalStackLayout { Spacing = 2, Children = { _nameLabel, _typeLabel.Tint("Muted") } });
        top.Add(_codeHolder, 1);
        var header = Ui.Card(new VerticalStackLayout { Spacing = 12, Children = { top, _headerFacts } }, Ui.Large);

        _balance = Ui.Card(_balanceLines, Ui.Large);
        _balance.IsVisible = false;
        _balance.Tint(BackgroundColorProperty, "WarningContainer");
        _factsCard = Ui.Card(_facts, Ui.Large);
        _factsCard.IsVisible = false;
        _summary.Children.Add(_balance);
        _summary.Children.Add(_factsCard);
        _summary.Children.Add(Ui.Group(Texts.Get("app.customer.place"), _setLocation, new CaptionedField("app.customer.coordinates", _coordinates), _setCoordinates));

        _details.Children.Add(Ui.Card(new VerticalStackLayout
        {
            Spacing = 12,
            Children = { new CaptionedField("app.customer.name", _name), new CaptionedField("app.customer.codeLabel", _code), _doctor }
        }, Ui.Large));
        _details.Children.Add(Ui.Card(new VerticalStackLayout
        {
            Spacing = 12,
            Children =
            {
                new CaptionedField("app.customer.phone", new PhoneWithWhatsApp(_phone)), new CaptionedField("app.customer.phone2", _phone2), new CaptionedField("app.customer.address", _address),
                new CaptionedField("app.customer.contactName", _contactName), new CaptionedField("app.customer.notes", _notes), _flags
            }
        }, Ui.Large));
        _details.Children.Add(Ui.Group(Texts.Get("app.customer.place"), _places));
        _save.IsVisible = false;

        FillTiles();
        var body = new VerticalStackLayout { Padding = 16, Spacing = 12, Children = { header, _visited, _tiles, _tabs, _summary, _historyView, _details } };
        Content = Ui.WithBottomBar(new ScrollView { Content = body }, _spinner, _message, _save);
    }

    private void FillTiles()
    {
        var tiles = new List<View>();
        if (_canOrder) tiles.Add(Ui.ActionTile(Icons.AddShoppingCart, Texts.Get("app.order.button"), () => Navigation.PushAsync(new OrderPage(_customerId, _displayName))));
        if (_canOrder) tiles.Add(Ui.ActionTile(Icons.Description, Texts.Get("app.drafts.title"), () => Navigation.PushAsync(new OrderDraftsPage(_customerId))));
        if (_canPay) tiles.Add(Ui.ActionTile(Icons.Payments, Texts.Get("app.payment.button"), () => Navigation.PushAsync(new PaymentPage(_customerId, _displayName))));
        if (_canFollowUp) tiles.Add(Ui.ActionTile(Icons.EventRepeat, Texts.Get("app.followup.new"), () => Navigation.PushAsync(new FollowUpPage(_customerId, _displayName))));
        if (_canReturn) tiles.Add(Ui.ActionTile(Icons.AssignmentReturn, Texts.Get("app.return.button"), () => Navigation.PushAsync(new ReturnPage(_customerId, _displayName))));
        if (_canSample) tiles.Add(Ui.ActionTile(Icons.Science, Texts.Get("app.sample.button"), () => Navigation.PushAsync(new SamplePage(_customerId, _displayName))));
        // The saved number, not one that is still being typed (plan step 5.178).
        if (_profile is not null && ContactLinks.Call(_phoneShown) is not null)
        {
            var number = _phoneShown;
            tiles.Add(Ui.ActionTile(Icons.Call, Texts.Get("app.delivery.call"), () => ContactUi.CallAsync(number)));
        }
        if (_profile is { Latitude: { } latitude, Longitude: { } longitude })
            tiles.Add(Ui.ActionTile(Icons.Directions, Texts.Get("app.delivery.navigate"), () => ContactUi.DirectionsAsync(latitude, longitude)));
        if (_profile is not null && WhatsAppLink.Digits(_phoneShown) is not null)
        {
            var phone = _phoneShown;
            tiles.Add(Ui.ActionTile(Icons.Chat, Texts.Get("app.customer.whatsapp"), () => WhatsAppUi.OpenAsync(phone)));
        }
        Ui.FillTiles(_tiles, tiles);
    }

    private void ShowTab()
    {
        _summary.IsVisible = _tabs.SelectedIndex == 0;
        _historyView.IsVisible = _tabs.SelectedIndex == 1;
        _details.IsVisible = _save.IsVisible = _tabs.SelectedIndex == 2;
        _message.IsVisible = false;
        if (_tabs.SelectedIndex == 1) _ = _historyView.LoadAsync();
    }

    // Who and where the customer is, as saved: shown after loading and after a save.
    private void ShowSaved()
    {
        var place = _places.PathText;
        if (place.Length == 0 && _places.PlaceId == _profile?.PlaceId) place = string.Join(" · ", _profile?.PlacePath?.Select(p => p.Name) ?? Array.Empty<string>());
        _nameLabel.Text = (_name.Text ?? "").Trim();
        _codeHolder.Content = Ui.CodeChip((_code.Text ?? "").Trim());
        _phoneShown = (_phone.Text ?? "").Trim();

        _headerFacts.Children.Clear();
        if (place.Length > 0) _headerFacts.Children.Add(Ui.Fact(Icons.Place, Texts.Get("app.customers.place"), place));
        if (_phoneShown.Length > 0) _headerFacts.Children.Add(Ui.Fact(Icons.Call, Texts.Get("app.customer.phone"), _phoneShown, leftToRight: true));
        _headerFacts.IsVisible = _headerFacts.Children.Count > 0;

        _facts.Children.Clear();
        AddFact(Icons.Mobile, "app.customer.phone2", _phone2.Text, leftToRight: true);
        AddFact(Icons.Person, "app.customer.contactName", _contactName.Text);
        AddFact(Icons.Domain, "app.customer.address", _address.Text);
        AddFact(Icons.Description, "app.customer.notes", _notes.Text);
        _factsCard.IsVisible = _facts.Children.Count > 0;
        FillTiles();
    }

    private void AddFact(string glyph, string key, string? value, bool leftToRight = false)
    {
        if (!string.IsNullOrWhiteSpace(value)) _facts.Children.Add(Ui.Fact(glyph, Texts.Get(key), value.Trim(), leftToRight));
    }

    // What the customer owes now, for whoever sees it on the payment page (the server decides); nothing is kept on the phone, so without internet nothing shows.
    private async Task LoadBalanceAsync()
    {
        _balance.IsVisible = false;
        if (!_canPay || TrackingHost.PaymentsApi is not { } api) return;
        try
        {
            using var cts = new CancellationTokenSource(TimeSpan.FromSeconds(15));
            var (result, lines) = await api.GetBalanceAsync(_customerId, cts.Token);
            if (result != VisitActionResult.Success || lines.Count == 0) return;
            _balanceLines.Children.Clear();
            foreach (var line in lines)
                _balanceLines.Children.Add(new Label { Text = Texts.Get("app.payment.owes", ("amount", line.Balance.ToString("N0", System.Globalization.CultureInfo.InvariantCulture)), ("currency", line.Currency)), FontSize = 18, FontFamily = "VazirmatnSemibold" }.Tint("OnWarningContainer"));
            _balance.IsVisible = true;
        }
        catch (OperationCanceledException)
        {
        }
    }

    protected override async void OnAppearing()
    {
        base.OnAppearing();
        // Again each time: a payment or an order may just have been recorded.
        _ = LoadBalanceAsync();
        if (_tabs.SelectedIndex == 1) _ = _historyView.LoadAsync();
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
            _displayName = $"{customer.Name} ({customer.Code})";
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
            ShowSaved();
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
                    _displayName = $"{name} ({code})";
                }
            }
            // A doctor: the doctor fields; any other type: cooperates and dealer.
            if (result == VisitActionResult.Success)
                result = NewCustomerFlow.IsDoctor(current.Type) ? await api.SetDoctorAsync(_customerId, _doctor.Read(), cts.Token)
                    : await api.SetDoctorAsync(_customerId, new DoctorDetails(null, null, _flagCooperates.Value, _flagDealer.Value, null), cts.Token);
            if (result == VisitActionResult.Success) ShowSaved();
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
        var note = await this.WriteAsync(Texts.Get("app.visited.button"), Texts.Get("app.visited.note"), 2000, Texts.Get("app.yes"));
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
                queue.Enqueue(WorkKind.Visited, $"{Texts.Get("app.visited.button")}: {_displayName}",
                    new VisitedPayload(_customerId, key, fix, capturedMs, bootId, text));
                Show(Texts.Get("app.offline.saved"), VisitActionResult.Success);
                return;
            }
            Show(result == VisitActionResult.Success ? Texts.Get("app.visited.saved") : VisitLifecycle.Describe(result), result);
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
        if (!await this.AskAsync(Texts.Get("app.customer.setLocation"), Texts.Get("app.customer.setLocationQuestion"), Texts.Get("app.yes"), Texts.Get("app.cancel"), Icons.MyLocation)) return;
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
