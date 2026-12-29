namespace LifeDrop.Mobile.Visits;

// Daily work that needs somebody's approval (plan step 5.144-14; the server since 5.170): what the server lists, and what a warehouse worker sends.
public sealed record MyWorkLine(string Code, string? Name, string Currency, decimal Debit, decimal Credit);

public sealed record MyWorkRequest(Guid Id, string Kind, string Title, decimal? Amount, string? Currency, string? Reason, string Status, string? RequestedBy, DateTimeOffset RequestedAt,
    bool Mine, bool MayDecide, decimal? Percent, decimal? From, decimal? To, string? Action, string? Note = null, IReadOnlyList<MyWorkLine>? Lines = null)
{
    // Waiting, and this user can do something about it: decide it, or take his own back.
    public bool NeedsMe => Status == "submitted" && (MayDecide || Mine);
}

// Id is chosen once: sending the same request twice makes one.
public sealed record NewWorkRequest(Guid Id, string Kind, string? Reason, Guid? OrderId = null, Guid? WarehouseId = null, Guid? ProductId = null, decimal? Counted = null);

public static class WorkRequests
{
    // What waits for this user first, then the newest.
    public static IReadOnlyList<MyWorkRequest> Sorted(IEnumerable<MyWorkRequest> rows) => rows.OrderByDescending(r => r.NeedsMe).ThenByDescending(r => r.RequestedAt).ToList();
}
