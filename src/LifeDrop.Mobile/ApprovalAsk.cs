using LifeDrop.Mobile.Appearance;
using LifeDrop.Mobile.Localization;
using LifeDrop.Mobile.Visits;

namespace LifeDrop.Mobile;

// The server said somebody else has to agree (plan step 5.144-14): ask for a reason and send the request. Null: the user did not send it.
public static class ApprovalAsk
{
    public static async Task<VisitActionResult?> SendAsync(Page page, NewWorkRequest request, VisitActionResult why)
    {
        var reason = await page.WriteAsync(VisitLifecycle.Describe(why) ?? "", Texts.Get("web.work.reason"), 500);
        if (reason is null || TrackingHost.AccountApi is not { } api) return null;
        VisitActionResult result;
        try
        {
            using var cts = new CancellationTokenSource(TimeSpan.FromSeconds(20));
            result = await api.AskApprovalAsync(request with { Reason = string.IsNullOrWhiteSpace(reason) ? null : reason.Trim() }, cts.Token);
        }
        catch (OperationCanceledException)
        {
            result = VisitActionResult.NetworkError;
        }
        if (result == VisitActionResult.SessionExpired) AppLanguage.ShowRoot(new MainPage());
        return result;
    }
}
