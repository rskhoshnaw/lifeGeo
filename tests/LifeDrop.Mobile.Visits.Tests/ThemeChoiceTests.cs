using System.Globalization;
using System.Runtime.CompilerServices;
using System.Text.RegularExpressions;
using System.Xml.Linq;
using LifeDrop.Mobile.Appearance;
using LifeDrop.Mobile.Localization;
using Xunit;

namespace LifeDrop.Mobile.Visits.Tests;

// The themes of the app (plan step 5.144): the stored choice, and the colours of Colors.xaml themselves.
public class ThemeChoiceTests
{
    private static string AppFolder([CallerFilePath] string here = "") => Path.GetFullPath(Path.Combine(Path.GetDirectoryName(here)!, "../../src/LifeDrop.Mobile"));

    private static readonly Dictionary<string, string> Colours = XDocument.Load(Path.Combine(AppFolder(), "Resources/Styles/Colors.xaml")).Root!.Elements()
        .ToDictionary(e => e.Attributes().Single(a => a.Name.LocalName == "Key").Value, e => e.Value);

    public static TheoryData<string, bool> Looks()
    {
        var data = new TheoryData<string, bool>();
        foreach (var theme in ThemeChoice.Themes) { data.Add(theme, false); data.Add(theme, true); }
        return data;
    }

    [Theory]
    [InlineData(null, null)]
    [InlineData("", "")]
    [InlineData("neon", "sepia")]
    public void AnUnknownChoiceFallsBackToTheDefault(string? theme, string? mode) => Assert.Equal(new ThemeChoice("blue", "system"), ThemeChoice.Parse(theme, mode));

    [Fact]
    public void AStoredChoiceIsKept() => Assert.Equal(new ThemeChoice("pine", "dark"), ThemeChoice.Parse("pine", "dark"));

    [Theory]
    [InlineData("system", true, true)]
    [InlineData("system", false, false)]
    [InlineData("light", true, false)]
    [InlineData("dark", false, true)]
    public void OnlyTheSystemModeFollowsThePhone(string mode, bool phoneIsDark, bool dark) => Assert.Equal(dark, new ThemeChoice("blue", mode).IsDark(phoneIsDark));

    [Theory, MemberData(nameof(Looks))]
    public void EveryTokenHasAColour(string theme, bool dark)
    {
        foreach (var (_, key) in new ThemeChoice(theme, "system").Resources(dark)) Assert.True(Colours.ContainsKey(key), key);
    }

    // WCAG AA: 4.5 : 1 for text, 3 : 1 for the frame of a field.
    [Theory, MemberData(nameof(Looks))]
    public void TextCanBeReadOnItsBackground(string theme, bool dark)
    {
        var look = new ThemeChoice(theme, "system").Resources(dark).ToDictionary(r => r.Token, r => Colours[r.Key]);
        foreach (var (text, background, least) in Pairs())
            Assert.True(Contrast(look[text], look[background]) >= least, $"{theme} {(dark ? "dark" : "light")}: {text} on {background} = {Contrast(look[text], look[background]):0.00}");
    }

    private static IEnumerable<(string Text, string Background, double Least)> Pairs()
    {
        foreach (var background in new[] { "Surface", "Card", "CardSoft" })
            foreach (var text in new[] { "OnSurface", "Muted" }) yield return (text, background, 4.5);
        foreach (var background in new[] { "Surface", "Card" })
        {
            foreach (var text in new[] { "Primary", "SuccessText", "WarningText", "ErrorText" }) yield return (text, background, 4.5);
            yield return ("FieldOutline", background, 3);
        }
        foreach (var (text, background) in new[] { ("OnPrimary", "Primary"), ("OnPrimaryContainer", "PrimaryContainer"), ("OnHeader", "Header"), ("HeaderMuted", "Header"), ("OnDisabled", "Disabled"),
            ("OnHeader", "HeroStart"), ("OnHeader", "HeroEnd"), ("OnHeader", "HeroActive"), ("HeaderMuted", "HeroStart"), ("HeaderMuted", "HeroEnd"), ("HeaderMuted", "HeroActive"), ("HeroInk", "OnHeader") })
            yield return (text, background, 4.5);
        foreach (var tone in Enum.GetValues<Tone>())
        {
            var (background, text) = StatusTones.Container(tone);
            yield return (text, background, 4.5);
            yield return (StatusTones.TextToken(tone), "Card", tone == Tone.Visit ? 1 : 4.5);   // the visit colour is only used inside its chip
        }
    }

    private static double Contrast(string a, string b)
    {
        var (x, y) = (Luminance(a), Luminance(b));
        return (Math.Max(x, y) + 0.05) / (Math.Min(x, y) + 0.05);
    }

