using System.Globalization;
using LifeDrop.Mobile.Appearance;
using LifeDrop.Mobile.Localization;
using LifeDrop.Mobile.Visits;

namespace LifeDrop.Mobile;

// The user's orders that are not sent yet (plan step 5.144-11), newest first; the web panel shows the same ones. From a customer's profile only that customer's.
public sealed class OrderDraftsPage : ContentPage
{
    private readonly Guid? _customerId;
    private readonly VerticalStackLayout _list = new() { Spacing = 12 };
    private readonly ActivityIndicator _spinner = new() { IsVisible = false };
    private readonly Label _message = new() { IsVisible = false };

    public OrderDraftsPage(Guid? customerId = null)
    {
        _customerId = customerId;
        FlowDirection = AppLanguage.Direction;
        Title = Texts.Get("app.drafts.title");
        Content = new ScrollView { Content = new VerticalStackLayout { Padding = 16, Spacing = 12, Children = { _spinner, _message, _list } } };
    }

    protected override async void OnAppearing()
    {
        base.OnAppearing();
        await LoadAsync();   // also when coming back from an order
    }

    private async Task LoadAsync()
    {
        if (TrackingHost.OrdersApi is not { } api)
        {
            AppLanguage.ShowRoot(new MainPage());
            return;
        }
        _spinner.IsVisible = _spinner.IsRunning = true;
        _message.IsVisible = false;
        _list.Children.Clear();
        try
        {
            using var cts = new CancellationTokenSource(TimeSpan.FromSeconds(30));
            var (result, drafts) = await api.ListDraftsAsync(cts.Token);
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
            var shown = drafts.Where(d => _customerId is null || d.CustomerId == _customerId).ToList();
            _list.Children.Clear();
            foreach (var draft in shown) _list.Children.Add(Card(draft));
            if (shown.Count == 0) Show(Texts.Get("app.drafts.none"));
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

    private View Card(SavedOrderDraft draft)
    {
        var name = draft.CustomerName is null ? Texts.Get("app.drafts.noCustomer") : $"{draft.CustomerCode} · {draft.CustomerName}";
        var open = new Button { Text = Texts.Get("app.drafts.continue") };
        open.Clicked += async (_, _) => await ContinueAsync(draft);
        var delete = Ui.Danger(Texts.Get("app.drafts.delete"));
        delete.Clicked += async (_, _) => await DeleteAsync(draft);
        var card = new VerticalStackLayout
        {
            Spacing = 6,
            Children =
            {
                new Label { Text = name, FontSize = 15, FontFamily = "VazirmatnSemibold" },
                new Label { Text = Texts.Get("app.drafts.lines", ("count", draft.Lines.Count.ToString(CultureInfo.InvariantCulture))), FontSize = 13 },
                new Label { Text = draft.UpdatedAt.ToLocalTime().ToString("yyyy-MM-dd HH:mm", CultureInfo.InvariantCulture), FontSize = 12 }.Tint("Muted"),
            }
        };
        if (!string.IsNullOrWhiteSpace(draft.Note)) card.Children.Add(new Label { Text = draft.Note, FontSize = 12 });
        card.Children.Add(Ui.Pair(open, delete));
        return Ui.Card(card, Ui.Large);
    }

    private async Task ContinueAsync(SavedOrderDraft draft)
    {
        if (draft.CustomerId is { } customer)
        {
            await Navigation.PushAsync(new OrderPage(customer, draft.CustomerName, saved: draft));
            return;
        }
        // A draft written in the web panel may have no customer yet.
        await Navigation.PushAsync(new CustomerPickPage(async picked => await Navigation.PushAsync(new OrderPage(picked.Id, picked.Name, saved: draft))));
    }

    private async Task DeleteAsync(SavedOrderDraft draft)
    {
        if (TrackingHost.OrdersApi is not { } api) return;
        if (!await this.AskAsync(Texts.Get("app.drafts.delete"), Texts.Get("app.drafts.deleteAsk"), Texts.Get("app.yes"), Texts.Get("app.cancel"))) return;
        VisitActionResult result;
        try
        {
            using var cts = new CancellationTokenSource(TimeSpan.FromSeconds(20));
            result = await api.DeleteDraftAsync(draft.Id, cts.Token);
        }
        catch (OperationCanceledException)
        {
            result = VisitActionResult.NetworkError;
        }
        if (result == VisitActionResult.SessionExpired)
        {
            AppLanguage.ShowRoot(new MainPage());
            return;
        }
        await LoadAsync();
        if (result is not (VisitActionResult.Success or VisitActionResult.NotFound)) Show(VisitLifecycle.Describe(result));
    }

    private void Show(string text)
    {
        _message.Text = text;
        _message.IsVisible = true;
    }
}
