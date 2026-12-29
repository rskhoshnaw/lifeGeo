using LifeDrop.Mobile.Visits;

namespace LifeDrop.Mobile;

// Hands a number to the dialler and a place to the map of the phone. A phone without either does nothing.
public static class ContactUi
{
    public static Task CallAsync(string? phone) => OpenAsync(ContactLinks.Call(phone));

    public static Task DirectionsAsync(double latitude, double longitude) => OpenAsync(ContactLinks.Directions(latitude, longitude, DeviceInfo.Platform == DevicePlatform.iOS));

    private static async Task OpenAsync(string? address)
    {
        if (address is null) return;
        try { await Launcher.Default.OpenAsync(address); }
        catch (Exception) { }
    }
}
