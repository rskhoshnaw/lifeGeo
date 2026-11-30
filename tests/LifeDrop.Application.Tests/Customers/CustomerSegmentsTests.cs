using LifeDrop.Application.Customers;
using Xunit;

namespace LifeDrop.Application.Tests.Customers;

// Plan step 5.91: the segments of customers by how often they ordered.
public sealed class CustomerSegmentsTests
{
    private static CustomerSegmentRow Row(string code, int orders, bool old = false, DateTimeOffset? last = null) =>
        new(Guid.NewGuid(), code, code, null, orders, last ?? (orders > 0 ? DateTimeOffset.UtcNow : null), "normal", old);

    [Fact]
    public void TheTopFifthIsATheNextThreeTenthsBTheRestC()
    {
        var rows = Enumerable.Range(1, 10).Select(i => Row($"C{i:00}", 11 - i)).ToList();   // C01 ordered most
        var segments = CustomerSegments.Assign(rows).Select(r => $"{r.Code}{r.Segment}").ToArray();
        Assert.Equal(new[] { "C01A", "C02A", "C03B", "C04B", "C05B", "C06C", "C07C", "C08C", "C09C", "C10C" }, segments);
    }

    [Fact]
    public void NoOrdersMeansNoneAndOnlyAnOldOneIsSuggestedLowAndAIsHigh()
    {
        var result = CustomerSegments.Assign(new[] { Row("A", 5), Row("B", 0, old: true), Row("C", 0, old: false) });
        Assert.Equal(new[] { "A:A:high", "B:none:low", "C:none:normal" }, result.Select(r => $"{r.Code}:{r.Segment}:{r.SuggestedPriority}").ToArray());
        Assert.Empty(CustomerSegments.Assign(Array.Empty<CustomerSegmentRow>()));
    }

    [Fact]
    public void TheSameCountGoesByTheLatestOrderThenTheCode()
    {
        var now = DateTimeOffset.UtcNow;
        var result = CustomerSegments.Assign(new[] { Row("B", 2, last: now.AddDays(-5)), Row("A", 2, last: now.AddDays(-9)), Row("C", 2, last: now.AddDays(-1)) });
        Assert.Equal(new[] { "C", "B", "A" }, result.Select(r => r.Code).ToArray());
        Assert.Equal("A", result[0].Segment);
    }
}
