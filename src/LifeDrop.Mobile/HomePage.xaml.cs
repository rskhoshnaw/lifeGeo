using LifeDrop.Mobile.Appearance;
using LifeDrop.Mobile.Visits;
using LifeDrop.Mobile.Localization;
using LifeDrop.Mobile.Auth;
using LifeDrop.Mobile.Tracking;
using System.Threading.Tasks;
using System.Net.Http;
using System.Threading;
using System;

namespace LifeDrop.Mobile;

// The first tab (plan steps 1.13 and 5.144): the shift card, the shortcuts and under them the work of the role: the visits of today, the open orders of the warehouse, the deliveries.
// Everything else the old home page had is in the bottom bar and in "More" (AppMenu decides the place).
public partial class HomePage : ContentPage
{
    private const int Shown = 5;   // rows of a list on this page; "show all" opens the whole one

    private DailyPlan? _plan;
    private PlanProgress? _progress;
    private bool _loading, _again;
    private IDispatcherTimer? _clock;

    public HomePage()
    {
        InitializeComponent();
        FlowDirection = AppLanguage.Direction;
        LanguageItem.Text = AppLanguage.CurrentName;
        WhoLabel.Text = Preferences.Get("LastEmail", "").Split('@')[0];
        AvatarLabel.Text = WhoLabel.Text.Length > 0 ? WhoLabel.Text[..1].ToUpperInvariant() : "";
        ElapsedCaption.Text = Texts.Get("app.today.shiftTime");
        ShiftNote.Text = Texts.Get("app.today.shiftNote");
        RenderMenu();
        RenderShift();
    }

    private void RenderMenu()
    {
        Title = Tabs.Face(AppTab.Home).Text;
        var shortcuts = Tabs.Menu.Shortcuts;
        Shortcuts.Children.Clear();
        Shortcuts.ColumnDefinitions.Clear();
        Shortcuts.IsVisible = shortcuts.Count > 0;
        foreach (var place in shortcuts)
        {
            var (glyph, text) = Places.Face(place);
            Shortcuts.ColumnDefinitions.Add(new ColumnDefinition(GridLength.Star));
            // Fixed size like the names of the tabs: a big font would break a word in the middle in a quarter of the width.
            var tile = new VerticalStackLayout
            {
                Spacing = 6,
                Children = { Ui.IconBox(glyph, size: 52), new Label { Text = text, FontSize = 12, FontAutoScalingEnabled = false, HorizontalTextAlignment = TextAlignment.Center } },
            };
            ((View)tile.Children[0]).HorizontalOptions = LayoutOptions.Center;
            Shortcuts.Add(tile.Named(text).OnTap(() => Places.OpenAsync(place, Navigation)), Shortcuts.ColumnDefinitions.Count - 1);
        }
    }

    // Asked every time the page opens. After a sign-in nothing is kept yet: with a weak connection it is asked a few times more, so a driver does not stay with the tabs of everybody.
    private async Task RefreshPermissionsAsync()
    {
        TrackingHost.GetOrCreate();   // right after a sign-in there is no client yet, and without one the permissions would never be asked for
        for (var attempt = 1; ; attempt++)
        {
            var before = string.Join(',', Tabs.Menu.HomeLists);
            try
            {
                using var cts = new CancellationTokenSource(TimeSpan.FromSeconds(10));
                if (TrackingHost.CustomersApi is { } api && await api.GetMyPermissionsAsync(cts.Token) is { Result: VisitActionResult.Success } answer) MyPermissions.Save(answer.Permissions);
            }
            catch (OperationCanceledException)
            {
                // The kept list stays.
            }
            if (Tabs.TabOf(this) is null) return;   // signed out, or another language, meanwhile
            Tabs.Asked = true;
            RenderMenu();
            Tabs.Refresh();
            if (string.Join(',', Tabs.Menu.HomeLists) != before) await LoadWorkAsync();
            if (MyPermissions.Known || attempt == 4) return;
            await Task.Delay(TimeSpan.FromSeconds(5 * attempt));
        }
    }

