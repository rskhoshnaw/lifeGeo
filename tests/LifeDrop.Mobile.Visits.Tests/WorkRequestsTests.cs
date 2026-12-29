using LifeDrop.Mobile.Localization;
using LifeDrop.Mobile.Visits;
using Xunit;

namespace LifeDrop.Mobile.Visits.Tests;

// Approvals of daily work on the phone (plan step 5.144-14).
public class WorkRequestsTests
{
    private static MyWorkRequest Of(string status, bool mine, bool mayDecide, int hour = 0) =>
        new(Guid.NewGuid(), "stock_correction", "x", null, null, null, status, null, DateTimeOffset.UnixEpoch.AddHours(hour), mine, mayDecide, null, 1, 2, "count");

    [Theory]
    [InlineData("submitted", true, false, true)]
    [InlineData("submitted", false, true, true)]
    [InlineData("submitted", false, false, false)]
    [InlineData("approved", true, true, false)]
    public void OnlyWhatWaitsForMeCounts(string status, bool mine, bool mayDecide, bool expected) => Assert.Equal(expected, Of(status, mine, mayDecide).NeedsMe);

    [Fact]
    public void WhatWaitsForMeComesFirstThenTheNewest()
    {
        var sorted = WorkRequests.Sorted([Of("approved", true, false, 5), Of("submitted", false, true, 1), Of("rejected", true, false, 9)]);

        Assert.Equal(["submitted", "rejected", "approved"], sorted.Select(r => r.Status));
    }

    // The two refusals of the server have words of their own, not the general ones.
    [Theory]
    [InlineData(VisitActionResult.ApprovalRequired)]
    [InlineData(VisitActionResult.UnbatchedApprovalRequired)]
    public void ARefusalForAMissingApprovalSaysSo(VisitActionResult result)
    {
        var text = VisitLifecycle.Describe(result);

        Assert.NotEqual(Texts.Get("app.result.ServerError"), text);
        Assert.NotEqual(Texts.Get("app.result.Conflict"), text);
        Assert.DoesNotContain("web.work", text);
    }
}
