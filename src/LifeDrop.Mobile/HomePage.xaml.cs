using LifeDrop.Mobile.Visits;
using LifeDrop.Mobile.Localization;
using LifeDrop.Mobile.Auth;
using LifeDrop.Mobile.Auth.Models;
using LifeDrop.Mobile.Tracking;
using System.Threading.Tasks;
using System.Net.Http;
using System.Threading;
using System;

#if ANDROID
using LifeDrop.Mobile.Auth.Android;
#endif

namespace LifeDrop.Mobile;

public partial class HomePage : ContentPage
{
    public HomePage()
    {
        InitializeComponent();
        FlowDirection = AppLanguage.Direction;
        Title = Texts.Get("app.home.title");
        LanguageItem.Text = AppLanguage.CurrentName;
        WelcomeLabel.Text = Texts.Get("app.home.welcome");
        StatusLabel.Text = Texts.Get("app.login.signedIn");
        PlanBtn.Text = Texts.Get("app.home.plan");
        NewCustomerBtn.Text = Texts.Get("app.home.newCustomer");
        CustomersBtn.Text = Texts.Get("app.home.customers");
        TelegramBtn.Text = Texts.Get("app.home.telegram");
        ProductsBtn.Text = Texts.Get("app.home.products");
        OrderBtn.Text = Texts.Get("app.home.order");
        MapBtn.Text = Texts.Get("app.home.map");
        ReturnsBtn.Text = Texts.Get("app.home.returns");
        LapsedBtn.Text = Texts.Get("app.home.lapsed");
        AccountBtn.Text = Texts.Get("app.home.account");
        WarehouseBtn.Text = Texts.Get("app.home.warehouse");
        StockBtn.Text = Texts.Get("app.home.stock");
        WholesalerBtn.Text = Texts.Get("app.home.wholesaler");
        MarketingBtn.Text = Texts.Get("app.home.marketing");
        PlanTemplatesBtn.Text = Texts.Get("app.home.planTemplates");
        DeliveriesBtn.Text = Texts.Get("app.home.deliveries");
        PaymentsBtn.Text = Texts.Get("app.home.payments");
        FollowUpsBtn.Text = Texts.Get("app.home.followups");
        TargetsBtn.Text = Texts.Get("app.home.targets");
        KpiBtn.Text = Texts.Get("app.home.kpi");
        FeedbackBtn.Text = Texts.Get("app.home.feedback");
        ApplyButtonVisibility();
        RenderPending();
        LogoutBtn.Text = Texts.Get("app.home.logout");
        SupportLabel.Text = Texts.Get("app.support", ("phone", AppConfig.SupportPhone));
        WhatsAppUi.MakeLink(SupportLabel, AppConfig.SupportPhone);
        RenderShift();
    }

