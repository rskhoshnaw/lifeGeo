using LifeDrop.Mobile.Visits;
using Xunit;

namespace LifeDrop.Mobile.Visits.Tests;

public class DocumentCheckLinkTests
{
    [Fact]
    public void TheLinkIsTheCheckPageOfThePanelAndNoneWithoutAPanel()
    {
        Assert.Equal("https://panel.example.com/#/check/abc", DocumentCheckLink.Of("https://panel.example.com/", "abc"));
        Assert.Null(DocumentCheckLink.Of("", "abc"));
    }
}
