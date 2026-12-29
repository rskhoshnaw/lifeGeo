using LifeDrop.Mobile.Appearance;
using LifeDrop.Mobile.Localization;
using Microsoft.Maui.Controls.Shapes;

namespace LifeDrop.Mobile;

// The bar at the bottom of a tab (put on every page by Styles.xaml, visible only where the page is a tab): the chosen tab has a filled pill and bold text, "On the phone" (or "More") the number of items waiting.
public sealed class TabBar : ContentView
{
    public TabBar()
    {
        IsVisible = false;
        this.Tint(BackgroundColorProperty, "Card");
        Loaded += (_, _) =>
        {
            Tabs.Changed += Render;
            Render();
        };
        Unloaded += (_, _) => Tabs.Changed -= Render;
    }

    protected override void OnParentChanged()
    {
        base.OnParentChanged();
        Render();
    }

    private void Render()
    {
        Element? element = this;
        while (element is not null and not Page) element = element.Parent;
        if (Tabs.TabOf(element as Page) is not { } current)
        {
            IsVisible = false;
            return;
        }
        var tabs = Tabs.Menu.Tabs;
        var row = new Grid { Padding = new Thickness(4, 8, 4, 6), HorizontalOptions = LayoutOptions.Fill };
        for (var i = 0; i < tabs.Count; i++)
        {
            row.ColumnDefinitions.Add(new ColumnDefinition(GridLength.Star));
            row.Add(Item(tabs[i], tabs[i] == current), i);
        }
        Content = new VerticalStackLayout { Children = { Ui.Divider(), row } };
        IsVisible = true;
    }

    private static View Item(AppTab tab, bool chosen)
    {
        var (glyph, text) = Tabs.Face(tab);
        var pill = new Border
        {
            WidthRequest = 56, HeightRequest = 30, Padding = 0, StrokeThickness = 0, StrokeShape = new RoundRectangle { CornerRadius = 15 }, HorizontalOptions = LayoutOptions.Center,
            BackgroundColor = Themes.Clear, Content = Ui.Icon(glyph, 24, chosen ? "OnPrimary" : "Muted"),
        };
        if (chosen) pill.Tint(BackgroundColorProperty, "Primary");
        var icon = new Grid { HorizontalOptions = LayoutOptions.Center, Children = { pill } };
        var waiting = tab == (Tabs.Menu.Tabs.Contains(AppTab.Pending) ? AppTab.Pending : AppTab.More) ? Tabs.Waiting : 0;
        if (waiting > 0) icon.Add(Badge(waiting));
        var item = new VerticalStackLayout
        {
            Spacing = 2, MinimumHeightRequest = 50,
            Children =
            {
                icon,
                // Five words must fit side by side, also with a large system font: they do not grow with it.
                new Label { Text = text, FontSize = 12, FontAutoScalingEnabled = false, HorizontalTextAlignment = TextAlignment.Center, LineBreakMode = LineBreakMode.WordWrap, MaxLines = 2, FontAttributes = chosen ? FontAttributes.Bold : FontAttributes.None }
                    .Tint(chosen ? "Primary" : "Muted"),
            },
        };
        item.Named(waiting > 0 ? $"{text}, {Texts.Get("app.pending.button", ("waiting", waiting))}" : text);
        item.OnTap(() => Tabs.ShowAsync(tab));
        return item;
    }

    public static Border Badge(int count) => new Border
    {
        Padding = new Thickness(5, 0), MinimumWidthRequest = 18, HeightRequest = 18, StrokeThickness = 0, StrokeShape = new RoundRectangle { CornerRadius = 9 },
        HorizontalOptions = LayoutOptions.End, VerticalOptions = LayoutOptions.Start,
        Content = new Label { Text = count > 99 ? "99+" : count.ToString(), FontSize = 11, FontAutoScalingEnabled = false, FontAttributes = FontAttributes.Bold, HorizontalOptions = LayoutOptions.Center, VerticalOptions = LayoutOptions.Center }.Tint("OnErrorContainer"),
    }.Tint(BackgroundColorProperty, "ErrorContainer");
}