    // Parts of the product this company switched off (plan step 4.48) have no button; the warehouse and delivery buttons only for people whose role has those permissions (plan step 5.3).
    private void ApplyButtonVisibility()
    {
        var hidden = CompanyModules.Parse(Preferences.Get("HiddenModules", ""));
        // Buttons a role cannot use (a driver or a warehouse worker has no visits, customers or payments) are not shown; until the permissions are known everything shows.
        ShowButton(PlanBtn, MyPermissions.Has("visits.plan") || MyPermissions.Has("visits.write"));
        ShowButton(NewCustomerBtn, MyPermissions.Has("customers.write"));
        ShowButton(CustomersBtn, MyPermissions.Has("customers.read"));
        ShowButton(PaymentsBtn, CompanyModules.Shows(hidden, "payments") && MyPermissions.Has("payments.record"));
        ShowButton(FollowUpsBtn, CompanyModules.Shows(hidden, "followups") && (MyPermissions.Has("followups.create") || MyPermissions.Has("followups.read")));
        ShowButton(WarehouseBtn, CompanyModules.Shows(hidden, "warehouse") && MyPermissions.Has("warehouse.work"));
        ShowButton(StockBtn, CompanyModules.Shows(hidden, "warehouse") && MyPermissions.Has("warehouse.work"));
        ShowButton(WholesalerBtn, CompanyModules.Shows(hidden, "warehouse") && MyPermissions.Has("wholesaler.work"));
        ShowButton(PlanTemplatesBtn, MyPermissions.Has("visits.plan"));
        ShowButton(MarketingBtn, MyPermissions.Has("marketing.use"));
        ShowButton(DeliveriesBtn, CompanyModules.Shows(hidden, "warehouse") && MyPermissions.Has("delivery.work"));
        ShowButton(ProductsBtn, CompanyModules.Shows(hidden, "catalog"));
        ShowButton(ReturnsBtn, CompanyModules.Shows(hidden, "orders") && MyPermissions.Has("returns.create"));   // customer returns (step 5.54)
        ShowButton(MapBtn, MyPermissions.Has("customers.read"));   // the user's customers on a map (step 5.52)
        ShowButton(OrderBtn, CompanyModules.Shows(hidden, "orders") && MyPermissions.Has("orders.create"));   // taking a customer order (separate from the product gallery)
        ShowButton(LapsedBtn, CompanyModules.Shows(hidden, "orders") && MyPermissions.Has("customers.read") && MyPermissions.Has("orders.read"));   // customers who have not ordered lately (step 5.88)
        ShowButton(TargetsBtn, MyPermissions.Has("visits.plan"));   // the visitors (they plan their own visits)
        ShowButton(KpiBtn, MyPermissions.Has("visits.plan"));       // their own KPIs (plan step 5.29)
        Reflow();
    }

    // The cards in their designed order (row, then column), taken once from the layout.
    private List<Border>? _cards;

    // Hidden cards leave no hole: the visible ones are placed one after the other, two to a row.
    private void Reflow()
    {
        _cards ??= CardsGrid.Children.OfType<Border>().OrderBy(c => Grid.GetRow(c) * 2 + Grid.GetColumn(c)).ToList();
        var visible = _cards.Where(c => c.IsVisible).ToList();
        var rows = Math.Max(1, (visible.Count + 1) / 2);
        if (CardsGrid.RowDefinitions.Count != rows)
        {
            CardsGrid.RowDefinitions.Clear();
            for (var i = 0; i < rows; i++) CardsGrid.RowDefinitions.Add(new RowDefinition(GridLength.Auto));
        }
        for (var i = 0; i < visible.Count; i++)
        {
            Grid.SetRow(visible[i], i / 2);
            Grid.SetColumn(visible[i], i % 2);
        }
    }

    private async Task RefreshPermissionsAsync()
    {
        if (TrackingHost.CustomersApi is not { } api) return;
        try
        {
            using var cts = new CancellationTokenSource(TimeSpan.FromSeconds(10));
            var (result, permissions) = await api.GetMyPermissionsAsync(cts.Token);
            if (result != VisitActionResult.Success) return;
            MyPermissions.Save(permissions);
            ApplyButtonVisibility();
        }
        catch (OperationCanceledException)
        {
            // The kept list stays.
        }
    }

    // The button and the card around it.
    private static void ShowButton(Button button, bool show)
    {
        button.IsVisible = show;
        if (button.Parent is VisualElement card) card.IsVisible = show;
    }

    private async void OnLanguageClicked(object? sender, EventArgs e) => await AppLanguage.ChooseAsync(this, () => new HomePage());

    private void SetBusy(bool isBusy)
    {
        LogoutBtn.IsEnabled = !isBusy;
        PlanBtn.IsEnabled = !isBusy;
        NewCustomerBtn.IsEnabled = !isBusy;
        CustomersBtn.IsEnabled = !isBusy;
        TelegramBtn.IsEnabled = !isBusy;
        ProductsBtn.IsEnabled = !isBusy;
        OrderBtn.IsEnabled = !isBusy;
        MapBtn.IsEnabled = !isBusy;
        ReturnsBtn.IsEnabled = !isBusy;
        AccountBtn.IsEnabled = !isBusy;
        WarehouseBtn.IsEnabled = StockBtn.IsEnabled = !isBusy;
        WholesalerBtn.IsEnabled = !isBusy;
        MarketingBtn.IsEnabled = !isBusy;
        PlanTemplatesBtn.IsEnabled = !isBusy;
        DeliveriesBtn.IsEnabled = !isBusy;
        PaymentsBtn.IsEnabled = !isBusy;
        FollowUpsBtn.IsEnabled = !isBusy;
        PendingBtn.IsEnabled = !isBusy;
        ShiftBtn.IsEnabled = !isBusy;
    }