    private async void OnLanguageClicked(object? sender, EventArgs e) => await AppLanguage.ChooseAsync(this, () => new HomePage(), fromHeader: true);

    // The bell in the header (plan step 5.144-13), with the number of unread messages when the server can be asked.
    private Button? _bell;
    private readonly Label _unread = new() { FontSize = 11, FontFamily = "VazirmatnSemibold", IsVisible = false, HorizontalOptions = LayoutOptions.End, VerticalOptions = LayoutOptions.Start, InputTransparent = true };

    private async Task ShowBellAsync()
    {
        if (_bell is null)
        {
            _bell = Ui.IconButton(Icons.Notifications, Texts.Get("web.notifications.title"));
            _bell.Tint(Button.TextColorProperty, "OnHeader");
            _bell.Clicked += async (_, _) => await Navigation.PushAsync(new NotificationsPage());
            _unread.Tint("OnHeader");
            WhoGrid.Add(_bell, 2);
            WhoGrid.Add(_unread, 2);
        }
        if (TrackingHost.AccountApi is not { } api) return;
        try
        {
            using var cts = new CancellationTokenSource(TimeSpan.FromSeconds(10));
            var count = await api.CountUnreadAsync(cts.Token);
            if (count is null) return;
            _unread.IsVisible = count > 0;
            _unread.Text = count > 99 ? "99+" : count.ToString();
            _bell.Text = count > 0 ? Icons.NotificationsActive : Icons.Notifications;
            _bell.Named(count > 0 ? Texts.Get("web.notifications.unreadBadge", ("count", _unread.Text)) : Texts.Get("web.notifications.title"));
        }
        catch (Exception)
        {
            // Without the number the bell still opens the list.
        }
    }

    private void SetBusy(bool isBusy) => ShiftBtn.IsEnabled = Shortcuts.IsEnabled = !isBusy;

    protected override async void OnAppearing()
    {
        base.OnAppearing();
        _ = CrashGuard.FlushAsync();   // crash reports of an earlier run go to the company's server
        DateLabel.Text = IraqTime.Today(TimeProvider.System).ToString("dddd d MMMM", Texts.Culture);
        _ = RefreshPermissionsAsync();
        _ = RefreshCompanyWordingAsync();
        _ = ShowBellAsync();
        StartClock();
        // Continue a shift that is still open on the server (app restarted).
        var tracker = TrackingHost.GetOrCreate();
        _ = LoadWorkAsync();
        if (tracker is not null && tracker.State == ShiftState.Off)
        {
            try
            {
                using var cts = new CancellationTokenSource(TimeSpan.FromSeconds(15));
                await tracker.ResumeAsync(cts.Token);
                if (tracker.State == ShiftState.On) StartTrackingService();   // also when the server could not be reached but this phone knows the shift is open
                await TrackingHost.SyncQuietlyAsync();
            }
            catch (OperationCanceledException)
            {
            }
        }
        else if (tracker is { State: ShiftState.On })
            StartTrackingService();   // recording was stopped while the company was suspended (plan step 5.122); it goes on with the open shift
        RenderShift();
        Tabs.Refresh();   // the number of waiting items
        await AppendGateWarningAsync();
        if (tracker is not null) await PushHost.EnsureAsync();   // push token (needs Firebase; does nothing without it)
    }

    protected override void OnDisappearing()
    {
        base.OnDisappearing();
        _clock?.Stop();
    }

    // The company's own words, read again once per run so a changed term arrives without signing in again (plan step 5.123). Shown from the next screen on.
    private static bool _wordingRead;

    private static async Task RefreshCompanyWordingAsync()
    {
        if (_wordingRead) return;
        var url = Preferences.Get("ApiUrl", "");
        var code = Preferences.Get("CompanyCode", "");
        if (url.Length == 0 || code.Length == 0) return;
        try
        {
#if DEBUG
            const bool allowInsecure = true;
#else
            const bool allowInsecure = false;
#endif
            using var http = new HttpClient { Timeout = TimeSpan.FromSeconds(10) };
            var lookup = await CompanyDirectory.ResolveAsync(http, url, code, allowInsecure);
            if (lookup.Config is not { } config) return;
            Preferences.Set("TextOverrides", Texts.OverridesJson(config.Texts));
            Texts.SetOverrides(config.Texts);
            _wordingRead = true;
        }
        catch (Exception)
        {
            // offline: the wording of the last sign-in stays
        }
    }

