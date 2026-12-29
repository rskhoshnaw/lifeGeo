using LifeDrop.Mobile.Appearance;
using LifeDrop.Mobile.Localization;

namespace LifeDrop.Mobile;

// "More" (plan step 5.144): every work that has no tab of its own, in groups, the language, the help and the way out. What a user may not open is not shown (AppMenu).
public sealed class MorePage : ContentPage
{
    private readonly VerticalStackLayout _groups = new() { Spacing = 20 };

    public MorePage()
    {
        FlowDirection = AppLanguage.Direction;
        Title = Texts.Get("app.tab.more");
        Content = new ScrollView { Content = new VerticalStackLayout { Padding = 16, Spacing = 20, Children = { _groups, new SignOut(this, _groups) } } };
        Render();
    }

    protected override void OnAppearing()
    {
        base.OnAppearing();
        Render();   // the waiting items and the permissions may have changed
    }

    private void Render()
    {
        _groups.Children.Clear();
        _groups.Children.Add(Who());
        foreach (var (group, places) in Tabs.Menu.More)
        {
            var rows = places.Select(Row).ToList();
            if (group == MenuGroup.Phone) rows.Add(SignOut.LanguageRow(this));
            if (group == MenuGroup.Help) rows.Add(SignOut.SupportRow());
            _groups.Children.Add(new VerticalStackLayout
            {
                Spacing = 8,
                Children = { new Label { Text = Texts.Get("app.menu." + group.ToString().ToLowerInvariant()), FontSize = 13, FontAttributes = FontAttributes.Bold, Margin = new Thickness(4, 0) }.Tint("Muted"), Ui.Rows(rows) },
            });
        }
    }

    private View Row(Place place)
    {
        var (glyph, text) = Places.Face(place);
        if (place != Place.Pending) return Ui.MenuRow(glyph, text, () => Places.OpenAsync(place, Navigation), Places.ToneOf(place));
        // "On the phone (3)": the work kept for the internet; refused items are counted apart so they are not missed.
        var counts = TrackingHost.WorkQueue?.Counts ?? new LifeDrop.Mobile.Offline.WorkCounts(0, 0, 0);
        text = counts.NeedsAttention > 0 ? Texts.Get("app.pending.buttonAttention", ("waiting", counts.Waiting), ("attention", counts.NeedsAttention)) : Texts.Get("app.pending.button", ("waiting", counts.Waiting));
        return Ui.MenuRow(glyph, text, () => Places.OpenAsync(place, Navigation), counts.NeedsAttention > 0 ? Tone.Error : counts.Waiting > 0 ? Tone.Warning : Tone.Success);
    }

    private View Who()
    {
        var email = Preferences.Get("LastEmail", "");
        var row = Ui.MenuRow(Icons.Person, email, () => Places.OpenAsync(Place.Account, Navigation));
        return Ui.Card(row, 0);
    }
}
