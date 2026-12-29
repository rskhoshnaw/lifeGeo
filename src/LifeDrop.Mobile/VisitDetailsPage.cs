using LifeDrop.Mobile.Appearance;
using LifeDrop.Mobile.Localization;
using LifeDrop.Mobile.Visits;
using System;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;

namespace LifeDrop.Mobile;

// Visit details and its next step (plan steps 1.11, 1.12; PRD §5.2, §5.3): start trip, arrive, check in with GPS,
// then the report and check-out. Every button is disabled while a request runs. A report that is not saved never
// starts check-out; when the report is saved but check-out is refused, only check-out is offered again.
// The look (plan step 5.144-3): the customer and the steps on top, the other works as tiles, the result as a list, one main button at the bottom.
public sealed class VisitDetailsPage : ContentPage
{
    private static readonly string[] OutcomeChoices = ["products_presented", "order_intent", "order_placed", "follow_up_needed", "no_interest", "other"];

    private readonly VisitLifecycle _lifecycle;
    private bool _reportLoaded;

    private readonly Label _customerLabel = new() { FontSize = 20, FontFamily = "VazirmatnSemibold" };
    private readonly ContentView _codeHolder = new() { VerticalOptions = LayoutOptions.Start };
    private readonly Label _detailsLabel = new() { FontSize = 13 };
    private readonly Label _timeLabel = new() { FontSize = 13 };
    private readonly ContentView _statusHolder = new() { HorizontalOptions = LayoutOptions.Start };
    private readonly Label _reasonLabel = new() { IsVisible = false };
    private readonly ContentView _stepsBar = new();
    private readonly ChoiceList _outcomes = new(OutcomeChoices.Select(c => Texts.Get("app.outcome." + c)).ToList());
    private readonly Editor _note = new() { AutoSize = EditorAutoSizeOption.TextChanges, MaxLength = 2000, HeightRequest = 120 };
    private readonly Label _reportSaved = new() { IsVisible = false };
    private readonly Border _reportForm;
    private readonly Label _pending = new() { FontSize = 13 };
    private readonly Border _pendingCard;
    private readonly Button _step = new() { IsVisible = false };
    private readonly Button _submit = new();
    private readonly Button _retry = Ui.Secondary("");
    private readonly ActivityIndicator _spinner = new() { IsVisible = false };
    private readonly Label _message = new() { IsVisible = false };

