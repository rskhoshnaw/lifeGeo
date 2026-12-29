using System.Globalization;
using System.Text;
using System.Text.Json;

namespace LifeDrop.Mobile.Visits;

// The page of the customer map in the app (step 5.52): OpenStreetMap + Leaflet like the area drawing. A customer who cooperates is green and one who does not is red (plan step 5.96); the user's own
// customers are drawn larger than the other customers of the area;
// the phone's position is a blue dot. A tap on a marker goes to lifedrop://customer/<id>, which the page of the app catches to show its card of that customer; the legend and the buttons
// over the map are the app's own (plan step 5.144-2), which calls showAll() and showMe().
// The customers go into the page as JSON, never as raw text, so a name can hold any character.
public static class CustomerMapHtml
{
    public const string OpenScheme = "lifedrop://customer/";

    public static string Build(IReadOnlyList<MapCustomerItem> customers, double? latitude, double? longitude)
    {
        var data = JsonSerializer.Serialize(customers.Select(c => new { id = c.Id, code = c.Code, name = c.Name, type = c.Type, lat = c.Latitude, lon = c.Longitude, mine = c.Mine, coop = c.Cooperates }));
        var own = customers.Where(c => c.Mine).ToList();
        // Where to look first: the phone, else the middle of the user's own customers, else of all, else Erbil.
        var basis = latitude is not null && longitude is not null ? new[] { (latitude.Value, longitude.Value) }
            : (own.Count > 0 ? own : customers).Select(c => (c.Latitude, c.Longitude)).ToArray();
        var (lat, lon, zoom) = basis.Length == 0 ? (36.19, 44.01, 11) : (basis.Average(p => p.Item1), basis.Average(p => p.Item2), latitude is not null ? 14 : 12);
        return Page
            .Replace("__DATA__", data.Replace("</", "<\\/"))
            .Replace("__LAT__", lat.ToString("R", CultureInfo.InvariantCulture))
            .Replace("__LON__", lon.ToString("R", CultureInfo.InvariantCulture))
            .Replace("__ZOOM__", zoom.ToString(CultureInfo.InvariantCulture))
            .Replace("__ME__", latitude is not null && longitude is not null ? $"[{latitude.Value.ToString("R", CultureInfo.InvariantCulture)},{longitude.Value.ToString("R", CultureInfo.InvariantCulture)}]" : "null")
            .Replace("__SCHEME__", OpenScheme);
    }

    // The id of the customer a navigation address asks to open, or null for any other address.
    public static Guid? CustomerIdOf(string? url) =>
        url is not null && url.StartsWith(OpenScheme, StringComparison.OrdinalIgnoreCase) && Guid.TryParse(url[OpenScheme.Length..].Trim('/'), out var id) ? id : null;

    private const string Page = """
        <!doctype html>
        <html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
        <link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css">
        <script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script>
        <style>html,body,#map{height:100%;margin:0}</style></head>
        <body><div id="map"></div>
        <script>
        var customers = __DATA__;
        var map = L.map('map').setView([__LAT__, __LON__], __ZOOM__);
        L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {maxZoom: 19, attribution: '&copy; OpenStreetMap'}).addTo(map);
        var bounds = [];
        customers.forEach(function (c) {
          var color = c.coop ? '#16a34a' : '#dc2626';
          var m = L.circleMarker([c.lat, c.lon], {radius: c.mine ? 9 : 6, color: '#fff', weight: 2, fillColor: color, fillOpacity: c.mine ? 0.95 : 0.7}).addTo(map);
          m.on('click', function () { window.location.href = '__SCHEME__' + c.id; });
          if (c.mine) bounds.push([c.lat, c.lon]);
        });
        var me = __ME__;
        if (me) L.circleMarker(me, {radius: 8, color: '#fff', weight: 3, fillColor: '#2563eb', fillOpacity: 1}).addTo(map);
        if (!me && bounds.length > 1) map.fitBounds(bounds, {padding: [30, 30]});
        function showAll() { var all = customers.map(function (c) { return [c.lat, c.lon]; }); if (all.length) map.fitBounds(all, {padding: [30, 30], maxZoom: 16}); }
        function showMe() { if (me) map.setView(me, 16); }
        </script></body></html>
        """;
}
