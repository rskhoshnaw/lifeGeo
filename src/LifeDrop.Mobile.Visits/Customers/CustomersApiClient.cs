using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using LifeDrop.Mobile.Auth;
using LifeDrop.Mobile.Auth.Models;

namespace LifeDrop.Mobile.Visits;

// One place of the tree city -> neighbourhood -> street -> alley (plan step 1.23-b). Kind: city | neighbourhood | street | alley.
public sealed record PlaceItem(Guid Id, Guid? ParentId, string Kind, string Name, string? NameCkb, string? NameAr, string? NameEn, int ChildCount = 0)
{
    // The name in the app language when the place has one, otherwise the main name.
    public string DisplayName(string language)
    {
        var name = language switch { "ckb" => NameCkb, "ar" => NameAr, "en" => NameEn, _ => null };
        return string.IsNullOrWhiteSpace(name) ? Name : name;
    }
}

public sealed record PlacePathItem(Guid Id, string Kind, string Name);

// A customer as returned by GET /customers/{id}: contact details and the most precise place with the ones above it.
public sealed record CustomerProfile(Guid Id, string Code, string Name, string Type, string? Phone, string? Address, Guid? PlaceId,
    IReadOnlyList<PlacePathItem>? PlacePath, string? ContactName = null, string? Phone2 = null, string? Notes = null,
    // Doctor details (plan step 4.27-b); set for a customer of type Doctor.
    DoctorDetails? Doctor = null,
    // The saved position of the customer (plan step 5.178: "Directions").
    double? Latitude = null, double? Longitude = null);

// One row of the customer search (plan step 4.15).
// CreatedAt and HasLocation (plan step 5.28): when the customer was added (it is also the paging cursor) and whether it has a position.
public sealed record CustomerListItem(Guid Id, string Code, string Name, string Type, string? Phone, DateTimeOffset? CreatedAt = null, bool HasLocation = false, string? OwnerEmail = null);

// The filters of "my customers" (plan steps 5.2 and 5.28); empty or null = not filtered. AddedFrom is a day in Iraq time.
public sealed record CustomerListFilter(string? Search = null, string? Type = null, Guid? PlaceId = null, bool? Cooperates = null, bool? HasLocation = null, string? CustomerClass = null,
    DateOnly? AddedFrom = null, bool? Dealer = null, Guid? OwnerId = null)
{
    public bool IsEmpty => string.IsNullOrWhiteSpace(Search) && string.IsNullOrWhiteSpace(Type) && PlaceId is null && Cooperates is null && HasLocation is null
        && string.IsNullOrWhiteSpace(CustomerClass) && AddedFrom is null && Dealer is null && OwnerId is null;
}

// Customers and places for the field user (plan step 1.23-b): edit a customer's profile, register a new customer, pick or add
// a neighbourhood, street or alley. Answers use VisitActionResult: Conflict = the name or code already exists,
// InvalidData = refused data, Forbidden = no permission. Online only: nothing is queued.
// Doctor details of a customer (plan step 4.27-b): all optional. Specialty is one of DoctorOptions.Specialties, CustomerClass one of DoctorOptions.Classes.
public sealed record DoctorDetails(string? ClinicName, string? Specialty, bool? Cooperates, bool? Dealer, string? CustomerClass)
{
    public bool IsEmpty => string.IsNullOrWhiteSpace(ClinicName) && Specialty is null && Cooperates is null && Dealer is null && CustomerClass is null;
}

// The history of a customer (plan step 5.4): visits with their result, and the orders with their products (Orders is null when the user may not read orders).
public sealed record VisitHistoryItem(Guid Id, string Date, string Status, string? UserEmail, DateTimeOffset? CheckInAt, DateTimeOffset? CheckOutAt, string? Outcome, string? Note, string? Reason);
public sealed record OrderHistoryLine(string ProductName, decimal Quantity, decimal? DeliveredQuantity);
public sealed record OrderHistoryItem(string Number, DateTimeOffset CreatedAt, string Status, string Currency, decimal Total, bool PricesHidden, IReadOnlyList<OrderHistoryLine> Lines);
public sealed record CustomerHistoryData(IReadOnlyList<VisitHistoryItem> Visits, IReadOnlyList<OrderHistoryItem>? Orders);

