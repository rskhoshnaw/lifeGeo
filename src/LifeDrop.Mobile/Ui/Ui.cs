using LifeDrop.Mobile.Appearance;
using LifeDrop.Mobile.Localization;
using Microsoft.Maui.Controls.Shapes;

namespace LifeDrop.Mobile;

// The shared parts of the look (plan step 5.144). Colours are tokens of Colors.xaml, sizes are the ones below; a page writes neither.
public static class Ui
{
    // Spacing 4 / 8 / 12 / 16 / 20 / 24; corners 8 / 12 / 16.
    public const double Small = 8, Medium = 12, Large = 16;

    // A colour that follows the theme.
    public static T Tint<T>(this T view, BindableProperty property, string token) where T : Element
    {
        view.SetDynamicResource(property, token);
        return view;
    }

    public static Label Tint(this Label label, string token) => label.Tint(Label.TextColorProperty, token);

    public static Label Tint(this Label label, Tone tone) => label.Tint(StatusTones.TextToken(tone));

    public static T Styled<T>(this T view, string style) where T : VisualElement
    {
        view.SetDynamicResource(VisualElement.StyleProperty, style);
        return view;
    }

    // A name for the screen reader where the view itself has no text.
    public static T Named<T>(this T view, string name) where T : BindableObject
    {
        SemanticProperties.SetDescription(view, name);
        return view;
    }

    public static Label Icon(string glyph, double size = 24, string token = "Muted")
    {
        var icon = new Label
        {
            Text = glyph, FontFamily = Icons.Font, FontSize = size, FontAutoScalingEnabled = false, LineHeight = 1,
            VerticalOptions = LayoutOptions.Center, HorizontalOptions = LayoutOptions.Center,
        };
        AutomationProperties.SetIsInAccessibleTree(icon, false);   // the text beside it says the same
        return icon.Tint(token);
    }

    public static Border Card(View content, double padding = Medium) => new() { Padding = padding, Content = content };

    public static BoxView Divider() => new() { HeightRequest = 1 };

    public static Button Secondary(string text) => new Button { Text = text }.Styled("SecondaryButton");

    // For work that cannot be undone; the page still asks before it does it.
    public static Button Danger(string text) => new Button { Text = text }.Styled("DangerButton");

    // A square button that shows only an icon; the name is read by the screen reader.
    public static Button IconButton(string glyph, string name) => new Button { Text = glyph }.Styled("IconButton").Named(name);

    // An icon in the title bar that opens a page.
    public static ToolbarItem HeaderIcon(string glyph, string name, Func<Task> open)
    {
        var item = new ToolbarItem { Text = name, IconImageSource = new FontImageSource { Glyph = glyph, FontFamily = Icons.Font, Size = 24 }.Tint(FontImageSource.ColorProperty, "OnHeader") }.Named(name);
        item.Clicked += async (_, _) => await open();
        return item;
    }

    // A tap on a whole card or row. A second tap while the first is still at work does nothing.
    public static T OnTap<T>(this T view, Func<Task> work) where T : View
    {
        var busy = false;
        var tap = new TapGestureRecognizer();
        tap.Tapped += async (_, _) =>
        {
            if (busy || !view.IsEnabled) return;
            busy = true;
            try { await work(); }
            finally { busy = false; }
        };
        view.GestureRecognizers.Add(tap);
        return view;
    }

    // A press that opens a page or starts a work; a second press while the first is still at work does nothing.
    public static Button OnClick(this Button button, Func<Task> work)
    {
        var busy = false;
        button.Clicked += async (_, _) =>
        {
            if (busy) return;
            busy = true;
            try { await work(); }
            finally { busy = false; }
        };
        return button;
    }

    // An icon on a soft square, the start of a menu row.
    public static Border IconBox(string glyph, Tone? tone = null, double size = 40)
    {
        var (background, ink) = tone is { } t ? StatusTones.Container(t) : ("PrimaryContainer", "OnPrimaryContainer");
        return new Border { WidthRequest = size, HeightRequest = size, Padding = 0, StrokeThickness = 0, StrokeShape = new RoundRectangle { CornerRadius = 12 }, VerticalOptions = LayoutOptions.Center, Content = Icon(glyph, size * 0.55, ink) }
            .Tint(VisualElement.BackgroundColorProperty, background);
    }

