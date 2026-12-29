namespace LifeDrop.Mobile.Appearance;

// Everything the old home page opened, plus the transfers (they were a button inside the stock page).
public enum Place
{
    Plan, NewCustomer, Customers, Map, Products, Order, Payments, Returns, Lapsed, FollowUps, Targets, Kpi, PlanTemplates, Marketing,
    Warehouse, Stock, Transfers, Deliveries, Wholesaler, Pending, Account, Telegram, Feedback, Drafts, Notifications,
}

public enum AppTab { Home, Customers, Map, Products, Stock, Transfers, Pending, Telegram, Feedback, Account, More }

public enum MenuGroup { Work, Sales, Warehouse, Phone, Help }

// Where each work of the app stands (plan step 5.144, docs/MOBILE-DESIGN.md section 2): the bottom bar, the first tab and "More". Who may see what is exactly the rule the old home page had;
// this class only decides the place, so nothing a user could open can get lost.
public sealed class AppMenu(Func<string, bool> has, IReadOnlySet<string> hiddenModules)
{
    private bool Module(string name) => !hiddenModules.Contains(name);

    public bool Allows(Place place) => place switch
    {
        Place.Plan => has("visits.plan") || has("visits.write"),
        Place.NewCustomer => has("customers.write"),
        Place.Customers or Place.Map => has("customers.read"),
        Place.Products => Module("catalog"),
        Place.Order or Place.Drafts => Module("orders") && has("orders.create"),
        Place.Payments => Module("payments") && has("payments.record"),
        Place.Returns => Module("orders") && has("returns.create"),
        Place.Lapsed => Module("orders") && has("customers.read") && has("orders.read"),
        Place.FollowUps => Module("followups") && (has("followups.create") || has("followups.read")),
        Place.Targets or Place.Kpi or Place.PlanTemplates => has("visits.plan"),
        Place.Marketing => has("marketing.use"),
        Place.Warehouse or Place.Stock or Place.Transfers => Module("warehouse") && has("warehouse.work"),
        Place.Deliveries => Module("warehouse") && has("delivery.work"),
        Place.Wholesaler => Module("warehouse") && has("wholesaler.work"),
        _ => true,
    };

    // The bottom bar: at most five. People who work with customers get customers, map and products; warehouse people the stock, the transfers and what waits on the phone. A driver or an officer who has
    // nothing but the first tab and what everybody has gets the four of those in the bar, and no "More"; the products are then a shortcut on the first tab, the language, the help and the way out in "My account".
    public IReadOnlyList<AppTab> Tabs
    {
        get
        {
            var tabs = new List<AppTab> { AppTab.Home };
            if (Allows(Place.Customers))
            {
                tabs.Add(AppTab.Customers);
                tabs.Add(AppTab.Map);
                if (Allows(Place.Products)) tabs.Add(AppTab.Products);
            }
            else if (Allows(Place.Stock))
            {
                tabs.Add(AppTab.Stock);
                tabs.Add(AppTab.Transfers);
                tabs.Add(AppTab.Pending);
            }
            else if (HomeName is Place.Deliveries or Place.Wholesaler && Enum.GetValues<Place>().Where(Allows).All(p => p == HomeName || p == Place.Products || p == Place.Notifications || Everybody.Any(t => PlaceOf(t) == p)))
                return [AppTab.Home, .. Everybody];
            tabs.Add(AppTab.More);
            return tabs;
        }
    }

    private static readonly AppTab[] Everybody = [AppTab.Pending, AppTab.Telegram, AppTab.Feedback, AppTab.Account];

    // The lists on the first tab under the shift card, the main work of the role first.
    public IReadOnlyList<Place> HomeLists => new[] { Place.Plan, Place.Warehouse, Place.Deliveries, Place.Wholesaler }.Where(Allows).ToList();

    // The first tab carries the name of the role's own work.
    public Place? HomeName => HomeLists.Count > 0 && HomeLists[0] != Place.Plan ? HomeLists[0] : null;

    // The round shortcuts of the first tab.
    public IReadOnlyList<Place> Shortcuts => (Tabs.Contains(AppTab.More) ? new[] { Place.Order, Place.NewCustomer, Place.Payments, Place.Lapsed } : [Place.Products]).Where(Allows).ToList();

    private static readonly (MenuGroup Group, Place[] Places)[] Groups =
    [
        (MenuGroup.Work, [Place.Plan, Place.FollowUps, Place.Targets, Place.Kpi, Place.PlanTemplates]),
        (MenuGroup.Sales, [Place.Order, Place.Drafts, Place.Payments, Place.Returns, Place.Lapsed, Place.NewCustomer, Place.Marketing, Place.Products]),
        (MenuGroup.Warehouse, [Place.Warehouse, Place.Stock, Place.Transfers, Place.Deliveries, Place.Wholesaler]),
        (MenuGroup.Phone, [Place.Notifications, Place.Pending, Place.Account, Place.Telegram]),
        (MenuGroup.Help, [Place.Feedback]),
    ];

    // "More": all the rest in groups; what has its own tab is not repeated.
    public IReadOnlyList<(MenuGroup Group, IReadOnlyList<Place> Places)> More
    {
        get
        {
            if (!Tabs.Contains(AppTab.More)) return [];
            var tabs = Tabs.Select(PlaceOf).ToHashSet();
            return Groups.Select(g => (g.Group, Places: (IReadOnlyList<Place>)g.Places.Where(p => Allows(p) && !tabs.Contains(p)).ToList())).Where(g => g.Places.Count > 0).ToList();
        }
    }

    public static Place? PlaceOf(AppTab tab) => tab switch
    {
        AppTab.Customers => Place.Customers,
        AppTab.Map => Place.Map,
        AppTab.Products => Place.Products,
        AppTab.Stock => Place.Stock,
        AppTab.Transfers => Place.Transfers,
        AppTab.Pending => Place.Pending,
        AppTab.Telegram => Place.Telegram,
        AppTab.Feedback => Place.Feedback,
        AppTab.Account => Place.Account,
        _ => null,
    };
}

// "5 of 12 visits" on the first tab. A cancelled visit does not count; a failed one is done with but not completed.
public sealed record PlanProgress(int Done, int Total, IReadOnlyList<int> Left)
{
    public double Share => Total == 0 ? 0 : (double)Done / Total;

    // The statuses in the order of the plan; Left holds the positions of the visits still to do.
    public static PlanProgress Of(IReadOnlyList<string> statuses) => new(
        statuses.Count(s => s == "Completed"),
        statuses.Count(s => s != "Cancelled"),
        Enumerable.Range(0, statuses.Count).Where(i => statuses[i] is not ("Completed" or "Failed" or "Cancelled")).ToList());
}