    public VisitDetailsPage(VisitLifecycle lifecycle)
    {
        _lifecycle = lifecycle;
        FlowDirection = AppLanguage.Direction;
        Title = Texts.Get("app.visit.title");
        _note.Placeholder = Texts.Get("app.visit.notePlaceholder");
        _reportSaved.Text = Texts.Get("app.visit.reportSaved");
        _submit.Text = Texts.Get("app.visit.submit");
        _retry.Text = Texts.Get("app.visit.retryCheckOut");
        _step.Clicked += async (_, _) => await RunAsync(ct => _lifecycle.RunNextStepAsync(ct));
        _submit.Clicked += async (_, _) => await SubmitAsync();
        _retry.Clicked += async (_, _) => await RunAsync(ct => _lifecycle.RetryCheckOutAsync(ct));

        var top = new Grid { ColumnDefinitions = { new ColumnDefinition(GridLength.Star), new ColumnDefinition(GridLength.Auto) }, ColumnSpacing = 12 };
        top.Add(_customerLabel);
        top.Add(_codeHolder, 1);
        var header = Ui.Card(new VerticalStackLayout { Spacing = 6, Children = { top, _detailsLabel.Tint("Muted"), _timeLabel.Tint("Muted"), _statusHolder, _reasonLabel.Tint("ErrorText") } }, Ui.Large);

        var tiles = new Grid();
        Ui.FillTiles(tiles,
        [
            // Phone, address and where the customer is (plan step 1.23-b).
            Ui.ActionTile(Icons.Storefront, Texts.Get("app.customer.details"), () => Navigation.PushAsync(new CustomerPage(_lifecycle.Visit.CustomerId, _lifecycle.Visit.CustomerName))),
            // An order for this customer, linked to this visit (plan step 2.2).
            Ui.ActionTile(Icons.AddShoppingCart, Texts.Get("app.order.button"), () => Navigation.PushAsync(new OrderPage(_lifecycle.Visit.CustomerId, _lifecycle.Visit.CustomerName, _lifecycle.Visit.Id))),
            // The specialised visit form (plan step 2.7).
            Ui.ActionTile(Icons.Description, Texts.Get("app.form.button"), () => Navigation.PushAsync(new VisitFormPage(_lifecycle.Visit.Id, _lifecycle.Visit.CustomerName, _lifecycle.Visit.VisitType))),
            // The extra fields the company added to the report (plan step 3.2).
            Ui.ActionTile(Icons.FormatListBulleted, Texts.Get("app.custom.button"), () => Navigation.PushAsync(new CustomFieldsPage(_lifecycle.Visit.Id, _lifecycle.Visit.CustomerName, _lifecycle.Visit.VisitType))),
        ]);

        // Report and check-out (InVisit).
        _reportForm = Ui.Group(Texts.Get("app.visit.report"), new Label { Text = Texts.Get("app.visit.result"), FontSize = 13 }.Tint("Muted"), _outcomes, new FieldFrame(_note), _reportSaved);
        // Steps saved on the phone and their state (plan step 1.14).
        _pendingCard = Ui.Card(_pending, Ui.Large);

        var body = new VerticalStackLayout { Padding = 16, Spacing = 12, Children = { header, _stepsBar, tiles, _reportForm, _pendingCard } };
        Content = Ui.WithBottomBar(new ScrollView { Content = body }, _spinner, _message, _step, _submit, _retry);
        Render();
    }

    protected override async void OnAppearing()
    {
        base.OnAppearing();
        // Send steps saved without internet, then show their new state.
        if (_lifecycle.WaitingToSend)
        {
            await TrackingHost.SyncQuietlyAsync();
            Render();
        }
        if (_reportLoaded || _lifecycle.NextStep != VisitStep.ReportAndCheckOut) return;
        _reportLoaded = true;
        try
        {
            using var cts = new CancellationTokenSource(TimeSpan.FromSeconds(15));
            await _lifecycle.LoadReportAsync(cts.Token);
        }
        catch (OperationCanceledException)
        {
            // Without the saved report the user simply saves it again.
        }
        if (_lifecycle.SavedReport is { } saved)
        {
            _outcomes.SelectedIndex = Array.IndexOf(OutcomeChoices, saved.Outcome);
            _note.Text = saved.Note;
        }
        Render();
        LeaveIfSessionEnded();
    }

    private async Task SubmitAsync()
    {
        var outcome = _outcomes.SelectedIndex >= 0 ? OutcomeChoices[_outcomes.SelectedIndex] : null;
        await RunAsync(ct => _lifecycle.SubmitReportAndCheckOutAsync(outcome, _note.Text, ct));
    }

    // GPS (up to 15 s) plus the request; the screen stays usable after a timeout.
    private async Task RunAsync(Func<CancellationToken, Task<bool>> action)
    {
        using var cts = new CancellationTokenSource(TimeSpan.FromSeconds(40));
        var run = action(cts.Token);
        Render(); // shows the busy state at once
        var timedOut = false;
        try
        {
            await run;
        }
        catch (OperationCanceledException)
        {
            timedOut = true;
        }
        Render();
        if (timedOut)
        {
            _message.Text = Texts.Get("app.timeout");
            _message.IsVisible = true;
        }
        LeaveIfSessionEnded();
    }

    private void LeaveIfSessionEnded()
    {
        if (_lifecycle.SessionExpired)
            AppLanguage.ShowRoot(new MainPage());
    }

