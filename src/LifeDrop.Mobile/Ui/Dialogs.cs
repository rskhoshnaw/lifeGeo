using LifeDrop.Mobile.Localization;

namespace LifeDrop.Mobile;

// The questions and messages of the app in its own look (plan step 5.144). The answers are those of the phone's own windows: false or null when the user leaves without choosing.
// "Allow all the time" keeps the phone's own window (HomePage.AskAlwaysLocationAsync): its text and order are those of the Google Play form.
public static class Dialogs
{
    private static Label Heading(string title) => new() { Text = title, FontSize = 18, FontAttributes = FontAttributes.Bold, HorizontalTextAlignment = TextAlignment.Center };

    private static ScrollView Words(string text) => new() { MaximumHeightRequest = 360, Content = new Label { Text = text, FontSize = 14, LineHeight = 1.3, HorizontalTextAlignment = TextAlignment.Center } };

    private static VerticalStackLayout Body(string glyph, string title, bool danger, params View[] rest)
    {
        var icon = Ui.IconBox(glyph, danger ? Appearance.Tone.Error : null, 56);
        icon.HorizontalOptions = LayoutOptions.Center;
        var stack = new VerticalStackLayout { Padding = 24, Spacing = 14, Children = { icon, Heading(title) } };
        foreach (var view in rest) stack.Children.Add(view);
        return stack;
    }

    // Two buttons of the same width; with long words they stand one above the other.
    private static View Buttons(Button yes, Button no)
    {
        if (yes.Text.Length + no.Text.Length > 22) return new VerticalStackLayout { Spacing = 10, Children = { yes, no } };
        var row = new Grid { ColumnDefinitions = { new ColumnDefinition(GridLength.Star), new ColumnDefinition(GridLength.Star) }, ColumnSpacing = 10 };
        row.Add(no);
        row.Add(yes, 1);
        return row;
    }

    private static Button Then(this Button button, Action work)
    {
        button.Clicked += (_, _) => work();
        return button;
    }

    public static Task<bool> AskAsync(this Page from, string title, string text, string yes, string no, string glyph = Icons.Help, bool danger = false) => Popup.ShowAsync<bool>(from, PopupPlace.Center, answer =>
        Body(glyph, title, danger, Words(text), Buttons((danger ? Ui.Danger(yes) : new Button { Text = yes }).Then(() => answer(true)), Ui.Secondary(no).Then(() => answer(false)))));

    public static Task TellAsync(this Page from, string title, string text, string glyph = Icons.Info) => Popup.ShowAsync<bool>(from, PopupPlace.Center, answer =>
        Body(glyph, title, false, Words(text), new Button { Text = Texts.Get("app.ok") }.Then(() => answer(true))));

    // The text the user wrote ("" when it was left empty), or null when they left.
    public static Task<string?> WriteAsync(this Page from, string title, string text, int maxLength = -1, string? yes = null) => Popup.ShowAsync<string>(from, PopupPlace.Center, answer =>
    {
        var field = new Editor { AutoSize = EditorAutoSizeOption.TextChanges, MinimumHeightRequest = 72, MaximumHeightRequest = 160, MaxLength = maxLength > 0 ? maxLength : int.MaxValue }.Named(text);
        field.Loaded += async (_, _) => { await Task.Delay(200); field.Focus(); };   // ready to type, like the question of the phone was
        return Body(Icons.Edit, title, false, new Label { Text = text, FontSize = 14, HorizontalTextAlignment = TextAlignment.Center }.Tint("Muted"), new FieldFrame(field),
            Buttons(new Button { Text = yes ?? Texts.Get("app.ok") }.Then(() => answer(field.Text ?? "")), Ui.Secondary(Texts.Get("app.cancel")).Then(() => answer(null))));
    });

    // One of a few; the words of the choice, or null.
    public static async Task<string?> PickAsync(this Page from, string title, string close, params string[] options) =>
        await ChooseAsync(from, title, options, close: close) is { } index ? options[index] : null;

