using LifeDrop.Mobile.Appearance;
using Xunit;

namespace LifeDrop.Mobile.Visits.Tests;

// The colours of the status chips of the payment, follow-up and feedback lists (plan step 5.144-6).
public class ListStatusTonesTests
{
    [Theory]
    [InlineData("confirmed", Tone.Success)]
    [InlineData("collected", Tone.Warning)]
    [InlineData("voided", Tone.Neutral)]
    [InlineData("superseded", Tone.Neutral)]
    public void APayment(string status, Tone tone) => Assert.Equal(tone, StatusTones.ForPayment(status));

    [Theory]
    [InlineData("pending", false, Tone.Warning)]
    [InlineData("in_progress", false, Tone.Visit)]
    [InlineData("pending", true, Tone.Error)]
    [InlineData("in_progress", true, Tone.Error)]
    public void AFollowUp(string status, bool overdue, Tone tone) => Assert.Equal(tone, StatusTones.ForFollowUp(status, overdue));

    [Theory]
    [InlineData("new", Tone.Warning)]
    [InlineData("in_review", Tone.Visit)]
    [InlineData("done", Tone.Success)]
    public void AFeedback(string status, Tone tone) => Assert.Equal(tone, StatusTones.ForFeedback(status));
}
