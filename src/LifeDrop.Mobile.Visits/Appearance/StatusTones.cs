using LifeDrop.Mobile.Visits;

namespace LifeDrop.Mobile.Appearance;

public enum Tone { Neutral, Success, Warning, Error, Visit }

// Which colour a status is shown in. The colour is only an addition: the status is always written too, and a chip has an icon.
public static class StatusTones
{
    public static Tone ForReturn(string? status) => status switch
    {
        "approved" => Tone.Success,
        "rejected" => Tone.Error,
        "cancelled" => Tone.Neutral,
        _ => Tone.Warning,
    };

    // A visit of the plan: on the way or at the customer, finished, failed, or still to do.
    public static Tone ForVisit(string? status) => status switch
    {
        "EnRoute" or "Arrived" or "InVisit" => Tone.Visit,
        "Completed" => Tone.Success,
        "Failed" => Tone.Error,
        "Cancelled" => Tone.Neutral,
        _ => Tone.Warning,
    };

    // An order in the warehouse or on the way to the customer.
    public static Tone ForOrder(string? status) => status switch
    {
        "ready" or "delivered" => Tone.Success,
        "preparing" or "handed_over" => Tone.Visit,
        "delivery_failed" => Tone.Error,
        _ => Tone.Warning,
    };

    public static Tone ForExpiry(ExpiryStatus? status) => status switch
    {
        ExpiryStatus.Expired => Tone.Error,
        ExpiryStatus.Soon => Tone.Warning,
        _ => Tone.Neutral,
    };

    // A KPI against an earlier period: true = better, false = worse, null = cannot be compared.
    public static Tone ForChange(bool? better) => better switch { true => Tone.Success, false => Tone.Error, null => Tone.Neutral };

    // Tokens of Colors.xaml.
    public static string TextToken(Tone tone) => tone switch
    {
        Tone.Success => "SuccessText",
        Tone.Warning => "WarningText",
        Tone.Error => "ErrorText",
        Tone.Visit => "OnVisitContainer",
        _ => "Muted",
    };

    public static (string Background, string Text) Container(Tone tone) => tone switch
    {
        Tone.Neutral => ("CardSoft", "Muted"),
        _ => (tone + "Container", $"On{tone}Container"),
    };
}
