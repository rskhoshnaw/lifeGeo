using System.Globalization;

namespace LifeDrop.Mobile.Visits;

// What "Call" and "Directions" open (plan step 5.178).
public static class ContactLinks
{
    // The dialler takes digits and a leading +; null when there is no number in the text.
    public static string? Call(string? phone)
    {
        var text = (phone ?? "").Trim();
        var digits = new string(text.Where(char.IsDigit).Select(c => (char)('0' + (int)char.GetNumericValue(c))).ToArray());
        return digits.Length < 3 ? null : "tel:" + (text.StartsWith('+') ? "+" : "") + digits;
    }

    // Android opens "geo:" with the map app of the user's choice; iPhone does not know it, so it gets the address of Apple Maps.
    public static string Directions(double latitude, double longitude, bool iPhone)
    {
        var point = latitude.ToString(CultureInfo.InvariantCulture) + "," + longitude.ToString(CultureInfo.InvariantCulture);
        return iPhone ? "https://maps.apple.com/?daddr=" + point : "geo:" + point + "?q=" + point;
    }
}
