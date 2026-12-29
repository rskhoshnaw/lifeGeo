using LifeDrop.Mobile.Visits;
using Xunit;

namespace LifeDrop.Mobile.Visits.Tests;

public class ContactLinksTests
{
    [Theory]
    [InlineData("0750 123 4567", "tel:07501234567")]
    [InlineData("+964 (750) 123-4567", "tel:+9647501234567")]
    [InlineData("٠٧٥٠١٢٣٤٥٦٧", "tel:07501234567")]
    [InlineData("", null)]
    [InlineData("—", null)]
    public void TheDiallerGetsOnlyTheNumber(string phone, string? expected) => Assert.Equal(expected, ContactLinks.Call(phone));

    [Fact]
    public void DirectionsUseTheMapOfThePhone()
    {
        Assert.Equal("geo:36.19,44.01?q=36.19,44.01", ContactLinks.Directions(36.19, 44.01, false));
        Assert.Equal("https://maps.apple.com/?daddr=36.19,44.01", ContactLinks.Directions(36.19, 44.01, true));
    }
}
