using LifeDrop.Mobile.Appearance;
using Xunit;

namespace LifeDrop.Mobile.Visits.Tests;

// The place of every work of the app (plan step 5.144): nothing the old home page opened may get lost, for any role and any switched-off part.
public class AppMenuTests
{
    private static readonly string[] Seller = ["visits.plan", "visits.write", "customers.read", "customers.write", "orders.create", "orders.read", "payments.record", "returns.create", "followups.read", "followups.create"];
    private static readonly string[] Keys = [.. Seller, "marketing.use", "warehouse.work", "delivery.work", "wholesaler.work"];
    private static readonly string[] Modules = ["catalog", "orders", "payments", "followups", "warehouse"];

    private static AppMenu Menu(string[] permissions, params string[] hidden) => new(permissions.Contains, hidden.ToHashSet());

    [Fact]
    public void NothingAUserMayOpenIsLost()
    {
        for (var bits = 0; bits < 1 << Keys.Length; bits++)
        {
            var permissions = Keys.Where((_, i) => (bits & (1 << i)) != 0).ToArray();
            foreach (var hidden in Modules.Select(m => new[] { m }).Append([]))
            {
                var menu = Menu(permissions, hidden);
                var shown = menu.More.SelectMany(g => g.Places).Concat(menu.Tabs.Select(AppMenu.PlaceOf).OfType<Place>()).ToList();
                if (!menu.Tabs.Contains(AppTab.More)) shown.AddRange(menu.Shortcuts.Prepend(menu.HomeName!.Value));   // without "More" the first tab, with its "show all" and shortcuts, is the only way
                if (!menu.Tabs.Contains(AppTab.More)) shown.Add(Place.Notifications);   // and its bell (step 5.144-13)
                Assert.Equal(Enum.GetValues<Place>().Where(menu.Allows), shown.Order());   // each once, and nothing that is not allowed
                Assert.InRange(menu.Tabs.Count, 2, 5);
                Assert.All(menu.HomeLists.Concat(menu.Shortcuts), p => Assert.True(menu.Allows(p)));
            }
        }
    }

    [Fact]
    public void TheBarFollowsTheRole()
    {
        Assert.Equal([AppTab.Home, AppTab.Customers, AppTab.Map, AppTab.Products, AppTab.More], Menu(Seller).Tabs);
        Assert.Equal([AppTab.Home, AppTab.Customers, AppTab.Map, AppTab.More], Menu(Seller, "catalog").Tabs);
        Assert.Equal([AppTab.Home, AppTab.Stock, AppTab.Transfers, AppTab.Pending, AppTab.More], Menu(["warehouse.work"]).Tabs);
        Assert.Equal([AppTab.Home, AppTab.Pending, AppTab.Telegram, AppTab.Feedback, AppTab.Account], Menu(["delivery.work"]).Tabs);
        Assert.Equal([AppTab.Home, AppTab.Pending, AppTab.Telegram, AppTab.Feedback, AppTab.Account], Menu(["wholesaler.work"]).Tabs);
        Assert.Contains(AppTab.More, Menu(["delivery.work", "wholesaler.work"]).Tabs);   // more work than the bar can hold
        Assert.Equal([Place.Products], Menu(["delivery.work"]).Shortcuts);
        Assert.Empty(Menu(["warehouse.work"]).Shortcuts);
        Assert.Equal([AppTab.Home, AppTab.More], Menu([], "catalog").Tabs);   // nothing known yet
    }

    [Fact]
    public void TheFirstTabIsNamedAfterTheWork()
    {
        Assert.Null(Menu(Seller).HomeName);
        Assert.Equal(Place.Warehouse, Menu(["warehouse.work"]).HomeName);
        Assert.Equal(Place.Deliveries, Menu(["delivery.work"]).HomeName);
        Assert.Null(Menu(["customers.read"]).HomeName);
    }

    // The conditions of the old home buttons, word for word.
    [Theory]
    [InlineData(Place.Plan, "visits.write", "")]
    [InlineData(Place.Order, "orders.create", "orders")]
    [InlineData(Place.Payments, "payments.record", "payments")]
    [InlineData(Place.Returns, "returns.create", "orders")]
    [InlineData(Place.Lapsed, "customers.read,orders.read", "orders")]
    [InlineData(Place.FollowUps, "followups.read", "followups")]
    [InlineData(Place.Targets, "visits.plan", "")]
    [InlineData(Place.Marketing, "marketing.use", "")]
    [InlineData(Place.Stock, "warehouse.work", "warehouse")]
    [InlineData(Place.Deliveries, "delivery.work", "warehouse")]
    [InlineData(Place.Wholesaler, "wholesaler.work", "warehouse")]
    public void AWorkNeedsItsPermissionAndItsPart(Place place, string permissions, string module)
    {
        var needed = permissions.Split(',');
        Assert.True(Menu(needed).Allows(place));
        Assert.False(Menu([]).Allows(place));
        foreach (var one in needed) Assert.False(Menu(needed.Where(p => p != one).ToArray()).Allows(place));
        if (module.Length > 0) Assert.False(Menu(needed, module).Allows(place));
    }

    [Fact]
    public void ProgressLeavesOutCancelledVisits()
    {
        var progress = PlanProgress.Of(["Completed", "Failed", "Cancelled", "Planned", "InVisit"]);
        Assert.Equal((1, 4), (progress.Done, progress.Total));
        Assert.Equal([3, 4], progress.Left);
        Assert.Equal(0.25, progress.Share);
        Assert.Equal(0, PlanProgress.Of([]).Share);
    }
}