    // Start and end of the shift (plan step 1.13, decision D1): tracking runs only between the two.
    private async void OnShiftClicked(object? sender, EventArgs e)
    {
        var tracker = TrackingHost.GetOrCreate();
        if (tracker is null)
        {
            ShiftDetailLabel.Text = Texts.Get("app.home.trackingUnavailable");
            ShiftDetailLabel.IsVisible = true;
            return;
        }

        SetBusy(true);
        try
        {
            if (tracker.State == ShiftState.Off)
            {
                if (!await EnsureTrackingPermissionsAsync())
                {
                    ShiftDetailLabel.Text = Texts.Get("app.home.locationNeeded");
                    ShiftDetailLabel.IsVisible = true;
                    return;
                }
                await AskBatteryExemptionAsync();
                // A shift that could not be followed does not start (owner request 2026-11-05, plan step 5.17).
                if (!await GateAllowsShiftAsync()) return;
                using var cts = new CancellationTokenSource(TimeSpan.FromSeconds(30));   // counted from the answer of the user, not from the question
                var status = await tracker.StartAsync(cts.Token);
                if (status == ShiftCallStatus.Success) StartTrackingService();
                else ShowShiftError(status);
            }
            else
            {
                if (!await this.EndShiftAsync(ElapsedLabel.Text[..^3], _progress)) return;
                using var cts = new CancellationTokenSource(TimeSpan.FromSeconds(30));
                var status = await tracker.EndAsync(cts.Token);
                if (status == ShiftCallStatus.Success) StopTrackingService();
                else ShowShiftError(status);
            }
        }
        catch (OperationCanceledException)
        {
            ShowShiftError(ShiftCallStatus.NetworkError);
        }
        finally
        {
            SetBusy(false);
            RenderShift();
        }
    }

    private void RenderShift()
    {
        var tracker = TrackingHost.Tracker;
        var on = tracker?.State == ShiftState.On;
        ShiftCard.SetDynamicResource(BackgroundProperty, on ? "HeroActiveBrush" : "HeroBrush");
        ShiftDot.Tint(BackgroundColorProperty, on ? "Success" : "HeaderMuted");
        ElapsedBox.IsVisible = on;
        ShiftNote.IsVisible = !on;
        RenderElapsed();
        ShiftStatusLabel.Text = on ? Texts.Get("app.home.shiftOn", ("time", tracker!.Shift!.StartedAt.ToOffset(TimeSpan.FromHours(3)).ToString("HH:mm"))) : Texts.Get("app.home.shiftOff");
        ShiftBtn.Text = Texts.Get(on ? "app.home.endShift" : "app.home.startShift");
        ShiftBtn.ImageSource = new FontImageSource { Glyph = on ? Icons.Stop : Icons.PlayArrow, FontFamily = Icons.Font, Size = 22 }.Tint(FontImageSource.ColorProperty, "HeroInk");
        if (tracker is not null && (on || tracker.QueuedPoints > 0))
        {
            // The four states are shown separately (plan step 1.14).
            var p = tracker.Counts;
            ShiftDetailLabel.Text = Texts.Get("app.home.points", ("local", p.Local), ("sent", p.Sent), ("accepted", p.Accepted), ("rejected", p.Rejected));
            ShiftDetailLabel.IsVisible = true;
        }
        if (TrackingHost.Outbox is { } outbox && outbox.Items.Count > 0)
        {
            var v = outbox.Counts;
            ShiftDetailLabel.Text = (ShiftDetailLabel.IsVisible ? ShiftDetailLabel.Text + "\n" : "") +
                Texts.Get("app.home.steps", ("local", v.Local), ("sent", v.Sent), ("accepted", v.Accepted), ("rejected", v.Rejected));
            ShiftDetailLabel.IsVisible = true;
        }
    }

