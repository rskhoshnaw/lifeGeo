using Microsoft.Maui.Controls.Shapes;

namespace LifeDrop.Mobile;

// One choice out of a few, every one in view as a row with a mark (plan step 5.144-3). Nothing is chosen until the user (or the page) chooses.
public sealed class ChoiceList : ContentView
{
    private readonly VerticalStackLayout _rows = new() { Spacing = 8 };
    private readonly IReadOnlyList<string> _items;
    private int _selected = -1;

    public ChoiceList(IReadOnlyList<string> items)
    {
        (_items, Content) = (items, _rows);
        Render();
    }

    // -1 = nothing chosen.
    public int SelectedIndex
    {
        get => _selected;
        set
        {
            _selected = value >= 0 && value < _items.Count ? value : -1;
            Render();
        }
    }

    private void Render()
    {
        _rows.Children.Clear();
        for (var i = 0; i < _items.Count; i++)
        {
            var (index, chosen) = (i, i == _selected);
            var mark = new Border { WidthRequest = 22, HeightRequest = 22, Padding = 0, StrokeThickness = chosen ? 0 : 2, StrokeShape = new RoundRectangle { CornerRadius = 11 }, VerticalOptions = LayoutOptions.Center };
            mark.Tint(Border.StrokeProperty, "OutlineBrush");
            if (chosen)
            {
                mark.Content = Ui.Icon(Icons.Check, 16, "OnPrimary");
                mark.Tint(BackgroundColorProperty, "Primary");
            }
            var row = new Grid { ColumnDefinitions = { new ColumnDefinition(GridLength.Auto), new ColumnDefinition(GridLength.Star) }, ColumnSpacing = 12, Padding = new Thickness(12, 10), MinimumHeightRequest = 48 };
            row.Add(mark);
            var words = new Label { Text = _items[i], FontSize = 14, VerticalOptions = LayoutOptions.Center };
            if (chosen) words.FontFamily = "VazirmatnSemibold";
            row.Add(words, 1);
            var box = new Border { Padding = 0, StrokeThickness = chosen ? 2 : 1, StrokeShape = new RoundRectangle { CornerRadius = 12 }, Content = row };
            box.Tint(Border.StrokeProperty, chosen ? "PrimaryBrush" : "OutlineBrush");
            box.Named(chosen ? "✓ " + _items[i] : _items[i]).OnTap(() =>
            {
                SelectedIndex = index;
                return Task.CompletedTask;
            });
            _rows.Children.Add(box);
        }
    }
}
