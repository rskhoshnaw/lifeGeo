using LifeDrop.Mobile.Visits;
using Xunit;

namespace LifeDrop.Mobile.Visits.Tests;

// The step bar of the warehouse order and the delivery pages (plan step 5.144-5).
public class OrderStepsTests
{
    [Theory]
    [InlineData("placed", 1)]
    [InlineData("preparing", 1)]
    [InlineData("ready", 3)]
    [InlineData("handed_over", 4)]
    [InlineData("on_the_way", 4)]
    public void TheWarehouseStepsBehind(string status, int done) => Assert.Equal(done, OrderSteps.WarehouseDone(status));

    [Theory]
    [InlineData("handed_over", 1)]
    [InlineData("picked_up", 2)]
    [InlineData("on_the_way", 3)]
    [InlineData("delivered", 4)]
    public void TheDeliveryStepsBehind(string status, int done) => Assert.Equal(done, OrderSteps.DeliveryDone(status));

    [Theory]
    [InlineData("delivery_failed")]
    [InlineData("cancelled")]
    public void AnOrderThatLeftTheLineHasNoBar(string status)
    {
        Assert.Null(OrderSteps.WarehouseDone(status));
        Assert.Null(OrderSteps.DeliveryDone(status));
    }
}
