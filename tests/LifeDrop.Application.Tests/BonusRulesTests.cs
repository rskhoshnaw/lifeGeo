using LifeDrop.Application.Catalog;
using LifeDrop.Application.Orders;
using Xunit;

namespace LifeDrop.Application.Tests;

// Owner request 2026-12-27: the bonus of a line against the product's bonus percentage (plan step 5.101).
public sealed class BonusRulesTests
{
    // Attribute arguments are doubles and converted here (decimal literals are not allowed in attributes).
    [Theory]
    [InlineData(2.0, 20.0, 10.0, false)]   // exactly 10 % is allowed
    [InlineData(3.0, 20.0, 10.0, true)]    // 15 % is over 10 %
    [InlineData(0.0, 20.0, 10.0, false)]   // no bonus: never over
    [InlineData(5.0, 20.0, null, false)]   // no limit set: never over
    [InlineData(1.0, 3.0, 33.34, false)]   // 33.34 % of 3 = 1.0002 units, so 1 is allowed
    [InlineData(1.0, 3.0, 33.32, true)]    // 33.32 % of 3 = 0.9996 units, so 1 is over
    public void OverLimitOnlyWhenBonusIsMoreThanThePercentage(double bonus, double quantity, double? percent, bool expected)
    {
        decimal? limit = percent is null ? null : (decimal?)percent.Value;
        Assert.Equal(expected, BonusRules.IsOverLimit((decimal)bonus, (decimal)quantity, limit));
    }

    [Fact]
    public void OrderLineMarksTheLineFromItsOwnNumbers()
    {
        var line = new OrderLineDto(1, Guid.NewGuid(), "502", "BETAMOX", "piece", 20m, 1843m, 1843m, 36860m, new List<AppliedDiscountDto>(), Bonus: 3m, BonusPercent: 10m);
        Assert.True(line.BonusOverLimit);
        Assert.False((line with { Bonus = 2m }).BonusOverLimit);
    }
}
