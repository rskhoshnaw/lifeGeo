using LifeDrop.Mobile.Appearance;
using LifeDrop.Mobile.Localization;
using Microsoft.Maui.Controls.Shapes;

namespace LifeDrop.Mobile;

// Choosing the look of the app: a colour and light / dark / as the phone. It applies at once and stays on this phone.
public sealed class ThemePicker : VerticalStackLayout
{
    private readonly VerticalStackLayout _rows = new() { Spacing = 0 };
    private readonly Grid _modes = new() { ColumnSpacing = 8 };

    public ThemePicker()
    {
        Spacing = 8;
        Children.Add(new Label { Text = Texts.Get("app.theme.title"), FontAttributes = FontAttributes.Bold, FontSize = 16 });
        Children.Add(new Label { Text = Texts.Get("app.theme.colour") }.Tint("Muted"));
        Children.Add(_rows);
        Children.Add(new Label { Text = Texts.Get("app.theme.mode") }.Tint("Muted"));
        Children.Add(_modes);
        foreach (var _ in ThemeChoice.Modes) _modes.ColumnDefinitions.Add(new ColumnDefinition(GridLength.Star));
        Render();
    }

    private void Choose(ThemeChoice choice)
    {
        if (choice == Themes.Current) return;
        Themes.Choose(choice);
        Render();
    }

    private void Render()
    {
        var current = Themes.Current;
        _rows.Children.Clear();
        foreach (var theme in ThemeChoice.Themes) _rows.Children.Add(Row(theme, theme == current.Theme));
        _modes.Children.Clear();
        for (var i = 0; i < ThemeChoice.Modes.Count; i++) _modes.Add(Mode(ThemeChoice.Modes[i], ThemeChoice.Modes[i] == current.Mode), i);
    }

    private View Row(string theme, bool selected)
    {
        var name = Texts.Get("app.theme." + theme);
        var swatch = new Border { WidthRequest = 28, HeightRequest = 28, StrokeThickness = 1, StrokeShape = new RoundRectangle { CornerRadius = 14 }, BackgroundColor = Themes.Swatch(theme) };
        var row = new Grid
        {
            ColumnDefinitions = { new ColumnDefinition(GridLength.Auto), new ColumnDefinition(GridLength.Star), new ColumnDefinition(GridLength.Auto) },
            ColumnSpacing = 12, MinimumHeightRequest = 48,
        };
        swatch.VerticalOptions = LayoutOptions.Center;
        row.Add(swatch);
        row.Add(new Label { Text = name, FontSize = 16, VerticalOptions = LayoutOptions.Center, FontAttributes = selected ? FontAttributes.Bold : FontAttributes.None }, 1);
        if (selected) row.Add(Ui.Icon(Icons.CheckCircle, 24, "Primary"), 2);
        var tap = new TapGestureRecognizer();
        tap.Tapped += (_, _) => Choose(Themes.Current with { Theme = theme });
        row.GestureRecognizers.Add(tap);
        return row.Named(selected ? $"{name} ✓" : name);
    }

    private View Mode(string mode, bool selected)
    {
        var name = Texts.Get("app.theme." + mode);
        var ink = selected ? "OnPrimaryContainer" : "Muted";
        var glyph = mode switch { ThemeChoice.Light => Icons.LightMode, ThemeChoice.Dark => Icons.DarkMode, _ => Icons.BrightnessAuto };
        var box = new Border
        {
            Padding = new Thickness(4, 8), MinimumHeightRequest = 64, StrokeThickness = selected ? 2 : 1,
            Content = new VerticalStackLayout
            {
                Spacing = 2, VerticalOptions = LayoutOptions.Center,
                Children = { Ui.Icon(glyph, 24, ink), new Label { Text = name, FontSize = 12, HorizontalTextAlignment = TextAlignment.Center, FontAttributes = selected ? FontAttributes.Bold : FontAttributes.None }.Tint(ink) }
            },
        }.Tint(Border.StrokeProperty, selected ? "PrimaryBrush" : "OutlineBrush").Tint(BackgroundColorProperty, selected ? "PrimaryContainer" : "Card");
        var tap = new TapGestureRecognizer();
        tap.Tapped += (_, _) => Choose(Themes.Current with { Mode = mode });
        box.GestureRecognizers.Add(tap);
        return box.Named(selected ? $"{name} ✓" : name);
    }
}
