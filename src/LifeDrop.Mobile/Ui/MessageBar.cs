using LifeDrop.Mobile.Appearance;

namespace LifeDrop.Mobile;

// The answer of the app to what the user did: icon, text and the colour of its meaning. Hidden until Show.
public sealed class MessageBar : Border
{
    private readonly Label _icon = Ui.Icon(Icons.Info, 20);
    private readonly Label _text = new() { VerticalOptions = LayoutOptions.Center };

    public MessageBar()
    {
        IsVisible = false;
        StrokeThickness = 0;
        Padding = new Thickness(12, 10);
        var row = new Grid { ColumnDefinitions = { new ColumnDefinition(GridLength.Auto), new ColumnDefinition(GridLength.Star) }, ColumnSpacing = 8 };
        row.Add(_icon);
        row.Add(_text, 1);
        Content = row;
    }

    public void Show(string text, Tone tone = Tone.Neutral)
    {
        var (background, ink) = StatusTones.Container(tone);
        _icon.Text = tone switch { Tone.Success => Icons.CheckCircle, Tone.Error => Icons.Error, Tone.Warning => Icons.Warning, _ => Icons.Info };
        _icon.Tint(ink);
        _text.Text = text;
        _text.Tint(ink);
        this.Tint(BackgroundColorProperty, background);
        IsVisible = true;
        SemanticScreenReader.Announce(text);
    }

    public void Hide() => IsVisible = false;
}