    // A row that opens a page: icon, words, something at the end (a number) and the arrow in the reading direction.
    public static Grid MenuRow(string glyph, string text, Func<Task> open, Tone? tone = null, View? end = null)
    {
        var row = new Grid { ColumnDefinitions = { new ColumnDefinition(GridLength.Auto), new ColumnDefinition(GridLength.Star), new ColumnDefinition(GridLength.Auto), new ColumnDefinition(GridLength.Auto) }, ColumnSpacing = Medium, Padding = new Thickness(14, 10), MinimumHeightRequest = 60 };
        row.Add(IconBox(glyph, tone));
        row.Add(new Label { Text = text, FontSize = 15, FontFamily = "VazirmatnSemibold", VerticalOptions = LayoutOptions.Center }, 1);
        if (end is not null)
        {
            end.VerticalOptions = LayoutOptions.Center;
            row.Add(end, 2);
        }
        row.Add(Icon(Icons.Forward), 3);
        return row.Named(text).OnTap(open);
    }

    // Rows in one card with thin lines between them.
    public static Border Rows(IEnumerable<View> rows)
    {
        var stack = new VerticalStackLayout();
        foreach (var row in rows)
        {
            if (stack.Children.Count > 0) stack.Children.Add(Divider());
            stack.Children.Add(row);
        }
        return Card(stack, 0);
    }

    // A code reads left to right in every language.
    public static Border CodeChip(string code) => new Border
    {
        Padding = new Thickness(8, 2), StrokeThickness = 0, StrokeShape = new RoundRectangle { CornerRadius = 8 }, VerticalOptions = LayoutOptions.Start,
        Content = new Label { Text = code, FontSize = 12, FontAttributes = FontAttributes.Bold, FlowDirection = FlowDirection.LeftToRight }.Tint("OnPrimaryContainer"),
    }.Tint(VisualElement.BackgroundColorProperty, "PrimaryContainer");

    // A status: icon and word on a soft background, so it does not depend on the colour alone.
    public static Border Chip(string text, Tone tone)
    {
        var (background, ink) = StatusTones.Container(tone);
        var glyph = tone switch
        {
            Tone.Success => Icons.CheckCircle,
            Tone.Warning => Icons.Schedule,
            Tone.Error => Icons.Error,
            Tone.Visit => Icons.Place,
            _ => Icons.Info,
        };
        var row = new HorizontalStackLayout { Spacing = 4, Children = { Icon(glyph, 16, ink), new Label { Text = text, FontSize = 12, VerticalOptions = LayoutOptions.Center }.Tint(ink) } };
        return new Border { Padding = new Thickness(8, 4), StrokeThickness = 0, StrokeShape = new RoundRectangle { CornerRadius = 14 }, HorizontalOptions = LayoutOptions.Start, Content = row }
            .Tint(VisualElement.BackgroundColorProperty, background);
    }

