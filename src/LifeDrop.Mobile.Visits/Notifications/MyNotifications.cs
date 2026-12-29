namespace LifeDrop.Mobile.Visits;

// One message of the signed-in user (GET /notifications), as the web panel lists it (plan step 5.144-13).
public sealed record MyNotification(Guid Id, string Kind, string EntityId, string? ActorEmail, string? CustomerCode, string? CustomerName, DateTimeOffset CreatedAt, DateTimeOffset? ReadAt);

public sealed record MyNotificationChoices(IReadOnlyList<string> Kinds, IReadOnlyList<string> Muted);

public sealed record MyCommission(string? Email, string Basis, decimal Percent, string Currency, decimal Base, decimal Commission);

public static class NotificationRules
{
    // The text of a message, with the same words as the web panel. someone / aCustomer are the words for a name the server did not give.
    public static (string Key, (string Name, object Value)[] Args) Text(MyNotification n, string someone, string aCustomer)
    {
        (string Name, object Value) actor = ("actor", string.IsNullOrWhiteSpace(n.ActorEmail) ? someone : n.ActorEmail!);
        (string Name, object Value) customer = ("customer", string.IsNullOrWhiteSpace(n.CustomerCode) ? aCustomer : string.IsNullOrWhiteSpace(n.CustomerName) ? n.CustomerCode! : $"{n.CustomerCode} · {n.CustomerName}");
        return n.Kind switch
        {
            "tracking.stopped" => ("app.push.trackingStopped", []),
            "return.new" => ("web.notifications.returnNew", [actor]),
            "return.decided" => ("web.notifications.returnDecided", [actor]),
            "transfer.sent" => ("web.notifications.transferSent", [actor]),
            "transfer.received" => ("web.notifications.transferReceived", [actor]),
            "transfer.cancelled" => ("web.notifications.transferCancelled", [actor]),
            "approval.new" => ("web.notifications.approvalNew", [actor]),
            "approval.decided" => ("web.notifications.approvalDecided", [actor]),
            "customer.owner_changed" => ("web.notifications.ownerChanged", [("count", n.EntityId), actor]),
            "team.shift_stopped" => ("web.notifications.teamStopped", [actor]),
            "feedback.new" => ("web.notifications.feedbackNew", [actor]),
            "feedback.reply" => ("web.notifications.feedbackReply", [actor]),
            "manager.message" => ("web.notifications.fromManager", [actor, ("text", n.EntityId)]),
            "customer.location_changed" => ("web.notifications.locationChanged", [actor, customer]),
            _ => ("web.notifications.profileChanged", [actor, customer]),
        };
    }

    // The kinds that belong together share one tick, as in the web panel.
    public static readonly IReadOnlyList<(string TextKey, string[] Kinds)> Groups =
    [
        ("web.choices.approvals", ["approval.new", "approval.decided"]),
        ("web.choices.customers", ["customer.profile_changed", "customer.location_changed", "customer.owner_changed"]),
        ("web.choices.returns", ["return.new", "return.decided"]),
        ("web.choices.transfers", ["transfer.sent", "transfer.received", "transfer.cancelled"]),
        ("web.choices.team", ["team.shift_stopped"]),
        ("web.choices.feedback", ["feedback.new", "feedback.reply"]),
    ];

    // What is muted after one group was ticked or unticked; the other groups stay as they are.
    public static IReadOnlyList<string> Muted(IReadOnlyList<string> muted, string[] group, bool on) =>
        on ? muted.Where(k => !group.Contains(k)).ToList() : muted.Union(group).ToList();

    // The server gives whoever handles money or targets everybody's commission; the app shows only the user's own. Without an email nothing is shown.
    public static IReadOnlyList<MyCommission> Own(IEnumerable<MyCommission> rows, string? email) =>
        string.IsNullOrWhiteSpace(email) ? [] : rows.Where(r => string.Equals(r.Email, email, StringComparison.OrdinalIgnoreCase)).ToList();
}