// One product of the caller's month: the target (null when none was set) and what was delivered of the caller's orders (plan step 5.5).
// Feedback from the field (plan step 5.30): the user's own feedback with the managers' answers (oldest first) and how many photos it has.
public sealed record MyFeedbackReply(string? UserEmail, string Body, DateTimeOffset CreatedAt);

public sealed record MyFeedback(Guid Id, string Kind, string Body, string Status, DateTimeOffset CreatedAt, string? CustomerCode, string? CustomerName, List<Guid>? PhotoIds, List<MyFeedbackReply>? Replies);

// A customer who has not ordered for a while (plan step 5.88); DaysSince counts from the last order, or from the day he was added when he never ordered.
public sealed record LapsedCustomerItem(Guid Id, string Code, string Name, string? City, string? OwnerEmail, DateTimeOffset? LastOrderAt, int DaysSince);
public sealed record MyTargetRow(Guid ProductId, string ProductCode, string ProductName, string Unit, decimal? Target, decimal Actual);

// A day and the hours in which a customer accepts visits (plan step 5.3): Weekday 0 = Sunday .. 6 = Saturday, times as HH:mm:ss in Iraq time.
public sealed record VisitWindowItem(int Weekday, string OpensAt, string ClosesAt);

public static class DoctorOptions
{
    // The texts are specialty.<key> in i18n/strings.json; the same fixed list as the server.
    public static readonly IReadOnlyList<string> Specialties = ["orthopedics", "neuro_spine", "neurology", "psychiatry", "pediatrics", "women_obstetrics", "surgery", "kidney_urology", "ent", "other"];
    public static readonly IReadOnlyList<string> Classes = ["A+", "A", "B", "C"];
}

public sealed record PhoneOwner(Guid Id, string Code, string Name);
// Others: customers outside the user's area with that number; their names are not told.
public sealed record PhoneOwners(IReadOnlyList<PhoneOwner> Customers, int Others);

public interface ICustomersApiClient
{
    // Who has this phone number already (plan step 5.144-14, the server since 5.169): a warning while a customer is written. Null: not known.
    Task<PhoneOwners?> FindPhoneOwnersAsync(string phone, CancellationToken cancellationToken = default) => Task.FromResult<PhoneOwners?>(null);
    Task<(VisitActionResult Result, CustomerProfile? Customer)> GetCustomerAsync(Guid customerId, CancellationToken cancellationToken = default);
    // The people whose customers a manager may look at (those the user may track); empty for others. Used for the owner filter of the customer list.
    Task<IReadOnlyList<(Guid Id, string Name)>> GetOwnersAsync(CancellationToken cancellationToken = default) => Task.FromResult<IReadOnlyList<(Guid, string)>>(Array.Empty<(Guid, string)>());
    Task<VisitActionResult> SetProfileAsync(Guid customerId, string? phone, string? address, Guid? placeId, CancellationToken cancellationToken = default);
    // parentId null lists the cities. Active places only.
    Task<(VisitActionResult Result, IReadOnlyList<PlaceItem> Places)> GetPlacesAsync(Guid? parentId, CancellationToken cancellationToken = default);
    Task<(VisitActionResult Result, Guid? Id)> CreatePlaceAsync(Guid parentId, string kind, string name, CancellationToken cancellationToken = default);
    Task<(VisitActionResult Result, Guid? Id)> CreateCustomerAsync(string type, string code, string name, CancellationToken cancellationToken = default);
    // A position typed or pasted by the user (plan step 5.106; source "manual"): the server checks customers.location.write and the customer's area.
    Task<VisitActionResult> SetManualLocationAsync(Guid customerId, double latitude, double longitude, CancellationToken cancellationToken = default) => throw new NotSupportedException();
    Task<VisitActionResult> SetLocationAsync(Guid customerId, DeviceFix fix, CancellationToken cancellationToken = default);
    // Contact person, second phone and note (plan step 4.15); null or empty clears. Own route, so a client that does not send them never clears them.
    Task<VisitActionResult> SetContactAsync(Guid customerId, string? contactName, string? phone2, string? notes, CancellationToken cancellationToken = default) =>
        throw new NotSupportedException();
    Task<(VisitActionResult Result, CustomerHistoryData? History)> GetCustomerHistoryAsync(Guid customerId, CancellationToken cancellationToken = default) =>
        throw new NotSupportedException();
    // The customers the caller may see who have not ordered for `days` days (plan step 5.88), longest first.
    Task<(VisitActionResult Result, IReadOnlyList<LapsedCustomerItem> Items)> GetLapsedCustomersAsync(int days, CancellationToken cancellationToken = default) =>
        throw new NotSupportedException();
    // The caller's own targets and deliveries of a month, month = the first day of it, "2026-10-01" (plan step 5.5).
    Task<(VisitActionResult Result, IReadOnlyList<MyTargetRow> Rows)> GetMyTargetsAsync(string month, CancellationToken cancellationToken = default) =>
        throw new NotSupportedException();
    // The caller's own KPIs of a month with the month before, the same month last year and 12 months of trend (plan step 5.29); month is the first day, "2026-11-01".
    Task<(VisitActionResult Result, MyKpiData? Data)> GetMyKpisAsync(string month, CancellationToken cancellationToken = default) =>
        throw new NotSupportedException();