    // One piece of work: number or icon, name and code, details, time, status.
    public static Border WorkCard(string? number, string name, string? code, string details, string time, string status, Tone tone, View? actions = null)
    {
        var top = new Grid { ColumnDefinitions = { new ColumnDefinition(GridLength.Auto), new ColumnDefinition(GridLength.Star), new ColumnDefinition(GridLength.Auto) }, ColumnSpacing = 12 };
        if (number is not null)
            top.Add(new Border
            {
                WidthRequest = 32, HeightRequest = 32, Padding = 0, StrokeThickness = 0, StrokeShape = new RoundRectangle { CornerRadius = 16 }, VerticalOptions = LayoutOptions.Start,
                Content = new Label { Text = number, FontSize = 14, FontAttributes = FontAttributes.Bold, FontAutoScalingEnabled = false, HorizontalOptions = LayoutOptions.Center, VerticalOptions = LayoutOptions.Center }.Tint("OnPrimary"),
            }.Tint(VisualElement.BackgroundColorProperty, "Primary"));
        else top.Add(IconBox(Icons.Package2));
        var words = new VerticalStackLayout { Spacing = 2, Children = { new Label { Text = name, FontSize = 16, FontFamily = "VazirmatnSemibold" } } };
        if (details.Length > 0) words.Children.Add(new Label { Text = details, FontSize = 13 }.Tint("Muted"));
        top.Add(words, 1);
        if (!string.IsNullOrWhiteSpace(code)) top.Add(CodeChip(code), 2);
        var foot = new Grid { ColumnDefinitions = { new ColumnDefinition(GridLength.Star), new ColumnDefinition(GridLength.Auto), new ColumnDefinition(GridLength.Auto) }, ColumnSpacing = 6 };
        var clock = new Grid { ColumnDefinitions = { new ColumnDefinition(GridLength.Auto), new ColumnDefinition(GridLength.Star) }, ColumnSpacing = 6 };
        clock.Add(Icon(Icons.Schedule, 18));
        clock.Add(new Label { Text = time, FontSize = 13, VerticalOptions = LayoutOptions.Center }.Tint("Muted"), 1);
        foot.Add(clock);
        foot.Add(Chip(status, tone), 1);
        foot.Add(Icon(Icons.Forward, 20), 2);
        var stack = new VerticalStackLayout { Spacing = 10, Children = { top, Divider(), foot } };
        if (actions is not null) stack.Children.Add(actions);
        return Card(stack, 14).Named($"{number} {name} {code}, {details}, {time}, {status}".Trim());
    }

    // The day and hour in Iraq, whatever the clock of the phone is set to. The marks keep the day before the hour in a right-to-left line.
    public static string When(DateTimeOffset at) => "\u200E" + at.ToOffset(TimeSpan.FromHours(3)).ToString("yyyy-MM-dd'\u200E' HH:mm", System.Globalization.CultureInfo.InvariantCulture) + "\u200E";

    // The name over a group of fields.
    public static Label Section(string text) => new() { Text = text, FontSize = 16, FontFamily = "VazirmatnSemibold" };

    // A card with a name over what it holds.
    public static Border Group(string title, params View[] content)
    {
        var stack = new VerticalStackLayout { Spacing = Medium, Children = { Section(title) } };
        foreach (var view in content) stack.Children.Add(view);
        return Card(stack, Large);
    }

    // A quick action: an icon over its name; the name wraps and is never cut.
    public static Border ActionTile(string glyph, string text, Func<Task> open)
    {
        var box = IconBox(glyph);
        box.HorizontalOptions = LayoutOptions.Center;
        var words = new Label { Text = text, FontSize = 12, FontFamily = "VazirmatnSemibold", HorizontalTextAlignment = TextAlignment.Center };
        var tile = Card(new VerticalStackLayout { Spacing = 6, Children = { box, words } }, Small);
        tile.MinimumHeightRequest = 88;
        return tile.Named(text).OnTap(open);
    }

    // Tiles in rows of three; rows grow with their longest name.
    public static void FillTiles(Grid grid, IReadOnlyList<View> tiles)
    {
        grid.Children.Clear();
        grid.RowDefinitions.Clear();
        grid.ColumnDefinitions.Clear();
        grid.ColumnSpacing = grid.RowSpacing = Small;
        for (var i = 0; i < 3; i++) grid.ColumnDefinitions.Add(new ColumnDefinition(GridLength.Star));
        for (var i = 0; i < tiles.Count; i++)
        {
            if (i % 3 == 0) grid.RowDefinitions.Add(new RowDefinition(GridLength.Auto));
            grid.Add(tiles[i], i % 3, i / 3);
        }
    }