    // The position of the choice, or null. "fromHeader" = the button is in the header: the list opens right under it.
    public static async Task<int?> ChooseAsync(Page from, string title, IReadOnlyList<string> options, int selected = -1, bool fromHeader = false, string? close = null) =>
        await Popup.ShowAsync<int?>(from, fromHeader ? PopupPlace.Top : PopupPlace.Center, answer =>
        {
            var rows = new VerticalStackLayout();
            for (var i = 0; i < options.Count; i++)
            {
                var index = i;
                var chosen = i == selected;
                var row = new Grid { ColumnDefinitions = { new ColumnDefinition(GridLength.Star), new ColumnDefinition(GridLength.Auto) }, MinimumHeightRequest = 52, Padding = new Thickness(20, 8) };
                row.Add(new Label { Text = options[i], FontSize = 16, VerticalOptions = LayoutOptions.Center, FontAttributes = chosen ? FontAttributes.Bold : FontAttributes.None }.Tint(chosen ? "Primary" : "OnSurface"));
                if (chosen) row.Add(Ui.Icon(Icons.CheckCircle, 24, "Primary"), 1);
                if (i > 0) rows.Children.Add(Ui.Divider());
                rows.Children.Add(row.Named(options[i]).OnTap(() => { answer(index); return Task.CompletedTask; }));
            }
            var list = new ScrollView { Content = rows, MaximumHeightRequest = 420 };
            if (fromHeader) return new VerticalStackLayout { Padding = new Thickness(0, 6), Children = { list } };
            var heading = Heading(title);
            heading.Margin = new Thickness(20, 20, 20, 8);
            var cancel = Ui.Secondary(close ?? Texts.Get("app.cancel")).Then(() => answer(null));
            cancel.Margin = new Thickness(20, 8, 20, 20);
            return new VerticalStackLayout { Children = { heading, list, cancel } };
        });

    // The end of the shift: how long it was and the visits of today, then the question.
    public static Task<bool> EndShiftAsync(this Page from, string time, Appearance.PlanProgress? visits) => Popup.ShowAsync<bool>(from, PopupPlace.Bottom, answer =>
    {
        var figures = new Grid { ColumnSpacing = 10, ColumnDefinitions = { new ColumnDefinition(GridLength.Star) } };
        figures.Add(Figure(Icons.Timer, Texts.Get("app.today.shiftTime"), time));
        if (visits is { Total: > 0 })
        {
            figures.ColumnDefinitions.Add(new ColumnDefinition(GridLength.Star));
            figures.Add(Figure(Icons.TaskAlt, Texts.Get("app.shiftEnd.visits"), $"{visits.Done} / {visits.Total}"), 1);
        }
        var handle = new Border { WidthRequest = 40, HeightRequest = 4, Padding = 0, StrokeThickness = 0, StrokeShape = new Microsoft.Maui.Controls.Shapes.RoundRectangle { CornerRadius = 2 }, HorizontalOptions = LayoutOptions.Center }.Tint(VisualElement.BackgroundColorProperty, "Outline");
        return new VerticalStackLayout
        {
            Padding = new Thickness(20, 12, 20, 24), Spacing = 16,
            Children =
            {
                handle, Heading(Texts.Get("app.shiftEnd.title")), figures,
                new Label { Text = Texts.Get("app.home.endShiftQuestion"), FontSize = 14, HorizontalTextAlignment = TextAlignment.Center }.Tint("Muted"),
                new Button { Text = Texts.Get("app.home.endShift") }.Then(() => answer(true)),
                Ui.Secondary(Texts.Get("app.cancel")).Then(() => answer(false)),
            },
        };
    });

    private static Border Figure(string glyph, string caption, string value)
    {
        var head = new HorizontalStackLayout { Spacing = 6, HorizontalOptions = LayoutOptions.Center, Children = { Ui.Icon(glyph, 18, "Primary"), new Label { Text = caption, FontSize = 12, VerticalOptions = LayoutOptions.Center }.Tint("Muted") } };
        var number = new Label { Text = value, FontSize = 22, FontAttributes = FontAttributes.Bold, FlowDirection = FlowDirection.LeftToRight, HorizontalOptions = LayoutOptions.Center };
        return new Border { Padding = 14, StrokeThickness = 0, StrokeShape = new Microsoft.Maui.Controls.Shapes.RoundRectangle { CornerRadius = 14 }, Content = new VerticalStackLayout { Spacing = 4, Children = { head, number } } }
            .Tint(VisualElement.BackgroundColorProperty, "CardSoft");
    }
}
