using Xunit;
using LifeDrop.Application.Visits;

namespace LifeDrop.Application.Tests.Visits;

// Plan step 5.90: "route" order for a day's visits.
public sealed class RouteOrderTests
{
    private static PlanCandidateRow Row(string code, double? lat, double? lon, string priority = "normal") =>
        new(Guid.NewGuid(), code, code, "Pharmacy", null, null, "none", priority, lat, lon);

    [Fact]
    public void TheNearestOneComesNextAndTheFirstOneStaysFirst()
    {
        // On a line: A (start, the one visited longest ago), then C (near A) before B (far), D beyond C
        var a = Row("A", 36.00, 44.00);
        var b = Row("B", 36.30, 44.00);
        var c = Row("C", 36.05, 44.00);
        var d = Row("D", 36.10, 44.00);
        Assert.Equal(new[] { "A", "C", "D", "B" }, RouteOrder.Arrange(new[] { a, b, c, d }).Select(r => r.Code).ToArray());
    }

    [Fact]
    public void PrioritiesKeepTheirOrderAndCustomersWithoutPositionComeLastInTheirPriority()
    {
        var rows = new[]
        {
            Row("L1", 36.0, 44.0, "low"), Row("N1", 36.0, 44.0), Row("H-no", null, null, "high"), Row("N-no", null, null), Row("H1", 36.0, 44.0, "high"), Row("N2", 36.01, 44.0)
        };
        Assert.Equal(new[] { "H1", "H-no", "N1", "N2", "N-no", "L1" }, RouteOrder.Arrange(rows).Select(r => r.Code).ToArray());
    }

    [Fact]
    public void NothingAndOneRowAreFine()
    {
        Assert.Empty(RouteOrder.Arrange(Array.Empty<PlanCandidateRow>()));
        Assert.Single(RouteOrder.Arrange(new[] { Row("X", null, null) }));
        Assert.True(RouteOrder.Distance(Row("A", 36, 44), Row("B", 36, 44)) < 1);
    }

    [Fact]
    public void RouteIsAKnownOrder() => Assert.Contains("route", PlanGenerator.Orders);
}