    // The time since the shift began, counted on the phone while the page is open.
    private void RenderElapsed()
    {
        if (TrackingHost.Tracker is not { State: ShiftState.On, Shift: { } shift }) return;
        var time = DateTimeOffset.UtcNow - shift.StartedAt;
        if (time < TimeSpan.Zero) time = TimeSpan.Zero;
        ElapsedLabel.Text = $"{(int)time.TotalHours:00}:{time.Minutes:00}:{time.Seconds:00}";
    }

    private void StartClock()
    {
        if (_clock is null)
        {
            _clock = Dispatcher.CreateTimer();
            _clock.Interval = TimeSpan.FromSeconds(1);
            _clock.Tick += (_, _) => RenderElapsed();
        }
        _clock.Start();
    }

    private void ShowShiftError(ShiftCallStatus status)
    {
        ShiftDetailLabel.Text = Texts.Get(status switch
        {
            ShiftCallStatus.DeviceRequired => "app.shift.deviceRequired",
            ShiftCallStatus.SessionExpired => "app.sessionEnded",
            ShiftCallStatus.NetworkError => "app.shift.network",
            _ => "app.shift.server"
        });
        ShiftDetailLabel.IsVisible = true;
    }

    private static string MissingList(IReadOnlyList<MissingPermission> missing) => string.Join("\n", missing.Select(m => "• " + Texts.Get("app.gate." + m)));

    // Before a shift starts (plan step 5.17): everything tracking needs must be allowed. Otherwise the user sees what is missing and can open the phone's settings; the shift does not start.
    private async Task<bool> GateAllowsShiftAsync()
    {
        var health = await DeviceHealthReader.ReadAsync();
        if (health is null) return true;   // this phone cannot read its settings: do not block
        var missing = PermissionGate.Missing(health);
        if (missing.Count == 0) return true;
        ShiftDetailLabel.Text = Texts.Get("app.gate.blocked") + "\n" + MissingList(missing);
        ShiftDetailLabel.IsVisible = true;
        if (await this.AskAsync(Texts.Get("app.gate.title"), Texts.Get("app.gate.text") + "\n\n" + MissingList(missing), Texts.Get("app.gate.openSettings"), Texts.Get("app.gate.close"), Icons.LocationDisabled))
            AppInfo.Current.ShowSettingsUI();
        return false;
    }

    // During a shift: when the user took a permission away, the home page says so (the shift goes on; the manager sees it too, because the phone reports it).
    private async Task AppendGateWarningAsync()
    {
        try
        {
            if (TrackingHost.Tracker?.State != ShiftState.On) return;
            var health = await DeviceHealthReader.ReadAsync();
            if (health is null || PermissionGate.Missing(health) is not { Count: > 0 } missing) return;
            ShiftDetailLabel.Text = (ShiftDetailLabel.IsVisible ? ShiftDetailLabel.Text + "\n" : "") + Texts.Get("app.gate.banner") + "\n" + MissingList(missing);
            ShiftDetailLabel.IsVisible = true;
        }
        catch (Exception)
        {
            // The warning is an extra.
        }
    }

    // "Allow all the time" (plan step 5.15): without it the system gives no position to a tracking service it restarted in the background (Android) or to an app it closed (iPhone),
    // and the map turns grey. The user is told why first, at most once a day; saying no does not stop the shift.
    private async Task AskAlwaysLocationAsync()
    {
        try
        {
            if (await Permissions.CheckStatusAsync<Permissions.LocationAlways>() == PermissionStatus.Granted) return;
            var today = DateTime.UtcNow.ToString("yyyy-MM-dd");
            if (Preferences.Get("AlwaysAskedOn", "") == today) return;
            Preferences.Set("AlwaysAskedOn", today);
            if (!await DisplayAlertAsync(Texts.Get("app.always.title"), Texts.Get("app.always.text"), Texts.Get("app.always.allow"), Texts.Get("app.cancel"))) return;
            await Permissions.RequestAsync<Permissions.LocationAlways>();
        }
        catch (Exception)
        {
            // The permission is an improvement; tracking works without it while the app is open.
        }
    }