    // One fact of a record: icon, its name, and the value under it.
    public static Grid Fact(string glyph, string name, string value, bool leftToRight = false)
    {
        var row = new Grid { ColumnDefinitions = { new ColumnDefinition(GridLength.Auto), new ColumnDefinition(GridLength.Star) }, ColumnSpacing = Medium };
        row.Add(IconBox(glyph, size: 36));
        var text = new Label { Text = value, FontSize = 14 };
        // A phone number reads left to right, and still stands on the side of the reading direction.
        if (leftToRight)
        {
            text.FlowDirection = FlowDirection.LeftToRight;
            text.HorizontalOptions = LayoutOptions.Start;
        }
        row.Add(new VerticalStackLayout { Spacing = 2, VerticalOptions = LayoutOptions.Center, Children = { new Label { Text = name, FontSize = 12 }.Tint("Muted"), text } }, 1);
        return row;
    }

    // Where a work of several steps stands: a numbered round per step, ticked when done, with its name under it.
    public static Grid Steps(IReadOnlyList<string> names, int done)
    {
        var grid = new Grid { ColumnSpacing = 4 };
        for (var i = 0; i < names.Count; i++)
        {
            grid.ColumnDefinitions.Add(new ColumnDefinition(GridLength.Star));
            var (reached, current) = (i < done, i == done);
            var round = new Border
            {
                WidthRequest = 32, HeightRequest = 32, Padding = 0, StrokeThickness = current ? 2 : 0, StrokeShape = new RoundRectangle { CornerRadius = 16 }, HorizontalOptions = LayoutOptions.Center,
                Content = reached ? Icon(Icons.Check, 18, "OnPrimary") : new Label { Text = (i + 1).ToString(System.Globalization.CultureInfo.InvariantCulture), FontSize = 13, FontAutoScalingEnabled = false, HorizontalOptions = LayoutOptions.Center, VerticalOptions = LayoutOptions.Center }.Tint(current ? "OnPrimaryContainer" : "Muted"),
            };
            round.Tint(Border.StrokeProperty, "PrimaryBrush").Tint(VisualElement.BackgroundColorProperty, reached ? "Primary" : current ? "PrimaryContainer" : "CardSoft");
            var name = new Label { Text = names[i], FontSize = 11, HorizontalTextAlignment = TextAlignment.Center }.Tint(current ? "OnSurface" : "Muted");
            grid.Add(new VerticalStackLayout { Spacing = 4, Children = { round, name } }.Named((reached ? "✓ " : "") + names[i]), i);
        }
        return grid;
    }

    // Keeps the message and the main button of a form in view, under the part that scrolls.
    public static Grid WithBottomBar(View content, params View[] bar)
    {
        var bottom = new VerticalStackLayout { Spacing = Small, Padding = new Thickness(Large, Small) };
        foreach (var view in bar) bottom.Children.Add(view);
        var page = new Grid { RowDefinitions = { new RowDefinition(GridLength.Star), new RowDefinition(GridLength.Auto) } };
        page.Add(content);
        page.Add(bottom, 0, 1);
        return page;
    }

    // Two views side by side: the first takes the room that is left.
    public static Grid Pair(View first, View second)
    {
        var grid = new Grid { ColumnDefinitions = { new ColumnDefinition(GridLength.Star), new ColumnDefinition(GridLength.Auto) }, ColumnSpacing = Small };
        grid.Add(first);
        grid.Add(second, 1);
        return grid;
    }

    // The empty, failed and waiting states of a list. With "retry" the page gives the way to try again.
    public static View State(string glyph, string text, Func<Task>? retry = null)
    {
        var stack = new VerticalStackLayout
        {
            Spacing = Medium, Padding = new Thickness(24, 40), HorizontalOptions = LayoutOptions.Fill,
            Children = { Icon(glyph, 40), new Label { Text = text, HorizontalTextAlignment = TextAlignment.Center }.Tint("Muted") },
        };
        if (retry is not null)
        {
            var again = Secondary(Texts.Get("app.retry"));
            again.HorizontalOptions = LayoutOptions.Center;
            again.Clicked += async (_, _) =>
            {
                again.IsEnabled = false;
                try { await retry(); }
                finally { again.IsEnabled = true; }
            };
            stack.Children.Add(again);
        }
        return stack;
    }

    public static View Empty(string text) => State(Icons.Inbox, text);
    public static View Failed(string text, Func<Task>? retry = null) => State(Icons.CloudOff, text, retry);
}
