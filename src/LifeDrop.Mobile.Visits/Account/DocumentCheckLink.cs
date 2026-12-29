namespace LifeDrop.Mobile.Visits;

public static class DocumentCheckLink
{
    // The same address the panel prints in its QR codes. Null: the server told no panel address.
    public static string? Of(string? panelUrl, string token) => string.IsNullOrWhiteSpace(panelUrl) ? null : panelUrl.TrimEnd('/') + "/#/check/" + token;
}