    private async Task<bool> EnsureTrackingPermissionsAsync()
    {
        var location = await Permissions.CheckStatusAsync<Permissions.LocationWhenInUse>();
        if (location != PermissionStatus.Granted) location = await Permissions.RequestAsync<Permissions.LocationWhenInUse>();
        if (location != PermissionStatus.Granted) return false;
        await AskAlwaysLocationAsync();
#if ANDROID
        // Android 13+: the tracking notification needs this; tracking itself works without it.
        if (OperatingSystem.IsAndroidVersionAtLeast(33) &&
            await Permissions.CheckStatusAsync<Permissions.PostNotifications>() != PermissionStatus.Granted)
            await Permissions.RequestAsync<Permissions.PostNotifications>();
#endif
        return true;
    }

    // Android: battery saving stops a phone that lies still from sending its position. Once a day at most, while a shift starts, the user is asked to leave the app out of it (step 5.14).
    private async Task AskBatteryExemptionAsync()
    {
#if ANDROID
        var context = Android.App.Application.Context;
        if (BatteryOptimization.IsExempt(context)) return;
        var today = DateTime.UtcNow.ToString("yyyy-MM-dd");
        if (Preferences.Get("BatteryAskedOn", "") == today) return;
        Preferences.Set("BatteryAskedOn", today);
        if (await this.AskAsync(Texts.Get("app.battery.title"), Texts.Get("app.battery.text"), Texts.Get("app.battery.allow"), Texts.Get("app.cancel"), Icons.BatteryAlert))
            BatteryOptimization.RequestExemption(context);
#else
        await Task.CompletedTask;
#endif
    }

    private static void StartTrackingService()
    {
#if ANDROID
        TrackingService.Start(Android.App.Application.Context);
#elif IOS
        IosTrackingService.Start();
#endif
    }

    internal static void StopTrackingService()
    {
#if ANDROID
        TrackingService.Stop(Android.App.Application.Context);
#elif IOS
        IosTrackingService.Stop();
#endif
    }

    private async void OnRefreshing(object? sender, EventArgs e)
    {
        await TrackingHost.SyncQuietlyAsync();
        await LoadWorkAsync();
        RenderShift();
        Tabs.Refresh();
        Refresher.IsRefreshing = false;
    }

    // The lists of the role. A list that cannot be read says why and offers to try again; the shift card above works without them.
    private async Task LoadWorkAsync()
    {
        if (_loading)
        {
            _again = true;   // the permissions arrived meanwhile: the lists may be others
            return;
        }
        _loading = true;
        Spinner.IsVisible = Spinner.IsRunning = Work.Children.Count == 0;
        try
        {
            var parts = new List<View>();
            foreach (var place in Tabs.Menu.HomeLists)
            {
                var part = place switch
                {
                    Place.Plan => await PlanPartAsync(),
                    Place.Warehouse => await WarehousePartAsync(),
                    Place.Deliveries => await DeliveriesPartAsync(),
                    _ => await WholesalerPartAsync(),
                };
                if (part is null) return;   // the sign-in has ended
                parts.Add(part);
            }
            Work.Children.Clear();
            foreach (var part in parts) Work.Children.Add(part);
        }
        finally
        {
            _loading = false;
            Spinner.IsVisible = Spinner.IsRunning = false;
        }
        if (!_again) return;
        _again = false;
        await LoadWorkAsync();
    }

    // Heading, number and "show all", then the rows.
    private View Part(Place place, IEnumerable<View> rows, int? count = null)
    {
        var head = new Grid { ColumnDefinitions = { new ColumnDefinition(GridLength.Star), new ColumnDefinition(GridLength.Auto) } };
        head.Add(new Label { Text = Places.Face(place).Text + (count is { } c ? $" ({c})" : ""), VerticalOptions = LayoutOptions.Center }.Styled("SubHeadline"));
        var all = new Button { Text = Texts.Get("app.today.showAll") }.Styled("TextButton").Named(Texts.Get("app.today.showAll") + ": " + Places.Face(place).Text);
        all.Clicked += async (_, _) => await Places.OpenAsync(place, Navigation);
        head.Add(all, 1);
        var stack = new VerticalStackLayout { Spacing = 10, Children = { head } };
        foreach (var row in rows) stack.Children.Add(row);
        return stack;
    }

