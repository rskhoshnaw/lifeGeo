using LifeDrop.Mobile.Appearance;

namespace LifeDrop.Mobile;

// Applies the chosen theme (plan step 5.144). The colours of Colors.xaml are copied into the tokens the styles and pages use as DynamicResource, so an open page changes at once and
// nothing is rebuilt (a running shift, a half-filled form and the outbox are not touched). Kept on the phone under two keys of their own.
public static class Themes
{
    private const string ThemeKey = "Theme", ModeKey = "ThemeMode";

    // Nothing painted, so what lies below shows.
    public static readonly Color Clear = Microsoft.Maui.Graphics.Colors.Transparent;

    public static ThemeChoice Current { get; private set; } = ThemeChoice.Default;

    // Called once from App, before the first page.
    public static void Load(Application app)
    {
        Current = ThemeChoice.Parse(Preferences.Get(ThemeKey, null), Preferences.Get(ModeKey, null));
        Apply(app);
        app.RequestedThemeChanged += (_, _) => Apply(app);   // the phone went dark or light
    }

    public static void Choose(ThemeChoice choice)
    {
        Current = choice;
        Preferences.Set(ThemeKey, choice.Theme);
        Preferences.Set(ModeKey, choice.Mode);
        if (Application.Current is { } app) Apply(app);
    }

    private static void Apply(Application app)
    {
        // Also the parts the system draws (dialogs, date picker, keyboard) follow the choice.
        app.UserAppTheme = Current.Mode switch { ThemeChoice.Light => AppTheme.Light, ThemeChoice.Dark => AppTheme.Dark, _ => AppTheme.Unspecified };
        var dark = Current.IsDark(app.PlatformAppTheme == AppTheme.Dark);
        foreach (var (token, key) in Current.Resources(dark))
        {
            if (!app.Resources.TryGetValue(key, out var value) || value is not Color color) continue;
            app.Resources[token] = color;
            app.Resources[token + "Brush"] = new SolidColorBrush(color);
        }
        // The shift card runs from one colour into another; green at its end while the shift is on.
        app.Resources["HeroBrush"] = Blend(app, "HeroStart", "HeroEnd");
        app.Resources["HeroActiveBrush"] = Blend(app, "HeroStart", "HeroActive");
        PaintStatusBar();
    }

    private static LinearGradientBrush Blend(Application app, string from, string to) =>
        new([new GradientStop((Color)app.Resources[from], 0), new GradientStop((Color)app.Resources[to], 1)], new Point(0, 0), new Point(1, 1));

    // Colour of the swatch in the theme list.
    public static Color Swatch(string theme)
    {
        var key = new ThemeChoice(theme, ThemeChoice.Light).Resources(dark: false).First(r => r.Token == "Primary").Key;
        return Application.Current!.Resources.TryGetValue(key, out var value) && value is Color color ? color : Clear;
    }

    // Android up to 14 paints the strip behind the clock itself; newer versions show the page header there.
    public static void PaintStatusBar()
    {
#if ANDROID
        if (OperatingSystem.IsAndroidVersionAtLeast(35)) return;
        if (Platform.CurrentActivity?.Window is { } window && Application.Current?.Resources.TryGetValue("Header", out var value) == true && value is Color color)
            window.SetStatusBarColor(Microsoft.Maui.Platform.ColorExtensions.ToPlatform(color));
#endif
    }
}
