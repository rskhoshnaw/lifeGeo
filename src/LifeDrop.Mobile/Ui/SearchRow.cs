using LifeDrop.Mobile.Appearance;
using LifeDrop.Mobile.Localization;
using Microsoft.Maui.Controls.Shapes;

namespace LifeDrop.Mobile;

// The top of a list: a round search field, the filter button with the number of filters in use, and the filters themselves, which stay closed until they are asked for.
public sealed class SearchRow : VerticalStackLayout
{
    private readonly Grid _row = new() { ColumnSpacing = 8, ColumnDefinitions = { new ColumnDefinition(GridLength.Star) } };
    private readonly Grid _filterHolder = new();
    private readonly Border _panel;
    private readonly Func<int> _inUse;

    public Entry Field { get; } = new() { FontSize = 14, ReturnType = ReturnType.Search, ClearButtonVisibility = ClearButtonVisibility.WhileEditing, IsTextPredictionEnabled = false };

    public SearchRow(string placeholder, View? filters = null, Func<int>? inUse = null)
    {
        Spacing = 10;
        _inUse = inUse ?? (() => 0);
        Field.Placeholder = placeholder;
        Field.Named(placeholder);
        Field.HandlerChanged += (_, _) => FieldFrame.RemoveNativeLine(Field);
        var inside = new Grid { ColumnDefinitions = { new ColumnDefinition(GridLength.Auto), new ColumnDefinition(GridLength.Star) }, ColumnSpacing = 8 };
        inside.Add(Ui.Icon(Icons.Search));
        inside.Add(Field, 1);
        _row.Add(new Border { Padding = new Thickness(14, 0), MinimumHeightRequest = 50, StrokeShape = new RoundRectangle { CornerRadius = 25 }, Content = inside });
        _panel = Ui.Card(filters ?? new Grid(), Ui.Large);
        _panel.IsVisible = false;
        Children.Add(_row);
        if (filters is null) return;
        var button = Round(Icons.Tune, Texts.Get("web.customers.filtersTitle"));
        button.Clicked += (_, _) => _panel.IsVisible = !_panel.IsVisible;
        _filterHolder.Add(button);
        AddEnd(_filterHolder);
        Children.Add(_panel);
    }

    // One more round button beside the search.
    public Button AddButton(string glyph, string name)
    {
        var button = Round(glyph, name);
        AddEnd(button);
        return button;
    }

    public void Close() => _panel.IsVisible = false;

    // Shows how many filters are in use.
    public void Refresh()
    {
        while (_filterHolder.Children.Count > 1) _filterHolder.Children.RemoveAt(1);
        if (_inUse() is > 0 and var count) _filterHolder.Add(TabBar.Badge(count));
    }

    private void AddEnd(View view)
    {
        _row.ColumnDefinitions.Add(new ColumnDefinition(GridLength.Auto));
        _row.Add(view, _row.ColumnDefinitions.Count - 1);
    }

    private static Button Round(string glyph, string name)
    {
        var button = Ui.IconButton(glyph, name);
        button.CornerRadius = 25;
        button.WidthRequest = button.HeightRequest = 50;
        button.BorderWidth = 1;
        return button.Tint(Button.BorderColorProperty, "Outline").Tint(BackgroundColorProperty, "Card");
    }
}

// A few choices side by side of which one holds. They scroll sideways when they do not fit, or go to a next line (wrap), so that all are in view.
public sealed class ChoiceChips : ContentView
{
    private readonly Layout _row;
    private IReadOnlyList<string> _items;
    private readonly Action _changed;

    public int SelectedIndex { get; private set; }

    public ChoiceChips(IReadOnlyList<string> items, Action changed, bool wrap = false)
    {
        _row = wrap ? new FlexLayout { Wrap = Microsoft.Maui.Layouts.FlexWrap.Wrap } : new HorizontalStackLayout { Spacing = 8 };
        (_items, _changed) = (items, changed);
        Content = wrap ? _row : new ScrollView { Orientation = ScrollOrientation.Horizontal, HorizontalScrollBarVisibility = ScrollBarVisibility.Never, Content = _row };
        Render();
    }

    // Other choices, with the first one chosen.
    public void SetItems(IReadOnlyList<string> items)
    {
        _items = items;
        Select(0);
    }

    // -1 shows that nothing is chosen yet.
    public void Select(int index)
    {
        SelectedIndex = index;
        Render();
    }

    private void Render()
    {
        _row.Children.Clear();
        for (var i = 0; i < _items.Count; i++)
        {
            var (index, chosen) = (i, i == SelectedIndex);
            var chip = new Border
            {
                Padding = new Thickness(16, 0), MinimumHeightRequest = 40, StrokeShape = new RoundRectangle { CornerRadius = 20 }, StrokeThickness = chosen ? 0 : 1,
                Content = new Label { Text = _items[i], FontSize = 13, FontAttributes = chosen ? FontAttributes.Bold : FontAttributes.None, VerticalOptions = LayoutOptions.Center }.Tint(chosen ? "OnPrimary" : "OnSurface"),
            }.Tint(BackgroundColorProperty, chosen ? "Primary" : "Card").Named(_items[i]);
            // The finger gets 48, the chip itself is lower.
            var target = new Grid { MinimumHeightRequest = 48, Children = { chip } };
            if (_row is FlexLayout) target.Margin = new Thickness(0, 0, 8, 0);
            chip.VerticalOptions = LayoutOptions.Center;
            target.OnTap(() =>
            {
                if (index == SelectedIndex) return Task.CompletedTask;
                Select(index);
                _changed();
                return Task.CompletedTask;
            });
            _row.Children.Add(target);
        }
    }
}