    private async Task<View?> PlanPartAsync()
    {
        TrackingHost.GetOrCreate();
        if (TrackingHost.VisitsApi is not { } api) return SessionEnded();
        _plan ??= new DailyPlan(api, TimeProvider.System, TrackingHost.Store);
        try
        {
            using var cts = new CancellationTokenSource(TimeSpan.FromSeconds(30));
            await _plan.LoadAsync(cts.Token);
        }
        catch (OperationCanceledException)
        {
            return Part(Place.Plan, [Ui.Card(Ui.Failed(Texts.Get("app.timeout"), LoadWorkAsync))]);
        }
        if (_plan.Error == PlanLoadStatus.SessionExpired) return SessionEnded();
        var visits = _plan.Visits;
        _progress = null;
        if (visits.Count == 0)
            return Part(Place.Plan, [Ui.Card(_plan.State == DailyPlanState.Error ? Ui.Failed(_plan.Message ?? "", LoadWorkAsync) : Ui.State(Icons.EventNote, _plan.Message ?? ""))]);

        var outbox = TrackingHost.Outbox;
        bool Waits(PlannedVisit v) => outbox?.HasPending(v.Id) == true;
        var statuses = visits.Select(v => Waits(v) ? VisitLifecycle.LocalStatus(outbox!, v) : v.Status).ToList();
        var progress = _progress = PlanProgress.Of(statuses);
        var rows = new List<View> { ProgressCard(progress) };
        if (_plan.Message is { } message) rows.Add(new Label { Text = message, FontSize = 13 }.Tint(Tone.Warning));
        if (progress.Left.Count == 0) rows.Add(Ui.Card(Ui.State(Icons.TaskAlt, Texts.Get("app.today.allDone"))));
        foreach (var i in progress.Left.Take(Shown)) rows.Add(VisitCard(api, visits[i], i + 1, statuses[i], Waits(visits[i])));
        return Part(Place.Plan, rows);
    }

    private static Border ProgressCard(PlanProgress progress)
    {
        var line = new Grid { ColumnDefinitions = { new ColumnDefinition(GridLength.Star), new ColumnDefinition(GridLength.Auto) } };
        line.Add(new Label { Text = Texts.Get("app.today.visits", ("done", progress.Done), ("total", progress.Total)), FontFamily = "VazirmatnSemibold", FontSize = 14 });
        line.Add(new Label { Text = Texts.Get("app.today.left", ("count", progress.Left.Count)), FontSize = 13, VerticalOptions = LayoutOptions.Center }.Tint("Muted"), 1);
        var bar = new Grid { ColumnDefinitions = { new ColumnDefinition(new GridLength(progress.Share, GridUnitType.Star)), new ColumnDefinition(new GridLength(1 - progress.Share, GridUnitType.Star)) }, HeightRequest = 8 };
        Border Pill(string token) => new Border { StrokeThickness = 0, Padding = 0, HeightRequest = 8, StrokeShape = new Microsoft.Maui.Controls.Shapes.RoundRectangle { CornerRadius = 4 } }.Tint(BackgroundColorProperty, token);
        var back = Pill("Outline");
        Grid.SetColumnSpan(back, 2);
        bar.Add(back);
        if (progress.Done > 0) bar.Add(Pill("Success"));
        return Ui.Card(new VerticalStackLayout { Spacing = 10, Children = { line, bar } }, Ui.Large);
    }

