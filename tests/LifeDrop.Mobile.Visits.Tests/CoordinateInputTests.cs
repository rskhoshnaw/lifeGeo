using Xunit;

namespace LifeDrop.Mobile.Visits.Tests;

// Plan step 5.106: a position typed or pasted into one box.
public class CoordinateInputTests
{
    [Theory]
    [InlineData("36.1911, 44.0092", 36.1911, 44.0092)]
    [InlineData("36.1911 44.0092", 36.1911, 44.0092)]
    [InlineData("  36.1911;44.0092  ", 36.1911, 44.0092)]
    [InlineData("-33.5,-70.25", -33.5, -70.25)]
    [InlineData("٣٦٫١٩١١، ٤٤٫٠٠٩٢", 36.1911, 44.0092)]     // Arabic-Indic digits and marks
    [InlineData("۳۶.۱۹۱۱ ۴۴.۰۰۹۲", 36.1911, 44.0092)]       // Persian digits
    public void ReadsLatitudeThenLongitude(string text, double lat, double lon)
    {
        Assert.True(CoordinateInput.TryParse(text, out var a, out var b));
        Assert.Equal((lat, lon), (a, b));
    }

    [Theory]
    [InlineData("")]
    [InlineData(null)]
    [InlineData("36.19")]                 // one number
    [InlineData("36.19, 44.00, 5")]       // three
    [InlineData("north, east")]
    [InlineData("91, 44")]                // latitude out of range
    [InlineData("36, 181")]               // longitude out of range
    [InlineData("NaN, 44")]
    public void RefusesAnythingElse(string? text)
    {
        Assert.False(CoordinateInput.TryParse(text, out var a, out var b));
        Assert.Equal((0d, 0d), (a, b));       // nothing is half-read
    }
}
