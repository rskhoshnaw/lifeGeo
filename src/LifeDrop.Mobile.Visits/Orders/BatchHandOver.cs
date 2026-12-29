namespace LifeDrop.Mobile.Visits;

// Several ready orders to one driver (plan step 5.144-12), one by one as the web panel does, with the answer of each. Without a session or internet the rest is not tried
// (Result null), so the user sees what is still to do.
public static class BatchHandOver
{
    public static async Task<IReadOnlyList<(Guid OrderId, VisitActionResult? Result)>> RunAsync(IReadOnlyList<Guid> orders, Func<Guid, Task<VisitActionResult>> handOver)
    {
        var done = new List<(Guid, VisitActionResult?)>();
        var stopped = false;
        foreach (var order in orders)
        {
            VisitActionResult? result = stopped ? null : await handOver(order);
            done.Add((order, result));
            stopped |= result is VisitActionResult.SessionExpired or VisitActionResult.NetworkError;
        }
        return done;
    }
}