    // Feedback (plan step 5.30): send one (a kind from FeedbackRules.Kinds, the text, optionally about a customer), add its photos one by one, and read the user's own with the answers.
    Task<(VisitActionResult Result, Guid? Id)> CreateFeedbackAsync(string kind, string body, Guid? customerId, CancellationToken cancellationToken = default) =>
        throw new NotSupportedException();
    Task<VisitActionResult> AddFeedbackPhotoAsync(Guid feedbackId, byte[] data, string contentType, CancellationToken cancellationToken = default) =>
        throw new NotSupportedException();
    // 50 at a time, newest first; `before` = the CreatedAt of the last one of the page before.
    Task<(VisitActionResult Result, IReadOnlyList<MyFeedback> Items)> GetMyFeedbackAsync(DateTimeOffset? before, CancellationToken cancellationToken = default) =>
        throw new NotSupportedException();
    // The days and hours in which the customer accepts visits (plan step 5.3); an empty list means "always". Replaces the old list.
    Task<VisitActionResult> SetVisitWindowsAsync(Guid customerId, IReadOnlyList<VisitWindowItem> windows, CancellationToken cancellationToken = default) =>
        throw new NotSupportedException();
    // Doctor details (plan step 4.27-b); null clears a field. Own route, like the contact.
    Task<VisitActionResult> SetDoctorAsync(Guid customerId, DoctorDetails details, CancellationToken cancellationToken = default) =>
        throw new NotSupportedException();
    // Type, code and name of a customer (PUT /customers/{id}); the server refuses what the user may not change (a sales rep cannot make a doctor, a scientific rep only touches doctors).
    Task<VisitActionResult> EditCustomerAsync(Guid customerId, string type, string code, string name, CancellationToken cancellationToken = default) =>
        throw new NotSupportedException();
    // The permission keys of the signed-in user (GET /me): the form uses them to offer only the customer types the user may register.
    Task<(VisitActionResult Result, IReadOnlyList<string> Permissions)> GetMyPermissionsAsync(CancellationToken cancellationToken = default) =>
        throw new NotSupportedException();
    // Customers in the user's area whose name, code or phone matches the text (two characters or more), at most 50.
    Task<(VisitActionResult Result, IReadOnlyList<CustomerListItem> Items)> SearchCustomersAsync(string search, CancellationToken cancellationToken = default) =>
        throw new NotSupportedException();

    // The customer list narrowed by type, place (a city or neighbourhood, everything below it) and "cooperates" (plan step 5.2); the text is optional when a filter is set.
    Task<(VisitActionResult Result, IReadOnlyList<CustomerListItem> Items)> FilterCustomersAsync(string? search, string? type, Guid? placeId, bool? cooperates, CancellationToken cancellationToken = default) =>
        throw new NotSupportedException();

    // The located customers of the user's area for the map (GET /customers/map); Mine = the user owns the customer (step 5.52).
    Task<(VisitActionResult Result, IReadOnlyList<MapCustomerItem> Items)> GetMapCustomersAsync(CancellationToken cancellationToken = default) =>
        throw new NotSupportedException();

