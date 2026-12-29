using LifeDrop.Mobile.Appearance;
using LifeDrop.Mobile.Localization;
using LifeDrop.Mobile.Visits;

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
        var approvals = new ContentView { IsVisible = false };
        _groups.Children.Add(approvals);
        _ = ShowApprovalsAsync(approvals);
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

    // "Approvals" only when something waits for this user: to decide, or his own request (plan step 5.144-14). Without internet there is no row.
    private async Task ShowApprovalsAsync(ContentView holder)
    {
        if (TrackingHost.AccountApi is not { } api) return;
        try
        {
            using var cts = new CancellationTokenSource(TimeSpan.FromSeconds(10));
            var (result, rows) = await api.GetWorkRequestsAsync(cts.Token);
            var waiting = rows.Count(r => r.NeedsMe);
            if (result != VisitActionResult.Success || waiting == 0) return;
            holder.Content = Ui.Rows([Ui.MenuRow(Icons.CheckCircle, $"{Texts.Get("web.tab.approvals")} ({waiting})", () => Navigation.PushAsync(new ApprovalsPage()), Tone.Warning)]);
            holder.IsVisible = true;
        }
        catch (Exception)
        {
            // no row this time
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
