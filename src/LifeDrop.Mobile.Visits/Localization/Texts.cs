using System.Globalization;
using System.Text.Json;
using System.Text.RegularExpressions;

namespace LifeDrop.Mobile.Localization;

// App texts (plan step 1.21, PRD §13) from i18n/strings.json, the file the web panel uses too. Sorani Kurdish is the
// default; Kurdish, Arabic and Persian are right-to-left, English and Turkish left-to-right. The app sets Language at start-up from the saved choice.
public static partial class Texts
{
    public const string DefaultLanguage = "ckb";
    public static readonly IReadOnlyList<(string Code, string Name)> Languages =
        [("ckb", "کوردی"), ("ar", "العربية"), ("en", "English"), ("tr", "Türkçe"), ("fa", "فارسی")];

    private static readonly Dictionary<string, Dictionary<string, string>> All = Load();
    private static string _language = DefaultLanguage;

    public static string Language
    {
        get => _language;
        set => _language = Languages.Any(l => l.Code == value) ? value : DefaultLanguage;
    }

    // Industry profile of the company (plan step 4.3). "food" swaps the pharmacy wording for shops and restaurants: a text "key@food" replaces "key".
    public static string Profile { get; set; } = "";

    // The company's own wording (plan step 4.48), sent by the server before sign-in: text key -> language -> text. It wins over the built-in text of that key (also over a "key@food" one)
    // in that language; a language it does not name keeps the built-in text.
    private static IReadOnlyDictionary<string, IReadOnlyDictionary<string, string>> _overrides = new Dictionary<string, IReadOnlyDictionary<string, string>>();

    public static void SetOverrides(IReadOnlyDictionary<string, IReadOnlyDictionary<string, string>>? overrides) =>
        _overrides = overrides ?? new Dictionary<string, IReadOnlyDictionary<string, string>>();

    // The overrides as one JSON text, to keep on the phone between runs.
    public static string OverridesJson(IReadOnlyDictionary<string, IReadOnlyDictionary<string, string>>? overrides) =>
        System.Text.Json.JsonSerializer.Serialize(overrides ?? new Dictionary<string, IReadOnlyDictionary<string, string>>());

    public static IReadOnlyDictionary<string, IReadOnlyDictionary<string, string>> ParseOverrides(string? json)
    {
        try
        {
            return string.IsNullOrWhiteSpace(json) ? new Dictionary<string, IReadOnlyDictionary<string, string>>()
                : (System.Text.Json.JsonSerializer.Deserialize<Dictionary<string, Dictionary<string, string>>>(json) ?? []).ToDictionary(kv => kv.Key, kv => (IReadOnlyDictionary<string, string>)kv.Value);
        }
        catch (System.Text.Json.JsonException)
        {
            return new Dictionary<string, IReadOnlyDictionary<string, string>>();
        }
    }

    public static bool IsRightToLeft => Language is not ("en" or "tr");

    // Dates such as the plan header; falls back to Arabic (Iraq) where the phone has no Kurdish calendar data.
    public static CultureInfo Culture
    {
        get
        {
            var name = Language switch { "ckb" => "ckb-IQ", "ar" => "ar-IQ", "fa" => "fa-IR", "tr" => "tr-TR", _ => "en-GB" };
            try { return CultureInfo.GetCultureInfo(name); }
            catch (CultureNotFoundException) { return CultureInfo.GetCultureInfo("ar-IQ"); }
        }
    }

    public static IReadOnlyCollection<string> Keys => All.Keys;

    public static bool Has(string key) => All.ContainsKey(key);

    // The text in the current language (English when a translation is missing, the key itself when unknown),
    // with {name} placeholders filled from vars.
    public static string Get(string key, params (string Name, object Value)[] vars) => Get(Language, key, vars);

    public static string Get(string language, string key, params (string Name, object Value)[] vars)
    {
        Dictionary<string, string>? entry;
        if (_overrides.TryGetValue(key, out var own) && own.TryGetValue(language, out var ownText) && !string.IsNullOrWhiteSpace(ownText))
        {
            foreach (var (name, value) in vars) ownText = ownText.Replace("{" + name + "}", Convert.ToString(value, CultureInfo.InvariantCulture));
            return FromTheRight(language, ownText);
        }
        if (!string.IsNullOrEmpty(Profile) && All.TryGetValue(key + "@" + Profile, out var special)) entry = special;
        else if (!All.TryGetValue(key, out entry)) return key;
        var text = entry.TryGetValue(language, out var t) && !string.IsNullOrWhiteSpace(t) ? t : entry.GetValueOrDefault("en", key);
        foreach (var (name, value) in vars)
            text = text.Replace("{" + name + "}", Convert.ToString(value, CultureInfo.InvariantCulture));
        return FromTheRight(language, text);
    }

    // A phone reads the direction of a text from its first letter: "KPI" or a Latin customer name in front turns a whole Kurdish, Arabic or Persian sentence round and its words change places.
    // An invisible mark (RLM) before it keeps the sentence right-to-left. A text without any Arabic letter stays as it is.
    private static string FromTheRight(string language, string text)
    {
        if (language is not ("ckb" or "ar" or "fa")) return text;
        foreach (var c in text)
        {
            if (IsArabic(c) || c == '\u200F') return text;
            if (char.IsLetter(c)) return text.Any(IsArabic) ? '\u200F' + text : text;
        }
        return text;
    }

    private static bool IsArabic(char c) => c is >= '\u0600' and <= '\u06FF' && char.IsLetter(c);

    public static IReadOnlyList<string> Placeholders(string text) =>
        Placeholder().Matches(text).Select(m => m.Groups[1].Value).Order(StringComparer.Ordinal).ToList();

    public static string? Raw(string language, string key) =>
        All.TryGetValue(key, out var entry) ? entry.GetValueOrDefault(language) : null;

    [GeneratedRegex(@"\{(\w+)\}")]
    private static partial Regex Placeholder();

    private static Dictionary<string, Dictionary<string, string>> Load()
    {
        using var stream = typeof(Texts).Assembly.GetManifestResourceStream("LifeDrop.strings.json")
            ?? throw new InvalidOperationException("Embedded i18n/strings.json is missing.");
        return JsonSerializer.Deserialize<Dictionary<string, Dictionary<string, string>>>(stream)
            ?? throw new InvalidOperationException("i18n/strings.json is empty.");
    }
}
