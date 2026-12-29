using LifeDrop.Mobile.Visits;
using Xunit;

namespace LifeDrop.Mobile.Visits.Tests;

// The step bar of the visit page (plan step 5.144-3).
public class VisitStepsDoneTests
{
    [Theory]
    [InlineData("Planned", 0)]
    [InlineData("EnRoute", 1)]
    [InlineData("Arrived", 2)]
    [InlineData("InVisit", 3)]
    [InlineData("Completed", 4)]
    public void TheStepsBehindFollowTheStatus(string status, int done) => Assert.Equal(done, VisitLifecycle.StepsDone(status));

    [Theory]
    [InlineData("Failed")]
    [InlineData("Cancelled")]
    public void AVisitThatLeftTheLineHasNoBar(string status) => Assert.Null(VisitLifecycle.StepsDone(status));
}
