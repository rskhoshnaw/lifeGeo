using LifeDrop.Mobile.Visits;
using Xunit;

namespace LifeDrop.Mobile.Visits.Tests;

// Barcode search and the hand-over of several orders (plan step 5.144-12).
public class ScanAndHandOverTests
{
    [Theory]
    [InlineData("6260001", " 6260001 ", true)]
    [InlineData("abc-12", "ABC-12", true)]
    [InlineData("6260001", "626000", false)]
    [InlineData(null, "6260001", false)]
    [InlineData("", "", false)]
    public void ABarcodeMatchesOnlyAsAWhole(string? ofProduct, string code, bool expected) => Assert.Equal(expected, Barcodes.Matches(ofProduct, code));

    private static readonly Guid[] Orders = [Guid.NewGuid(), Guid.NewGuid(), Guid.NewGuid()];

    [Fact]
    public async Task ARefusedOrderDoesNotStopTheOthers()
    {
        var done = await BatchHandOver.RunAsync(Orders, id => Task.FromResult(id == Orders[0] ? VisitActionResult.Conflict : VisitActionResult.Success));

        Assert.Equal([VisitActionResult.Conflict, VisitActionResult.Success, VisitActionResult.Success], done.Select(d => d.Result!.Value));
    }

    [Theory]
    [InlineData(VisitActionResult.NetworkError)]
    [InlineData(VisitActionResult.SessionExpired)]
    public async Task WithoutInternetOrSessionTheRestIsNotTried(VisitActionResult failure)
    {
        var calls = 0;

        var done = await BatchHandOver.RunAsync(Orders, _ => Task.FromResult(++calls == 1 ? VisitActionResult.Success : failure));

        Assert.Equal(2, calls);
        Assert.Equal([VisitActionResult.Success, failure, null], done.Select(d => d.Result));
    }
}