    // "Check-in: saved on the phone", "Report: accepted", ... for steps made without internet.
    private static string DescribeStep(LifeDrop.Mobile.Offline.OutboxItem step)
    {
        var name = Texts.Get(step.Kind switch
        {
            LifeDrop.Mobile.Offline.OutboxKind.EnRoute => "app.step.EnRoute",
            LifeDrop.Mobile.Offline.OutboxKind.Arrive => "app.step.Arrive",
            LifeDrop.Mobile.Offline.OutboxKind.CheckIn => "app.step.CheckIn",
            LifeDrop.Mobile.Offline.OutboxKind.Report => "app.step.Report",
            _ => "app.step.CheckOut"
        });
        var state = step.State switch
        {
            LifeDrop.Mobile.Offline.SyncState.Local => Texts.Get("app.stepState.local"),
            LifeDrop.Mobile.Offline.SyncState.Sent => Texts.Get("app.stepState.sent"),
            LifeDrop.Mobile.Offline.SyncState.Accepted => Texts.Get(step.ReviewRequired ? "app.stepState.acceptedReview" : "app.stepState.accepted"),
            _ => Texts.Get("app.stepState.rejected", ("reason", VisitLifecycle.Describe(step.Answer ?? VisitActionResult.ServerError)))
        };
        return $"{name}: {state}";
    }

    private void Render()
    {
        var visit = _lifecycle.Visit;
        _customerLabel.Text = string.IsNullOrWhiteSpace(visit.CustomerName) ? Texts.Get("app.customer") : visit.CustomerName!;
        _codeHolder.Content = string.IsNullOrWhiteSpace(visit.CustomerCode) ? null : Ui.CodeChip(visit.CustomerCode);
        _detailsLabel.Text = DailyPlan.TypeLabel(visit.VisitType) + (visit.Priority == "high" ? " · " + Texts.Get("app.plan.highPriority") : "")
            + (visit.IsUnplanned ? " · " + Texts.Get("app.plan.unplanned") : "");
        _timeLabel.Text = visit.PlannedTime is { } time ? Texts.Get("app.visit.plannedFor", ("time", time.ToString("HH:mm"))) : Texts.Get("app.visit.anyTimeToday");
        _statusHolder.Content = Ui.Chip(DailyPlan.StatusLabel(visit.Status), StatusTones.ForVisit(visit.Status));
        _reasonLabel.Text = visit.ExceptionReason is null ? null : Texts.Get("app.visit.reason", ("reason", visit.ExceptionReason));
        _reasonLabel.IsVisible = visit.ExceptionReason is not null;

        var done = VisitLifecycle.StepsDone(visit.Status);
        _stepsBar.IsVisible = done is not null;
        _stepsBar.Content = done is { } count
            ? Ui.Card(Ui.Steps(new[] { "app.step.EnRoute", "app.step.Arrive", "app.step.CheckIn", "app.step.Report" }.Select(k => Texts.Get(k)).ToList(), count))
            : null;

        var singleStep = _lifecycle.NextStep is VisitStep.StartTrip or VisitStep.MarkArrived or VisitStep.CheckIn;
        _step.Text = _lifecycle.NextStepLabel ?? "";
        _step.IsVisible = singleStep;
        _step.IsEnabled = _lifecycle.CanRunNextStep;

        var inVisit = _lifecycle.NextStep == VisitStep.ReportAndCheckOut;
        _reportForm.IsVisible = _submit.IsVisible = inVisit;
        _outcomes.IsEnabled = _note.IsEnabled = !_lifecycle.IsBusy;
        _submit.IsEnabled = _lifecycle.CanSubmitReport;
        _reportSaved.IsVisible = _lifecycle.ReportSaved;
        _retry.IsVisible = inVisit && _lifecycle.ReportSaved;
        _retry.IsEnabled = _lifecycle.CanRetryCheckOut;

        var steps = _lifecycle.PendingSteps;
        _pending.Text = string.Join("\n", steps.Select(DescribeStep));
        _pendingCard.IsVisible = steps.Count > 0;

        _spinner.IsVisible = _spinner.IsRunning = _lifecycle.IsBusy;
        _message.Text = _lifecycle.Message;
        _message.IsVisible = _lifecycle.Message is not null;
    }
}