    protected override async void OnAppearing()
    {
        base.OnAppearing();
        _ = CrashGuard.FlushAsync();   // crash reports of an earlier run go to the company's server
        RenderPending();
        _ = RefreshPermissionsAsync();
        _ = RefreshCompanyWordingAsync();
        // Continue a shift that is still open on the server (app restarted).
        var tracker = TrackingHost.GetOrCreate();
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
        await AppendGateWarningAsync();
        if (tracker is not null) await PushHost.EnsureAsync();   // push token (needs Firebase; does nothing without it)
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
            using var cts = new CancellationTokenSource(TimeSpan.FromSeconds(30));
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
                var status = await tracker.StartAsync(cts.Token);
                if (status == ShiftCallStatus.Success) StartTrackingService();
                else ShowShiftError(status);
            }
            else
            {
                if (!await DisplayAlertAsync(Texts.Get("app.home.endShift"), Texts.Get("app.home.endShiftQuestion"), Texts.Get("app.home.endShift"), Texts.Get("app.cancel"))) return;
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
        ShiftStatusLabel.Text = on ? Texts.Get("app.home.shiftOn", ("time", tracker!.Shift!.StartedAt.ToOffset(TimeSpan.FromHours(3)).ToString("HH:mm"))) : Texts.Get("app.home.shiftOff");
        ShiftBtn.Text = Texts.Get(on ? "app.home.endShift" : "app.home.startShift");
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
        if (await DisplayAlertAsync(Texts.Get("app.gate.title"), Texts.Get("app.gate.text") + "\n\n" + MissingList(missing), Texts.Get("app.gate.openSettings"), Texts.Get("app.gate.close")))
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
        if (await DisplayAlertAsync(Texts.Get("app.battery.title"), Texts.Get("app.battery.text"), Texts.Get("app.battery.allow"), Texts.Get("app.cancel")))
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

    private static void StopTrackingService()
    {
#if ANDROID
        TrackingService.Stop(Android.App.Application.Context);
#elif IOS
        IosTrackingService.Stop();
#endif
    }

    private async void OnTargetsClicked(object? sender, EventArgs e) => await Navigation.PushAsync(new MyTargetsPage());
    private async void OnKpiClicked(object? sender, EventArgs e) => await Navigation.PushAsync(new MyKpiPage());
    private async void OnFeedbackClicked(object? sender, EventArgs e) => await Navigation.PushAsync(new FeedbackPage());

    private async void OnPlanClicked(object? sender, EventArgs e) => await Navigation.PushAsync(new DailyPlanPage());

    private async void OnStockClicked(object? sender, EventArgs e) => await Navigation.PushAsync(new WarehouseStockPage());
    private async void OnWarehouseClicked(object? sender, EventArgs e) => await Navigation.PushAsync(new WarehouseOrdersPage());

    private async void OnWholesalerClicked(object? sender, EventArgs e) => await Navigation.PushAsync(new WholesalerOrdersPage());

    private async void OnPlanTemplatesClicked(object? sender, EventArgs e) => await Navigation.PushAsync(new PlanTemplatesPage());

    private async void OnMarketingClicked(object? sender, EventArgs e) => await Navigation.PushAsync(new MarketingPage());

    private async void OnDeliveriesClicked(object? sender, EventArgs e) => await Navigation.PushAsync(new DeliveriesPage());

    private async void OnPaymentsClicked(object? sender, EventArgs e) => await Navigation.PushAsync(new MyPaymentsPage());

    private async void OnFollowUpsClicked(object? sender, EventArgs e) => await Navigation.PushAsync(new MyFollowUpsPage());

    private async void OnPendingClicked(object? sender, EventArgs e) => await Navigation.PushAsync(new PendingWorkPage());

    // "On the phone (3)": the work kept for the internet; refused items are counted apart so they are not missed.
    private void RenderPending()
    {
        var counts = TrackingHost.WorkQueue?.Counts ?? new LifeDrop.Mobile.Offline.WorkCounts(0, 0, 0);
        PendingBtn.Text = counts.NeedsAttention > 0
            ? Texts.Get("app.pending.buttonAttention", ("waiting", counts.Waiting), ("attention", counts.NeedsAttention))
            : Texts.Get("app.pending.button", ("waiting", counts.Waiting));
    }

    private async void OnNewCustomerClicked(object? sender, EventArgs e) => await Navigation.PushAsync(new NewCustomerPage());

    private async void OnCustomersClicked(object? sender, EventArgs e) => await Navigation.PushAsync(new CustomersListPage());

    private async void OnAccountClicked(object? sender, EventArgs e) => await Navigation.PushAsync(new AccountPage());

    private async void OnProductsClicked(object? sender, EventArgs e) => await Navigation.PushAsync(new ProductsPage());

    private async void OnReturnsClicked(object? sender, EventArgs e) => await Navigation.PushAsync(new MyReturnsPage());
    private async void OnLapsedClicked(object? sender, EventArgs e) => await Navigation.PushAsync(new LapsedCustomersPage());

    private async void OnMapClicked(object? sender, EventArgs e) => await Navigation.PushAsync(new CustomersMapPage());

    private async void OnOrderClicked(object? sender, EventArgs e) => await OrderEntry.StartAsync(Navigation);

    private async void OnTelegramClicked(object? sender, EventArgs e) => await Navigation.PushAsync(new TelegramPage());

    private async void OnLogoutClicked(object sender, EventArgs e)
    {
        // Steps or points not yet sent are lost at logout; say so first.
        var unsent = (TrackingHost.Outbox?.Counts is { } c ? c.Local + c.Sent : 0) + (TrackingHost.Tracker?.QueuedPoints ?? 0);
        var question = unsent > 0
            ? Texts.Get("app.home.logoutUnsent", ("count", unsent))
            : Texts.Get("app.home.logoutQuestion");
        bool confirm = await DisplayAlertAsync(Texts.Get("app.home.logout"), question, Texts.Get("app.yes"), Texts.Get("app.no"));
        if (!confirm) return;

        SetBusy(true);
        // An open shift is ended before logout; tracking never continues without a signed-in user.
        if (TrackingHost.Tracker is { State: ShiftState.On } tracker)
        {
            using var endCts = new CancellationTokenSource(TimeSpan.FromSeconds(20));
            try { await tracker.EndAsync(endCts.Token); } catch (OperationCanceledException) { }
        }
        StopTrackingService();
        await PushHost.RemoveAsync();   // the server stops pushing to this phone for this user
        TrackingHost.Reset();
        StatusLabel.Text = Texts.Get("app.home.loggingOut");

        try
        {
            var url = Preferences.Get("ApiUrl", "");
            if (string.IsNullOrEmpty(url))
            {
                StatusLabel.Text = Texts.Get("app.home.urlMissing");
                SetBusy(false);
                return;
            }

            var client = new HttpClient { BaseAddress = new Uri(url) };
            var apiClient = new AuthApiClient(client);

#if ANDROID
            var store = new AndroidSecureCredentialStore(Android.App.Application.Context);
#elif IOS
            ISecureCredentialStore store = new IosSecureCredentialStore();
#else
            ISecureCredentialStore store = null!;
#endif
            var coord = new LogoutCoordinator(apiClient, store);
            using var cts = new CancellationTokenSource(TimeSpan.FromSeconds(15));

            var result = await coord.LogoutAsync(cts.Token);
            if (result.Status == AuthStatus.Success)
            {
                // Return to login screen
                AppLanguage.ShowRoot(new MainPage());
            }
            else
            {
                StatusLabel.Text = Texts.Get("app.home.logoutFailed");
            }
        }
        catch (OperationCanceledException)
        {
            StatusLabel.Text = Texts.Get("app.timeout");
        }
        catch
        {
            StatusLabel.Text = Texts.Get("app.home.logoutFailed");
        }
        finally
        {
            SetBusy(false);
        }
    }
}
