namespace LifeDrop.Mobile.Appearance;

// The look the user chose (plan step 5.144): a colour theme and light / dark / as the phone. Stored as two words; anything unknown falls back to the default, so an older or newer
// app never fails on it. The colours themselves are in Resources/Styles/Colors.xaml under "<Theme><Light|Dark><Token>" and "<Light|Dark><Token>".
public sealed record ThemeChoice(string Theme, string Mode)
{
    public const string System = "system", Light = "light", Dark = "dark";

    public static readonly IReadOnlyList<string> Themes = ["blue", "crimson", "pine", "ocean"];
    public static readonly IReadOnlyList<string> Modes = [System, Light, Dark];

    // The tokens a page may use. The first list differs per theme, the second only between light and dark.
    public static readonly IReadOnlyList<string> ThemeTokens = ["Primary", "OnPrimary", "PrimaryContainer", "OnPrimaryContainer", "Header", "OnHeader", "HeaderMuted", "HeroStart", "HeroEnd", "HeroInk"];

    public static readonly IReadOnlyList<string> CommonTokens =
    [
        "Surface", "Card", "CardSoft", "OnSurface", "Muted", "Outline", "FieldOutline", "Disabled", "OnDisabled",
        "Success", "SuccessContainer", "OnSuccessContainer", "SuccessText",
        "Warning", "WarningContainer", "OnWarningContainer", "WarningText",
        "Error", "ErrorContainer", "OnErrorContainer", "ErrorText",
        "HeroActive", "Visit", "VisitContainer", "OnVisitContainer",
    ];

    public static ThemeChoice Default { get; } = new(Themes[0], System);

    public static ThemeChoice Parse(string? theme, string? mode) =>
        new(Themes.Contains(theme) ? theme! : Default.Theme, Modes.Contains(mode) ? mode! : Default.Mode);

    public bool IsDark(bool phoneIsDark) => Mode == Dark || (Mode == System && phoneIsDark);

    // Token → key in Colors.xaml.
    public IEnumerable<(string Token, string Key)> Resources(bool dark)
    {
        var mode = dark ? "Dark" : "Light";
        var name = char.ToUpperInvariant(Theme[0]) + Theme[1..];
        foreach (var token in ThemeTokens) yield return (token, name + mode + token);
        foreach (var token in CommonTokens) yield return (token, mode + token);
    }
}