    private Border VisitCard(IVisitsApiClient api, PlannedVisit visit, int number, string status, bool waiting)
    {
        var name = string.IsNullOrWhiteSpace(visit.CustomerName) ? Texts.Get("app.customer") : visit.CustomerName!;
        var details = DailyPlan.TypeLabel(visit.VisitType) + (visit.Priority == "high" ? " · " + Texts.Get("app.plan.highPriority") : "") + (visit.IsUnplanned ? " · " + Texts.Get("app.plan.unplanned") : "") + DailyPlan.PlanNotes(visit);
        var card = Ui.WorkCard(number.ToString(), name, visit.CustomerCode, details, visit.PlannedTime?.ToString("HH:mm") ?? Texts.Get("app.plan.anyTime"),
            DailyPlan.StatusLabel(status) + (waiting ? " · " + Texts.Get("app.plan.waiting") : ""), StatusTones.ForVisit(status));
        return card.OnTap(() => Navigation.PushAsync(new VisitDetailsPage(new VisitLifecycle(api, visit, new MauiLocationSource(), outbox: TrackingHost.Outbox))));
    }

    // Reads a list for this page: null = the sign-in has ended, otherwise the part with its rows, the empty state or the reason it failed.
    private async Task<View?> ListPartAsync<T>(Place place, bool ready, Func<CancellationToken, Task<(VisitActionResult Result, IReadOnlyList<T> Items)>> read, string none, Func<T, View> row)
    {
        if (!ready) return SessionEnded();
        VisitActionResult result;
        IReadOnlyList<T> items;
        try
        {
            using var cts = new CancellationTokenSource(TimeSpan.FromSeconds(30));
            (result, items) = await read(cts.Token);
        }
        catch (OperationCanceledException)
        {
            (result, items) = (VisitActionResult.NetworkError, []);
        }
        if (result == VisitActionResult.SessionExpired) return SessionEnded();
        if (result != VisitActionResult.Success) return Part(place, [Ui.Card(Ui.Failed(VisitLifecycle.Describe(result) ?? "", LoadWorkAsync))]);
        return items.Count == 0 ? Part(place, [Ui.Card(Ui.Empty(none))]) : Part(place, items.Take(Shown).Select(row), items.Count);
    }

    private Task<View?> WarehousePartAsync() => ListPartAsync(Place.Warehouse, TrackingHost.WarehouseApi is not null, c => TrackingHost.WarehouseApi!.GetOrdersAsync("", c), Texts.Get("app.warehouse.none"),
        o => Ui.WorkCard(null, o.CustomerName, o.Number, o.WarehouseName, Ui.When(o.CreatedAt), Texts.Get("app.warehouse.status." + o.Status), StatusTones.ForOrder(o.Status))
            .OnTap(() => Navigation.PushAsync(new WarehouseOrderPage(o.Id))));

    private Task<View?> DeliveriesPartAsync() => ListPartAsync(Place.Deliveries, TrackingHost.DeliveryApi is not null, c => TrackingHost.DeliveryApi!.GetOrdersAsync("", c), Texts.Get("app.delivery.none"),
        o => Ui.WorkCard(null, o.CustomerName, o.Number, "", Ui.When(o.CreatedAt), Texts.Get("app.delivery.status." + o.Status), StatusTones.ForOrder(o.Status))
            .OnTap(() => Navigation.PushAsync(new DeliveryPage(o.Id))));

    // The officer's work (sent, print, Excel) is on the whole page; a row here opens it.
    private Task<View?> WholesalerPartAsync() => ListPartAsync(Place.Wholesaler, TrackingHost.WholesalerApi is not null, async c =>
        {
            var (result, orders) = await TrackingHost.WholesalerApi!.GetOrdersAsync(null, c);
            return (result, (IReadOnlyList<WholesalerOrderItem>)orders.Where(o => o.Status == "placed").ToList());
        }, Texts.Get("app.wholesaler.none"),
        o => Ui.WorkCard(null, o.CustomerName, o.Number, o.WholesalerName, Ui.When(o.CreatedAt), Texts.Get("app.warehouse.status.placed"), Tone.Warning)
            .OnTap(() => Places.OpenAsync(Place.Wholesaler, Navigation)));

    private static View? SessionEnded()
    {
        AppLanguage.ShowRoot(new MainPage());
        return null;
    }
}
