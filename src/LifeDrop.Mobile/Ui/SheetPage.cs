using LifeDrop.Mobile.Localization;
using Microsoft.Maui.Controls.PlatformConfiguration;
using Microsoft.Maui.Controls.PlatformConfiguration.iOSSpecific;
using Page = Microsoft.Maui.Controls.Page;
using ScrollView = Microsoft.Maui.Controls.ScrollView;
using Microsoft.Maui.Controls.Shapes;

namespace LifeDrop.Mobile;

// A window that comes up from the bottom over the page, for a short choice. A tap outside, "cancel" or the back button closes it without a choice.
public sealed class SheetPage : ContentPage
{
    private readonly TaskCompletionSource<int?> _result = new();

    private SheetPage(string title, IReadOnlyList<string> options, int selected)
    {
        FlowDirection = AppLanguage.Direction;
        ControlTemplate = null;   // no strip and no bar over the page below
        this.Tint(BackgroundColorProperty, "SheetShade");
        On<iOS>().SetModalPresentationStyle(UIModalPresentationStyle.OverFullScreen);
        var rows = new VerticalStackLayout();
        for (var i = 0; i < options.Count; i++)
        {
            var index = i;
            var chosen = i == selected;
            var row = new Grid { ColumnDefinitions = { new ColumnDefinition(GridLength.Star), new ColumnDefinition(GridLength.Auto) }, MinimumHeightRequest = 52, Padding = new Thickness(20, 0) };
            row.Add(new Label { Text = options[i], FontSize = 16, VerticalOptions = LayoutOptions.Center, FontAttributes = chosen ? FontAttributes.Bold : FontAttributes.None }.Tint(chosen ? "Primary" : "OnSurface"));
            if (chosen) row.Add(Ui.Icon(Icons.CheckCircle, 24, "Primary"), 1);
            row.Named(options[i]);
            row.OnTap(() => { _result.TrySetResult(index); return Task.CompletedTask; });
            rows.Children.Add(row);
        }
        var cancel = Ui.Secondary(Texts.Get("app.cancel"));
        cancel.Margin = new Thickness(20, 8, 20, 20);
        cancel.Clicked += (_, _) => _result.TrySetResult(null);
        var handle = new Border { WidthRequest = 40, HeightRequest = 4, StrokeThickness = 0, StrokeShape = new RoundRectangle { CornerRadius = 2 }, HorizontalOptions = LayoutOptions.Center, Margin = new Thickness(0, 10, 0, 4) }.Tint(BackgroundColorProperty, "FieldOutline");
        var sheet = new Border
        {
            Padding = 0, StrokeThickness = 0, StrokeShape = new RoundRectangle { CornerRadius = new CornerRadius(20, 20, 0, 0) },
            Content = new VerticalStackLayout { Children = { handle, new Label { Text = title, FontSize = 18, FontAttributes = FontAttributes.Bold, Margin = new Thickness(20, 8) }, new ScrollView { Content = rows, MaximumHeightRequest = 420 }, cancel } },
        };
        var outside = new BoxView { Color = Themes.Clear, BackgroundColor = Themes.Clear, HeightRequest = -1, VerticalOptions = LayoutOptions.Fill };
        outside.Named(Texts.Get("app.cancel"));
        outside.OnTap(() => { _result.TrySetResult(null); return Task.CompletedTask; });
        var grid = new Grid { RowDefinitions = { new RowDefinition(GridLength.Star), new RowDefinition(GridLength.Auto) } };
        grid.Add(outside, 0, 0);
        grid.Add(sheet, 0, 1);
        Content = grid;
    }

    protected override bool OnBackButtonPressed()
    {
        _result.TrySetResult(null);
        return true;
    }

    // The position of the chosen option, or null.
    public static async Task<int?> ChooseAsync(Page from, string title, IReadOnlyList<string> options, int selected = -1)
    {
        if (from.Navigation.ModalStack.OfType<SheetPage>().Any()) return null;   // a double tap opens one window
        var sheet = new SheetPage(title, options, selected);
        await from.Navigation.PushModalAsync(sheet, animated: false);
        var picked = await sheet._result.Task;
        if (from.Navigation.ModalStack.Contains(sheet)) await from.Navigation.PopModalAsync(animated: false);
        return picked;
    }
}