    private static double Luminance(string hex)
    {
        double Part(int at)
        {
            var c = int.Parse(hex.AsSpan(at, 2), NumberStyles.HexNumber, CultureInfo.InvariantCulture) / 255d;
            return c <= 0.03928 ? c / 12.92 : Math.Pow((c + 0.055) / 1.055, 2.4);
        }
        return 0.2126 * Part(1) + 0.7152 * Part(3) + 0.0722 * Part(5);
    }

    [Fact]
    public void EveryThemeAndModeHasAName()
    {
        foreach (var id in ThemeChoice.Themes.Concat(ThemeChoice.Modes)) Assert.NotEqual("app.theme." + id, Texts.Get("app.theme." + id));
    }

    // A page that names a colour itself does not follow the theme.
    [Fact]
    public void NoPageNamesAColourItself()
    {
        var named = new Regex(@"\bColors\.[A-Z]\w+|Color\.(FromArgb|FromRgb|FromRgba|Parse)|""#[0-9A-Fa-f]{6,8}""|{AppThemeBinding|TextColor=""\w+""|BackgroundColor=""(?!Transparent)\w+""");
        var bad = Directory.EnumerateFiles(AppFolder(), "*.*", SearchOption.TopDirectoryOnly).Concat(Directory.EnumerateFiles(Path.Combine(AppFolder(), "Ui")))
            .Where(f => (f.EndsWith(".cs") || f.EndsWith(".xaml")) && Path.GetFileName(f) != "Themes.cs")
            .SelectMany(f => File.ReadLines(f).Select((line, i) => (Name: $"{Path.GetFileName(f)}:{i + 1}", line))).Where(l => named.IsMatch(l.line)).Select(l => l.Name).ToList();
        Assert.Empty(bad);
    }

    // The styles and pages may only use tokens that Themes.cs fills.
    [Fact]
    public void EveryTokenInUseExists()
    {
        var known = ThemeChoice.ThemeTokens.Concat(ThemeChoice.CommonTokens).SelectMany(t => new[] { t, t + "Brush" })
            .Concat(["SheetShade", "LogoBack", "PrimaryButton", "SecondaryButton", "DangerButton", "IconButton", "HeroButton", "TextButton", "Headline", "SubHeadline", "HeroBrush", "HeroActiveBrush"]).ToHashSet();
        var use = new Regex(@"\{DynamicResource (\w+)\}|\.Tint\((?:[\w.]+, )?""(\w+)""\)");
        var files = Directory.EnumerateFiles(AppFolder(), "*.*", SearchOption.TopDirectoryOnly).Concat(Directory.EnumerateFiles(Path.Combine(AppFolder(), "Ui"))).Append(Path.Combine(AppFolder(), "Resources/Styles/Styles.xaml"));
        var unknown = files.Where(f => f.EndsWith(".cs") || f.EndsWith(".xaml")).SelectMany(f => use.Matches(File.ReadAllText(f)).Select(m => m.Groups[1].Value + m.Groups[2].Value)).Where(t => !known.Contains(t)).Distinct().ToList();
        Assert.Empty(unknown);
    }

    [Theory]
    [InlineData("approved", Tone.Success)]
    [InlineData("rejected", Tone.Error)]
    [InlineData("cancelled", Tone.Neutral)]
    [InlineData("submitted", Tone.Warning)]
    public void AReturnHasTheColourOfItsStatus(string status, Tone tone) => Assert.Equal(tone, StatusTones.ForReturn(status));

    [Theory]
    [InlineData("Planned", Tone.Warning)]
    [InlineData("InVisit", Tone.Visit)]
    [InlineData("Completed", Tone.Success)]
    [InlineData("Failed", Tone.Error)]
    [InlineData("Cancelled", Tone.Neutral)]
    public void AVisitHasTheColourOfItsStatus(string status, Tone tone) => Assert.Equal(tone, StatusTones.ForVisit(status));

    [Theory]
    [InlineData("placed", Tone.Warning)]
    [InlineData("preparing", Tone.Visit)]
    [InlineData("ready", Tone.Success)]
    [InlineData("delivery_failed", Tone.Error)]
    public void AnOrderHasTheColourOfItsStatus(string status, Tone tone) => Assert.Equal(tone, StatusTones.ForOrder(status));

    [Fact]
    public void ExpiryAndChangeHaveTheirColour()
    {
        Assert.Equal(Tone.Error, StatusTones.ForExpiry(ExpiryStatus.Expired));
        Assert.Equal(Tone.Warning, StatusTones.ForExpiry(ExpiryStatus.Soon));
        Assert.Equal(Tone.Neutral, StatusTones.ForExpiry(ExpiryStatus.Ok));
        Assert.Equal((Tone.Success, Tone.Error, Tone.Neutral), (StatusTones.ForChange(true), StatusTones.ForChange(false), StatusTones.ForChange(null)));
    }
}
