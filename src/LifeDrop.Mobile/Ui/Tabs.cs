using LifeDrop.Mobile.Appearance;
using LifeDrop.Mobile.Localization;

namespace LifeDrop.Mobile;

// The tabs of the app (plan step 5.144). Every tab is an ordinary page at the bottom of the one navigation stack, so the pages work as before (OnAppearing, back, push); changing the tab
// puts the other page there. A tab that was opened once is kept, so the map and the lists do not start again. Which tabs there are: AppMenu.
public static class Tabs
{
    private static readonly Dictionary<AppTab, Page> Open = [];
    private static bool _moving;

    // The bar is drawn again: the permissions arrived, or the number of waiting items changed.
    public static event Action? Changed;

    // Whether the permissions were asked for since this root page opened. Before the first answer the bar shows only the first tab and "More", so a driver does not see the tabs of a seller for a moment;
    // when no answer comes (no internet) everything shows, as before, and the server decides.
    public static bool Asked { get; set; }

    public static AppMenu Menu => MyPermissions.Known || Asked ? new(MyPermissions.Has, CompanyModules.Parse(Preferences.Get("HiddenModules", ""))) : new(_ => false, new HashSet<string> { "catalog" });

    // A new root page (sign-in, sign-out, another language): the kept pages belong to the old one.
    public static void Start(Page root)
    {
        Open.Clear();
        Asked = false;
        if (root is HomePage) Open[AppTab.Home] = Keep(root);
    }

    public static AppTab? TabOf(Page? page) => page is null || !Open.Any(t => t.Value == page) ? null : Open.First(t => t.Value == page).Key;

    public static void Refresh() => Changed?.Invoke();

    public static async Task ShowAsync(AppTab tab)
    {
        if (_moving || Application.Current?.Windows[0].Page is not NavigationPage navigation || navigation.CurrentPage is not { } current || TabOf(current) is not { } from || from == tab) return;
        _moving = true;
        try
        {
            if (!Open.TryGetValue(tab, out var page)) Open[tab] = page = Keep(Create(tab));
            navigation.Navigation.InsertPageBefore(page, current);
            await navigation.Navigation.PopAsync(animated: false);
        }
        finally
        {
            _moving = false;
        }
    }

    private static Page Create(AppTab tab) => tab switch
    {
        AppTab.Customers => new CustomersListPage(),
        AppTab.Map => new CustomersMapPage(),
        AppTab.Products => new ProductsPage(),
        AppTab.Stock => new WarehouseStockPage(),
        AppTab.Transfers => new TransfersPage(),
        AppTab.Pending => new PendingWorkPage(),
        AppTab.Telegram => new TelegramPage(),
        AppTab.Feedback => new FeedbackPage(),
        AppTab.Account => new AccountPage(),
        AppTab.More => new MorePage(),
        _ => new HomePage(),
    };

    // Leaving the stack must not take the native parts of the page away: it comes back.
    private static Page Keep(Page page)
    {
        HandlerProperties.SetDisconnectPolicy(page, HandlerDisconnectPolicy.Manual);
        return page;
    }

    public static (string Glyph, string Text) Face(AppTab tab) => tab switch
    {
        AppTab.Customers => (Icons.Storefront, Texts.Get("app.tab.customers")),
        AppTab.Map => (Icons.Map, Texts.Get("app.tab.map")),
        AppTab.Products => (Icons.Inventory2, Texts.Get("app.tab.products")),
        AppTab.Stock => (Icons.Warehouse, Texts.Get("app.tab.stock")),
        AppTab.Transfers => (Icons.SwapHoriz, Texts.Get("app.tab.transfers")),
        AppTab.Pending => (Icons.CloudUpload, Texts.Get("app.tab.pending")),
        AppTab.Telegram => (Icons.Send, Texts.Get("app.tab.telegram")),
        AppTab.Feedback => (Icons.RateReview, Texts.Get("app.tab.feedback")),
        AppTab.Account => (Icons.AccountCircle, Texts.Get("app.tab.account")),
        AppTab.More => (Icons.Menu, Texts.Get("app.tab.more")),
        _ => Menu.HomeName switch
        {
            Place.Warehouse => (Icons.ReceiptLong, Texts.Get("app.tab.orders")),
            Place.Deliveries => (Icons.LocalShipping, Texts.Get("app.home.deliveries")),
            Place.Wholesaler => (Icons.ReceiptLong, Texts.Get("app.tab.orders")),
            _ => (Icons.Today, Texts.Get("app.tab.today")),
        },
    };

    public static int Waiting => TrackingHost.WorkQueue?.Counts is { } c ? c.Waiting + c.NeedsAttention : 0;
}

// The one navigation stack. The back button of the phone goes from another tab to the first one before it leaves the app.
public sealed class AppNavigation : NavigationPage
{
    public AppNavigation(Page root)
    {
        ChildAdded += (_, e) => OwnTitle(e.Element as Page);
        OwnTitle(root);
        PushAsync(root, animated: false);
    }

    // Android cuts its own title off when the page under it changes without a push, and writes it in another font: there the title is a label of ours.
    private static void OwnTitle(Page? page)
    {
#if ANDROID
        if (page is null || GetTitleView(page) is not null) return;
        var title = new Label { FontSize = 19, FontFamily = "VazirmatnSemibold", FontAutoScalingEnabled = false, VerticalOptions = LayoutOptions.Center, LineBreakMode = LineBreakMode.WordWrap, MaxLines = 2, FlowDirection = AppLanguage.Direction }.Tint("OnHeader");
        title.SetBinding(Label.TextProperty, new Binding(nameof(Title), source: page));
        SetTitleView(page, title);
#endif
    }

    protected override bool OnBackButtonPressed()
    {
        if (Navigation.ModalStack.Count == 0 && Tabs.TabOf(CurrentPage) is { } tab && tab != AppTab.Home)
        {
            _ = Tabs.ShowAsync(AppTab.Home);
            return true;
        }
        return base.OnBackButtonPressed();
    }
}
