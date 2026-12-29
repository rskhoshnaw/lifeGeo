using LifeDrop.Mobile.Appearance;
using LifeDrop.Mobile.Localization;

namespace LifeDrop.Mobile;

// Icon, name and page of every work of the app (the place itself is decided by AppMenu).
public static class Places
{
    public static (string Glyph, string Text) Face(Place place) => place switch
    {
        Place.Plan => (Icons.EventNote, Texts.Get("app.home.plan")),
        Place.NewCustomer => (Icons.PersonAdd, Texts.Get("app.home.newCustomer")),
        Place.Customers => (Icons.Storefront, Texts.Get("app.home.customers")),
        Place.Map => (Icons.Map, Texts.Get("app.home.map")),
        Place.Products => (Icons.Inventory2, Texts.Get("app.home.products")),
        Place.Order => (Icons.AddShoppingCart, Texts.Get("app.home.order")),
        Place.Notifications => (Icons.Notifications, Texts.Get("web.notifications.title")),
        Place.Drafts => (Icons.Description, Texts.Get("app.drafts.title")),
        Place.Payments => (Icons.Payments, Texts.Get("app.home.payments")),
        Place.Returns => (Icons.AssignmentReturn, Texts.Get("app.home.returns")),
        Place.Lapsed => (Icons.HourglassEmpty, Texts.Get("app.home.lapsed")),
        Place.FollowUps => (Icons.EventRepeat, Texts.Get("app.home.followups")),
        Place.Targets => (Icons.Flag, Texts.Get("app.home.targets")),
        Place.Kpi => (Icons.Monitoring, Texts.Get("app.home.kpi")),
        Place.PlanTemplates => (Icons.CalendarMonth, Texts.Get("app.home.planTemplates")),
        Place.Marketing => (Icons.Campaign, Texts.Get("app.home.marketing")),
        Place.Warehouse => (Icons.ReceiptLong, Texts.Get("app.home.warehouse")),
        Place.Stock => (Icons.Warehouse, Texts.Get("app.home.stock")),
        Place.Transfers => (Icons.SwapHoriz, Texts.Get("app.transfers.title")),
        Place.Deliveries => (Icons.LocalShipping, Texts.Get("app.home.deliveries")),
        Place.Wholesaler => (Icons.ReceiptLong, Texts.Get("app.home.wholesaler")),
        Place.Pending => (Icons.CloudUpload, Texts.Get("app.pending.title")),
        Place.Account => (Icons.AccountCircle, Texts.Get("app.home.account")),
        Place.Telegram => (Icons.Send, Texts.Get("app.home.telegram")),
        _ => (Icons.RateReview, Texts.Get("app.home.feedback")),
    };

    // The colour of the icon in the menu: money green, waiting or missing things yellow, the rest in the theme colour.
    public static Tone? ToneOf(Place place) => place switch
    {
        Place.Payments or Place.Targets => Tone.Success,
        Place.Returns or Place.Lapsed => Tone.Warning,
        Place.FollowUps or Place.Kpi or Place.PlanTemplates => Tone.Visit,
        _ => null,
    };

    public static Task OpenAsync(Place place, INavigation navigation) => place == Place.Order ? OrderEntry.StartAsync(navigation) : navigation.PushAsync(place switch
    {
        Place.Plan => new DailyPlanPage(),
        Place.NewCustomer => new NewCustomerPage(),
        Place.Customers => new CustomersListPage(),
        Place.Map => new CustomersMapPage(),
        Place.Products => new ProductsPage(),
        Place.Notifications => new NotificationsPage(),
        Place.Drafts => new OrderDraftsPage(),
        Place.Payments => new MyPaymentsPage(),
        Place.Returns => new MyReturnsPage(),
        Place.Lapsed => new LapsedCustomersPage(),
        Place.FollowUps => new MyFollowUpsPage(),
        Place.Targets => new MyTargetsPage(),
        Place.Kpi => new MyKpiPage(),
        Place.PlanTemplates => new PlanTemplatesPage(),
        Place.Marketing => new MarketingPage(),
        Place.Warehouse => new WarehouseOrdersPage(),
        Place.Stock => new WarehouseStockPage(),
        Place.Transfers => new TransfersPage(),
        Place.Deliveries => new DeliveriesPage(),
        Place.Wholesaler => new WholesalerOrdersPage(),
        Place.Pending => new PendingWorkPage(),
        Place.Account => new AccountPage(),
        Place.Telegram => new TelegramPage(),
        _ => new FeedbackPage(),
    });
}
