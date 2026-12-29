using System.Globalization;
using LifeDrop.Mobile.Appearance;
using LifeDrop.Mobile.Localization;
using LifeDrop.Mobile.Visits;

namespace LifeDrop.Mobile;

// Approvals of daily work (plan step 5.144-14): what waits for this user's decision, his own requests and what became of them. The server says who may decide what.
public sealed class ApprovalsPage : ContentPage
{
    private readonly VerticalStackLayout _list = new() { Spacing = 12 };
    private readonly ActivityIndicator _spinner = new() { IsVisible = false };
    private readonly Label _message = new() { IsVisible = false };

    public ApprovalsPage()
    {
        FlowDirection = AppLanguage.Direction;
        Title = Texts.Get("web.tab.approvals");
        Content = new ScrollView { Content = new VerticalStackLayout { Padding = 16, Spacing = 12, Children = { _spinner, _message, _list } } };
    }

    protected override async void OnAppearing()
    {
        base.OnAppearing();
        await LoadAsync();
    }

    private async Task LoadAsync()
    {
        if (TrackingHost.AccountApi is not { } api)
        {
            AppLanguage.ShowRoot(new MainPage());
            return;
        }
        _spinner.IsVisible = _spinner.IsRunning = true;
        try
        {
            using var cts = new CancellationTokenSource(TimeSpan.FromSeconds(30));
            var (result, rows) = await api.GetWorkRequestsAsync(cts.Token);
            if (result == VisitActionResult.SessionExpired)
            {
                AppLanguage.ShowRoot(new MainPage());
                return;
            }
            if (result != VisitActionResult.Success)
            {
                Show(VisitLifecycle.Describe(result));
                return;
            }
            _list.Children.Clear();
            foreach (var row in WorkRequests.Sorted(rows)) _list.Children.Add(Card(row));
        }
        catch (OperationCanceledException)
        {
            Show(Texts.Get("app.timeout"));
        }
        finally
        {
            _spinner.IsVisible = _spinner.IsRunning = false;
        }
    }

    private static string Number(decimal value) => value.ToString("#,##0.###", CultureInfo.InvariantCulture);

    private static Label Small(string text) => new() { Text = text, FontSize = 13 };

    private View Card(MyWorkRequest row)
    {
        var card = new VerticalStackLayout
        {
            Spacing = 6,
            Children =
            {
                new Label { Text = row.Title, FontSize = 15, FontFamily = "VazirmatnSemibold" },
                Small(Texts.Get("web.work.kind." + row.Kind)),
                Ui.Chip(Texts.Get("web.buy.status." + row.Status), row.Status == "approved" ? Tone.Success : row.Status == "submitted" ? Tone.Warning : Tone.Neutral),
            }
        };
        if (row.Percent is { } percent)
            card.Children.Add(Small(Texts.Get("web.work.discount", ("percent", $"\u200E{Number(percent)}%\u200E"), ("total", row.Amount is { } total ? $"{Number(total)} {row.Currency}" : "—"))));
        else if (row is { From: { } from, To: { } to })
            card.Children.Add(Small($"{Texts.Get("web.work.action." + (row.Action ?? "count"))} · {Texts.Get("web.work.change", ("from", Number(from)), ("to", Number(to)))}"));
        else if (row.Amount is { } amount)
            card.Children.Add(Small($"{Number(amount)} {row.Currency}"));
        // A voucher is not approved blind: its lines.
        foreach (var line in row.Lines ?? [])
            card.Children.Add(Small($"\u200E{line.Code}\u200E {line.Name}: {(line.Debit > 0 ? Number(line.Debit) : "0")} / {(line.Credit > 0 ? Number(line.Credit) : "0")} {line.Currency}"));
        if (!string.IsNullOrWhiteSpace(row.Reason)) card.Children.Add(Small(row.Reason));
        if (!string.IsNullOrWhiteSpace(row.Note)) card.Children.Add(Small(row.Note));
        card.Children.Add(new Label { Text = $"{row.RequestedBy} · {row.RequestedAt.ToLocalTime().ToString("yyyy-MM-dd HH:mm", CultureInfo.InvariantCulture)}", FontSize = 12 }.Tint("Muted"));
        if (row.Status == "submitted" && row.MayDecide)
        {
            var approve = new Button { Text = Texts.Get(row.Kind == "unbatched_handover" ? "web.work.letGo" : "web.returns.approve") };
            approve.Clicked += async (_, _) => await ApproveAsync(row);
            var reject = Ui.Danger(Texts.Get("web.returns.reject"));
            reject.Clicked += async (_, _) => await RejectAsync(row);
            card.Children.Add(Ui.Pair(approve, reject));
        }
        if (row.Status == "submitted" && row.Mine)
        {
            var back = Ui.Secondary(Texts.Get("web.work.takeBack"));
            back.Clicked += async (_, _) => await RunAsync((api, token) => api.TakeBackAsync(row.Id, token));
            card.Children.Add(back);
        }
        return Ui.Card(card, Ui.Large);
    }

    // An approval does the work at once: asked once more.
    private async Task ApproveAsync(MyWorkRequest row)
    {
        var yes = Texts.Get(row.Kind == "unbatched_handover" ? "web.work.letGo" : "web.returns.approve");
        if (!await this.AskAsync(yes, row.Title, Texts.Get("app.yes"), Texts.Get("app.cancel"))) return;
        await RunAsync((api, token) => api.DecideAsync(row.Id, true, null, token));
    }

    private async Task RejectAsync(MyWorkRequest row)
    {
        var note = (await this.WriteAsync(Texts.Get("web.returns.reject"), Texts.Get("app.followup.reason"), 500))?.Trim();
        if (string.IsNullOrEmpty(note)) return;   // refusing needs a reason
        await RunAsync((api, token) => api.DecideAsync(row.Id, false, note, token));
    }

    private async Task RunAsync(Func<IAccountApiClient, CancellationToken, Task<VisitActionResult>> step)
    {
        if (TrackingHost.AccountApi is not { } api) return;
        _list.IsEnabled = false;
        VisitActionResult result;
        try
        {
            using var cts = new CancellationTokenSource(TimeSpan.FromSeconds(30));
            result = await step(api, cts.Token);
        }
        catch (OperationCanceledException)
        {
            result = VisitActionResult.NetworkError;
        }
        _list.IsEnabled = true;
        if (result == VisitActionResult.SessionExpired)
        {
            AppLanguage.ShowRoot(new MainPage());
            return;
        }
        _message.IsVisible = false;
        await LoadAsync();
        if (result != VisitActionResult.Success) Show(VisitLifecycle.Describe(result));
    }

    private void Show(string? text)
    {
        _message.Text = text;
        _message.IsVisible = !string.IsNullOrEmpty(text);
    }
}