    // One page (50) of the user's customers, oldest first, with every filter; `after` is the last item of the page before (null = the first page). No filter and no text lists all of them.
    Task<(VisitActionResult Result, IReadOnlyList<CustomerListItem> Items)> ListCustomersAsync(CustomerListFilter filter, CustomerListItem? after, CancellationToken cancellationToken = default) =>
        throw new NotSupportedException();
}

// A customer with a position, for the map of the app.
public sealed record MapCustomerItem(Guid Id, string Code, string Name, string Type, double Latitude, double Longitude, bool Mine, bool Cooperates = false);

public sealed class CustomersApiClient : ICustomersApiClient
{
    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web);

    private readonly HttpClient _httpClient;
    private readonly IAuthSession _session;

    public CustomersApiClient(HttpClient httpClient, IAuthSession session)
    {
        _httpClient = httpClient ?? throw new ArgumentNullException(nameof(httpClient));
        _session = session ?? throw new ArgumentNullException(nameof(session));
    }

    public async Task<(VisitActionResult Result, CustomerProfile? Customer)> GetCustomerAsync(Guid customerId, CancellationToken cancellationToken = default)
    {
        var (result, dto) = await CallAsync<CustomerDto>(HttpMethod.Get, $"/customers/{customerId}", null, cancellationToken);
        if (result != VisitActionResult.Success) return (result, null);
        return dto is null || dto.Id == Guid.Empty || string.IsNullOrWhiteSpace(dto.Code)
            ? (VisitActionResult.ServerError, null)
            : (result, new CustomerProfile(dto.Id, dto.Code, dto.Name ?? "", dto.Type ?? "", dto.Phone, dto.Address, dto.PlaceId, dto.PlacePath, dto.ContactName, dto.Phone2, dto.Notes,
                new DoctorDetails(dto.ClinicName, dto.Specialty, dto.Cooperates, dto.Dealer, dto.CustomerClass), dto.Latitude, dto.Longitude));
    }

    public async Task<IReadOnlyList<(Guid Id, string Name)>> GetOwnersAsync(CancellationToken cancellationToken = default)
    {
        var (result, users) = await CallAsync<List<OwnerDto>>(HttpMethod.Get, "/tracking/users", null, cancellationToken);
        if (result != VisitActionResult.Success || users is null) return Array.Empty<(Guid, string)>();
        return users.Where(u => u is not null && u.Id != Guid.Empty && !string.IsNullOrWhiteSpace(u.Email)).Select(u => (u.Id, u.Email!)).OrderBy(u => u.Item2, StringComparer.OrdinalIgnoreCase).ToList();
    }

    public async Task<VisitActionResult> SetProfileAsync(Guid customerId, string? phone, string? address, Guid? placeId, CancellationToken cancellationToken = default) =>
        (await CallAsync<object>(HttpMethod.Put, $"/customers/{customerId}/profile", new { phone, address, placeId }, cancellationToken)).Result;

    public async Task<(VisitActionResult Result, IReadOnlyList<MapCustomerItem> Items)> GetMapCustomersAsync(CancellationToken cancellationToken = default)
    {
        var (result, items) = await CallAsync<List<MapDto>>(HttpMethod.Get, "/customers/map", null, cancellationToken);
        if (result != VisitActionResult.Success) return (result, Array.Empty<MapCustomerItem>());
        if (items is null || items.Any(c => c is null || c.Id == Guid.Empty)) return (VisitActionResult.ServerError, Array.Empty<MapCustomerItem>());
        return (result, items.Select(c => new MapCustomerItem(c.Id, c.Code ?? "", c.Name ?? "", c.Type ?? "", c.Latitude, c.Longitude, c.Mine, c.Cooperates)).ToList());
    }

    private sealed record MapDto(Guid Id, string? Code, string? Name, string? Type, double Latitude, double Longitude, bool Mine, bool Cooperates = false);

    public async Task<(VisitActionResult Result, IReadOnlyList<PlaceItem> Places)> GetPlacesAsync(Guid? parentId, CancellationToken cancellationToken = default)
    {
        var path = parentId is { } parent ? $"/places?parentId={parent}&limit=2000" : "/places?kind=city&limit=2000";
        var (result, items) = await CallAsync<List<PlaceDto>>(HttpMethod.Get, path, null, cancellationToken);
        if (result != VisitActionResult.Success) return (result, Array.Empty<PlaceItem>());
        if (items is null || items.Any(p => p is null || p.Id == Guid.Empty || string.IsNullOrWhiteSpace(p.Name) || string.IsNullOrWhiteSpace(p.Kind)))
            return (VisitActionResult.ServerError, Array.Empty<PlaceItem>());
        return (result, items.Select(p => new PlaceItem(p.Id, p.ParentId, p.Kind!, p.Name!, p.NameCkb, p.NameAr, p.NameEn, p.ChildCount)).ToList());
    }

    public async Task<(VisitActionResult Result, Guid? Id)> CreatePlaceAsync(Guid parentId, string kind, string name, CancellationToken cancellationToken = default)
    {
        var (result, created) = await CallAsync<CreatedDto>(HttpMethod.Post, "/places", new { parentId, kind, name }, cancellationToken);
        return result == VisitActionResult.Success && created?.Id is { } id && id != Guid.Empty ? (result, id) : (result == VisitActionResult.Success ? VisitActionResult.ServerError : result, null);
    }

    public async Task<(VisitActionResult Result, Guid? Id)> CreateCustomerAsync(string type, string code, string name, CancellationToken cancellationToken = default)
    {
        // The server answers 201 with the new id as a bare JSON string.
        var (result, id) = await CallAsync<Guid>(HttpMethod.Post, "/customers", new { type, code, name }, cancellationToken);
        return result == VisitActionResult.Success && id != Guid.Empty ? (result, id) : (result == VisitActionResult.Success ? VisitActionResult.ServerError : result, null);
    }

    public async Task<VisitActionResult> SetContactAsync(Guid customerId, string? contactName, string? phone2, string? notes, CancellationToken cancellationToken = default) =>
        (await CallAsync<object>(HttpMethod.Put, $"/customers/{customerId}/contact", new { contactName, phone2, notes }, cancellationToken)).Result;

    public async Task<(VisitActionResult Result, CustomerHistoryData? History)> GetCustomerHistoryAsync(Guid customerId, CancellationToken cancellationToken = default)
    {
        var (result, history) = await CallAsync<CustomerHistoryData>(HttpMethod.Get, $"/customers/{customerId}/history?limit=50", null, cancellationToken);
        if (result != VisitActionResult.Success) return (result, null);
        return history?.Visits is null ? (VisitActionResult.ServerError, null) : (result, history);
    }

    public async Task<(VisitActionResult Result, IReadOnlyList<LapsedCustomerItem> Items)> GetLapsedCustomersAsync(int days, CancellationToken cancellationToken = default)
    {
        var (result, items) = await CallAsync<List<LapsedCustomerItem>>(HttpMethod.Get, $"/customers/lapsed?days={days}", null, cancellationToken);
        if (result != VisitActionResult.Success) return (result, Array.Empty<LapsedCustomerItem>());
        return items is null || items.Any(i => i is null || i.Id == Guid.Empty || string.IsNullOrWhiteSpace(i.Code)) ? (VisitActionResult.ServerError, Array.Empty<LapsedCustomerItem>()) : (result, items);
    }

    public async Task<PhoneOwners?> FindPhoneOwnersAsync(string phone, CancellationToken cancellationToken = default)
    {
        var (result, owners) = await CallAsync<PhoneOwners>(HttpMethod.Get, $"/customers/phone-owners?phone={Uri.EscapeDataString(phone)}", null, cancellationToken);
        return result == VisitActionResult.Success && owners?.Customers is not null ? owners : null;
    }

    public async Task<(VisitActionResult Result, IReadOnlyList<MyTargetRow> Rows)> GetMyTargetsAsync(string month, CancellationToken cancellationToken = default)
    {
        var (result, rows) = await CallAsync<List<MyTargetRow>>(HttpMethod.Get, $"/targets/mine?month={Uri.EscapeDataString(month)}", null, cancellationToken);
        if (result != VisitActionResult.Success) return (result, Array.Empty<MyTargetRow>());
        return rows is null || rows.Any(r => r is null) ? (VisitActionResult.ServerError, Array.Empty<MyTargetRow>()) : (result, rows);
    }

    public async Task<(VisitActionResult Result, MyKpiData? Data)> GetMyKpisAsync(string month, CancellationToken cancellationToken = default)
    {
        var (result, data) = await CallAsync<MyKpiData>(HttpMethod.Get, $"/reports/kpi-compare?month={Uri.EscapeDataString(month)}", null, cancellationToken);
        if (result != VisitActionResult.Success) return (result, null);
        return data?.Current is null || data.Previous is null || data.LastYear is null || data.Trend is null ? (VisitActionResult.ServerError, null) : (result, data);
    }

    public async Task<(VisitActionResult Result, Guid? Id)> CreateFeedbackAsync(string kind, string body, Guid? customerId, CancellationToken cancellationToken = default)
    {
        var (result, created) = await CallAsync<CreatedDto>(HttpMethod.Post, "/feedback", new { kind, body, customerId }, cancellationToken);
        if (result != VisitActionResult.Success) return (result, null);
        return created is null || created.Id == Guid.Empty ? (VisitActionResult.ServerError, null) : (result, created.Id);
    }

    public async Task<VisitActionResult> AddFeedbackPhotoAsync(Guid feedbackId, byte[] data, string contentType, CancellationToken cancellationToken = default)
    {
        var content = new ByteArrayContent(data);
        content.Headers.ContentType = new MediaTypeHeaderValue(contentType);
        return (await CallAsync<object>(HttpMethod.Post, $"/feedback/{feedbackId}/photos", content, cancellationToken)).Result;
    }

    public async Task<(VisitActionResult Result, IReadOnlyList<MyFeedback> Items)> GetMyFeedbackAsync(DateTimeOffset? before, CancellationToken cancellationToken = default)
    {
        var path = "/feedback?mine=true&limit=50" + (before is { } at ? "&before=" + Uri.EscapeDataString(at.ToString("O", System.Globalization.CultureInfo.InvariantCulture)) : "");
        var (result, items) = await CallAsync<List<MyFeedback>>(HttpMethod.Get, path, null, cancellationToken);
        if (result != VisitActionResult.Success) return (result, Array.Empty<MyFeedback>());
        return items is null || items.Any(i => i is null || i.Id == Guid.Empty) ? (VisitActionResult.ServerError, Array.Empty<MyFeedback>()) : (result, items);
    }

    public async Task<VisitActionResult> SetVisitWindowsAsync(Guid customerId, IReadOnlyList<VisitWindowItem> windows, CancellationToken cancellationToken = default) =>
        (await CallAsync<object>(HttpMethod.Put, $"/customers/{customerId}/visit-windows", new { windows = windows.Select(w => new { weekday = w.Weekday, opensAt = w.OpensAt, closesAt = w.ClosesAt }).ToList() }, cancellationToken)).Result;

    public async Task<VisitActionResult> EditCustomerAsync(Guid customerId, string type, string code, string name, CancellationToken cancellationToken = default) =>
        (await CallAsync<object>(HttpMethod.Put, $"/customers/{customerId}", new { type, code, name }, cancellationToken)).Result;

    public async Task<VisitActionResult> SetDoctorAsync(Guid customerId, DoctorDetails details, CancellationToken cancellationToken = default) =>
        (await CallAsync<object>(HttpMethod.Put, $"/customers/{customerId}/doctor",
            new { clinicName = details.ClinicName, specialty = details.Specialty, cooperates = details.Cooperates, dealer = details.Dealer, customerClass = details.CustomerClass }, cancellationToken)).Result;

    public async Task<(VisitActionResult Result, IReadOnlyList<string> Permissions)> GetMyPermissionsAsync(CancellationToken cancellationToken = default)
    {
        var (result, me) = await CallAsync<MeDto>(HttpMethod.Get, "/me", null, cancellationToken);
        if (result != VisitActionResult.Success) return (result, Array.Empty<string>());
        return me?.Permissions is null ? (VisitActionResult.ServerError, Array.Empty<string>()) : (result, me.Permissions);
    }

    public async Task<(VisitActionResult Result, IReadOnlyList<CustomerListItem> Items)> SearchCustomersAsync(string search, CancellationToken cancellationToken = default)
    {
        var (result, items) = await CallAsync<List<CustomerDto>>(HttpMethod.Get, $"/customers?limit=50&q={Uri.EscapeDataString(search.Trim())}", null, cancellationToken);
        if (result != VisitActionResult.Success) return (result, Array.Empty<CustomerListItem>());
        if (items is null || items.Any(c => c is null || c.Id == Guid.Empty || string.IsNullOrWhiteSpace(c.Code))) return (VisitActionResult.ServerError, Array.Empty<CustomerListItem>());
        return (result, items.Select(c => new CustomerListItem(c.Id, c.Code!, c.Name ?? "", c.Type ?? "", c.Phone)).ToList());
    }

    public async Task<(VisitActionResult Result, IReadOnlyList<CustomerListItem> Items)> ListCustomersAsync(CustomerListFilter filter, CustomerListItem? after, CancellationToken cancellationToken = default)
    {
        var (result, items) = await CallAsync<List<CustomerDto>>(HttpMethod.Get, FilterPath(filter, after?.CreatedAt, after?.Id), null, cancellationToken);
        if (result != VisitActionResult.Success) return (result, Array.Empty<CustomerListItem>());
        if (items is null || items.Any(c => c is null || c.Id == Guid.Empty || string.IsNullOrWhiteSpace(c.Code))) return (VisitActionResult.ServerError, Array.Empty<CustomerListItem>());
        return (result, items.Select(c => new CustomerListItem(c.Id, c.Code!, c.Name ?? "", c.Type ?? "", c.Phone, c.CreatedAt, c.Latitude is not null, c.OwnerEmail)).ToList());
    }

    public async Task<(VisitActionResult Result, IReadOnlyList<CustomerListItem> Items)> FilterCustomersAsync(string? search, string? type, Guid? placeId, bool? cooperates, CancellationToken cancellationToken = default)
    {
        var (result, items) = await CallAsync<List<CustomerDto>>(HttpMethod.Get, FilterPath(search, type, placeId, cooperates), null, cancellationToken);
        if (result != VisitActionResult.Success) return (result, Array.Empty<CustomerListItem>());
        if (items is null || items.Any(c => c is null || c.Id == Guid.Empty || string.IsNullOrWhiteSpace(c.Code))) return (VisitActionResult.ServerError, Array.Empty<CustomerListItem>());
        return (result, items.Select(c => new CustomerListItem(c.Id, c.Code!, c.Name ?? "", c.Type ?? "", c.Phone)).ToList());
    }

    // The request path of a filtered list; only the filters that are set are sent.
    public static string FilterPath(string? search, string? type, Guid? placeId, bool? cooperates) =>
        FilterPath(new CustomerListFilter(search, type, placeId, cooperates), null, null);

    public static string FilterPath(CustomerListFilter filter, DateTimeOffset? cursorCreatedAt, Guid? cursorId)
    {
        var path = "/customers?limit=50";
        if (!string.IsNullOrWhiteSpace(filter.Search)) path += "&q=" + Uri.EscapeDataString(filter.Search.Trim());
        if (!string.IsNullOrWhiteSpace(filter.Type)) path += "&type=" + Uri.EscapeDataString(filter.Type.Trim());
        if (filter.PlaceId is { } place) path += "&placeId=" + place;
        if (filter.Cooperates is { } cooperatesFilter) path += "&cooperates=" + (cooperatesFilter ? "true" : "false");
        if (filter.HasLocation is { } located) path += "&hasLocation=" + (located ? "true" : "false");
        if (filter.Dealer is { } dealer) path += "&dealer=" + (dealer ? "true" : "false");
        if (!string.IsNullOrWhiteSpace(filter.CustomerClass)) path += "&customerClass=" + Uri.EscapeDataString(filter.CustomerClass.Trim());
        if (filter.OwnerId is { } owner) path += "&ownerId=" + owner;
        if (filter.AddedFrom is { } from) path += "&createdFrom=" + from.ToString("yyyy-MM-dd", System.Globalization.CultureInfo.InvariantCulture);
        if (cursorCreatedAt is { } cursorDate && cursorId is { } cursor)
            path += "&cursorCreatedAt=" + Uri.EscapeDataString(cursorDate.ToString("O", System.Globalization.CultureInfo.InvariantCulture)) + "&cursorId=" + cursor;
        return path;
    }

    public async Task<VisitActionResult> SetManualLocationAsync(Guid customerId, double latitude, double longitude, CancellationToken cancellationToken = default) =>
        (await CallAsync<object>(HttpMethod.Put, $"/customers/{customerId}/location", new { latitude, longitude, source = "manual" }, cancellationToken)).Result;

    public async Task<VisitActionResult> SetLocationAsync(Guid customerId, DeviceFix fix, CancellationToken cancellationToken = default) =>
        (await CallAsync<object>(HttpMethod.Put, $"/customers/{customerId}/location",
            new { latitude = fix.Latitude, longitude = fix.Longitude, source = "gps", accuracyMeters = fix.AccuracyMeters }, cancellationToken)).Result;

    // One authorised call. 2xx with a body is read as T (a body that does not fit is a server error).
    private async Task<(VisitActionResult Result, T? Data)> CallAsync<T>(HttpMethod method, string path, object? body, CancellationToken cancellationToken)
    {
        var token = await _session.GetAccessTokenAsync(cancellationToken);
        if (!token.IsSuccess || string.IsNullOrEmpty(token.Data))
            return (token.Status == AuthStatus.NetworkOrServerError ? VisitActionResult.NetworkError : VisitActionResult.SessionExpired, default);

        try
        {
            using var request = new HttpRequestMessage(method, path);
            request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token.Data);
            // A ready content (a photo) is sent as it is; any other body is sent as JSON.
            if (body is HttpContent raw) request.Content = raw;
            else if (body is not null) request.Content = JsonContent.Create(body);
            using var response = await _httpClient.SendAsync(request, cancellationToken);
            if (response.IsSuccessStatusCode)
            {
                if (typeof(T) == typeof(object) || response.StatusCode == HttpStatusCode.NoContent) return (VisitActionResult.Success, default);
                try
                {
                    return (VisitActionResult.Success, await response.Content.ReadFromJsonAsync<T>(JsonOptions, cancellationToken));
                }
                catch (Exception e) when (e is JsonException or NotSupportedException)
                {
                    return (VisitActionResult.ServerError, default);
                }
            }

            return (response.StatusCode switch
            {
                HttpStatusCode.Unauthorized => VisitActionResult.SessionExpired,
                HttpStatusCode.Forbidden => VisitActionResult.Forbidden,
                HttpStatusCode.NotFound => VisitActionResult.NotFound,
                HttpStatusCode.BadRequest => VisitActionResult.InvalidData,
                HttpStatusCode.Conflict => VisitActionResult.Conflict,
                _ => VisitActionResult.ServerError
            }, default);
        }
        catch (OperationCanceledException) when (cancellationToken.IsCancellationRequested)
        {
            throw;
        }
        catch (Exception e) when (e is OperationCanceledException or HttpRequestException)
        {
            return (VisitActionResult.NetworkError, default);
        }
    }

    private sealed record MeDto(string[]? Permissions);
    private sealed record CustomerDto(Guid Id, string? Type, string? Code, string? Name, string? Phone, string? Address, Guid? PlaceId, List<PlacePathItem>? PlacePath,
        string? ContactName = null, string? Phone2 = null, string? Notes = null,
        string? ClinicName = null, string? Specialty = null, bool? Cooperates = null, bool? Dealer = null, string? CustomerClass = null,
        DateTimeOffset? CreatedAt = null, double? Latitude = null, string? OwnerEmail = null, double? Longitude = null);
    private sealed record OwnerDto(Guid Id, string? Email);
    private sealed record PlaceDto(Guid Id, Guid? ParentId, string? Kind, string? Name, string? NameCkb, string? NameAr, string? NameEn, int ChildCount);
    private sealed record CreatedDto(Guid Id);
}
