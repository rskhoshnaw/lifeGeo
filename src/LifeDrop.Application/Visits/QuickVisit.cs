using LifeDrop.Domain.Common;
using LifeDrop.Domain.Visits;

namespace LifeDrop.Application.Visits;

// Plan step 5.117 (owner request 2026-12-22): one button, "visited". The position rules are those of a check-in; the note is optional.
public sealed record QuickVisitRequest(double Latitude, double Longitude, double AccuracyMeters, DateTimeOffset CapturedAt, bool IsMocked = false,
    bool IsOffline = false, long? ElapsedSinceCaptureMs = null, string? Note = null, string? Outcome = null);

public sealed record QuickVisitResponse(Guid VisitId, bool ReviewRequired);

public enum QuickVisitResult { Recorded, Forbidden, DeviceRequired, InvalidData, CustomerNotFound, CustomerNotApproved, CustomerLocationMissing, Rejected, VisitInProgress }

public sealed class RecordQuickVisit(IVisitStore store, LifeDrop.Application.Customers.ICustomerStore customers,
    LifeDrop.Application.Roles.IPermissionStore permissions, TimeProvider clock)
{
    // Pressing the button again within this time, with nothing new to say, is the same visit.
    public static readonly TimeSpan RepeatWindow = TimeSpan.FromMinutes(10);
    // unplanned_reason is required for a visit that was not planned; a mark reads the same in every language.
    public const string Reason = "✓";

    public async Task<(QuickVisitResult Result, LocationRejection? Rejection, QuickVisitResponse? Response)> ExecuteAsync(TenantId tenantId, UserId actorId,
        Guid? deviceId, Guid customerId, QuickVisitRequest request, string? idempotencyKey, CancellationToken cancellationToken)
    {
        if (tenantId.IsEmpty || actorId.IsEmpty) return (QuickVisitResult.Forbidden, null, null);
        var scope = await permissions.GetAccessScopeAsync(tenantId, actorId, LifeDrop.Application.Roles.PermissionKeys.VisitsCreateUnplanned, cancellationToken);
        if (scope is null) return (QuickVisitResult.Forbidden, null, null);
        if (deviceId is null || deviceId == Guid.Empty) return (QuickVisitResult.DeviceRequired, null, null);
        if (customerId == Guid.Empty || idempotencyKey is { Length: 0 or > VisitCheckpoint.MaxIdempotencyKeyLength } || request.ElapsedSinceCaptureMs is < 0)
            return (QuickVisitResult.InvalidData, null, null);

        VisitReport? report = null;
        if ((!string.IsNullOrWhiteSpace(request.Note) || request.Outcome is not null) &&
            !VisitReport.TryCreate(request.Outcome ?? "other", request.Note, null, out report))
            return (QuickVisitResult.InvalidData, null, null);
        // "order placed" needs a real order linked to the visit (plan step 2.2), which this button cannot have.
        if (report?.Outcome == VisitOutcome.OrderPlaced) return (QuickVisitResult.InvalidData, null, null);

        var id = new CustomerId(customerId);
        var customer = await customers.GetByIdAsync(tenantId, id, scope, cancellationToken);
        if (customer is null) return (QuickVisitResult.CustomerNotFound, null, null);
        if (customer.ApprovalStatus != "approved") return (QuickVisitResult.CustomerNotApproved, null, null);

        // A retry of an accepted press answers the same, however old its position has become meanwhile.
        if (idempotencyKey is not null && await store.FindQuickVisitAsync(tenantId, actorId, id, idempotencyKey, cancellationToken) is { } replay)
            return (QuickVisitResult.Recorded, null, new QuickVisitResponse(replay, false));

        var fix = new GpsFix(request.Latitude, request.Longitude, request.AccuracyMeters, request.CapturedAt, request.IsMocked);
        if (!fix.IsWellFormed) return (QuickVisitResult.InvalidData, null, null);
        var measured = await store.MeasureFromCustomerAsync(tenantId, id, fix, cancellationToken);
        if (measured is null) return (QuickVisitResult.CustomerLocationMissing, null, null);

        var (distance, radius) = measured.Value;
        var now = clock.GetUtcNow();
        var rejection = request.IsOffline ? OfflineCheckPolicy.Evaluate(fix, now, distance, radius) : LocationCheckPolicy.Evaluate(fix, now, distance, radius);
        // Nothing was visited, so there is no visit to hang the attempt on: it is refused and not stored.
        if (rejection is not null) return (QuickVisitResult.Rejected, rejection, null);

        List<string>? reviewReasons = null;
        if (request.IsOffline)
        {
            reviewReasons = new List<string>();
            var elapsed = request.ElapsedSinceCaptureMs is { } ms ? TimeSpan.FromMilliseconds(ms) : (TimeSpan?)null;
            if (!OfflineCheckPolicy.ClockAgrees(fix.CapturedAt, now, elapsed))
                reviewReasons.Add(OfflineReviewReason.ClockMismatch.ToContract());
            if (!await store.HasTrackingPointNearCustomerAsync(tenantId, actorId, id,
                    fix.CapturedAt - OfflineCheckPolicy.TrackingWindow, fix.CapturedAt + OfflineCheckPolicy.TrackingWindow,
                    radius + fix.AccuracyMeters + OfflineCheckPolicy.TrackingMarginMeters, cancellationToken))
                reviewReasons.Add(OfflineReviewReason.NoTrackingNearby.ToContract());
        }

        VisitPlanningContract.TryParseType(customer.Type.ToLowerInvariant(), out var type);
        // The day of the visit is the day of the position in Iraq (UTC+3), which matters for a press sent later.
        var day = DateOnly.FromDateTime(fix.CapturedAt.ToOffset(TimeSpan.FromHours(3)).DateTime);
        var visit = Visit.CreateUnplanned(tenantId, actorId, id, day, type, Reason);
        var locationEvent = new LocationEvent(VisitCheckpoint.CheckInKind, fix, deviceId.Value, distance, radius, null, idempotencyKey,
            request.IsOffline, request.ElapsedSinceCaptureMs, reviewReasons);

        var visitId = await store.RecordQuickVisitAsync(tenantId, actorId, visit, locationEvent, report, RepeatWindow, cancellationToken);
        return visitId is null
            ? (QuickVisitResult.VisitInProgress, null, null)
            : (QuickVisitResult.Recorded, null, new QuickVisitResponse(visitId.Value, reviewReasons is { Count: > 0 }));
    }
}
