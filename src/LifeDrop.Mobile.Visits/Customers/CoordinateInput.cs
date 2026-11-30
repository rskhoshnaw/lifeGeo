using System.Globalization;

namespace LifeDrop.Mobile.Visits;

// A position typed or pasted into one box (plan step 5.106), as maps and chat apps give it: "36.1911, 44.0092", "36.1911 44.0092" or "36.1911;44.0092", with a point as decimal mark and digits of
// any script (Arabic-Indic and Persian digits are common on these phones). Latitude first. Returns false for anything else or a pair outside -90..90 / -180..180.
public static class CoordinateInput
{
    public static bool TryParse(string? text, out double latitude, out double longitude)
    {
        (latitude, longitude) = (0, 0);
        if (string.IsNullOrWhiteSpace(text)) return false;
        var ascii = new string(text.Trim().Select(c => c switch
        {
            >= '٠' and <= '٩' => (char)('0' + (c - '٠')),   // Arabic-Indic
            >= '۰' and <= '۹' => (char)('0' + (c - '۰')),   // Persian
            '٫' => '.',
            '؛' or '،' => ',',
            _ => c
        }).ToArray());
        var parts = ascii.Split([',', ';', ' ', '\t'], StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries);
        if (parts.Length != 2) return false;
        if (!double.TryParse(parts[0], NumberStyles.Float, CultureInfo.InvariantCulture, out var lat) || !double.TryParse(parts[1], NumberStyles.Float, CultureInfo.InvariantCulture, out var lon)) return false;
        if (double.IsNaN(lat) || double.IsNaN(lon) || lat is < -90 or > 90 || lon is < -180 or > 180) return false;
        (latitude, longitude) = (lat, lon);
        return true;
    }
}
