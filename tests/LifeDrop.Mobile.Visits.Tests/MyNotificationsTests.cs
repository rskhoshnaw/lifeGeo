using LifeDrop.Mobile.Appearance;
using LifeDrop.Mobile.Localization;
using LifeDrop.Mobile.Visits;
using Xunit;

namespace LifeDrop.Mobile.Visits.Tests;

// My messages, what comes to the phone, and my own commission (plan step 5.144-13).
public class MyNotificationsTests
{
    private static MyNotification Of(string kind, string entity = "x", string? code = null) => new(Guid.NewGuid(), kind, entity, null, code, null, DateTimeOffset.UnixEpoch, null);

    // Every kind the user can mute, and the two that always come, has a text in the list, with no hole left in it.
    [Fact]
    public void EveryKindHasItsOwnWords()
    {
        foreach (var kind in NotificationRules.Groups.SelectMany(g => g.Kinds).Append("manager.message").Append("tracking.stopped"))
        {
            var (key, args) = NotificationRules.Text(Of(kind, "5", "C-1"), "someone", "a customer");
            var text = Texts.Get(key, args);
            Assert.NotEqual(key, text);
            Assert.DoesNotContain("{", text);
        }
    }

    [Fact]
    public void AGroupIsMutedAndUnmutedAsAWhole()
    {
        var off = NotificationRules.Muted(["feedback.new"], ["return.new", "return.decided"], on: false);
        Assert.Equal(["feedback.new", "return.new", "return.decided"], off);
        Assert.Equal(["feedback.new"], NotificationRules.Muted(off, ["return.new", "return.decided"], on: true));
    }

    [Fact]
    public void OnlyMyOwnCommissionIsShown()
    {
        MyCommission[] rows = [new("me@example.com", "sales", 2, "USD", 100, 2), new("other@example.com", "sales", 2, "USD", 900, 18)];

        Assert.Equal(100, Assert.Single(NotificationRules.Own(rows, "ME@example.com")).Base);
        Assert.Empty(NotificationRules.Own(rows, null));
    }

    // The messages are for everybody, and a driver keeps his own bottom bar: the bell of the first tab leads to them.
    [Fact]
    public void MessagesDoNotTakeTheDriversBarAway()
    {
        var menu = new AppMenu(p => p == "delivery.work", new HashSet<string>());
        Assert.True(menu.Allows(Place.Notifications));
        Assert.DoesNotContain(AppTab.More, menu.Tabs);
    }
}
