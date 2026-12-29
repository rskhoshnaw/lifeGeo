using LifeDrop.Mobile.Localization;

namespace LifeDrop.Mobile;

// The yellow strip on top of every page while the phone has no internet (put there by the page style in Styles.xaml). It only informs; what may be done offline is decided by
// the pages and docs/OFFLINE.md as before.
public sealed class OfflineBar : ContentView
{
    private readonly Label _text;

    public OfflineBar()
    {
        IsVisible = false;
        _text = new Label { FontSize = 12, VerticalOptions = LayoutOptions.Center }.Tint("OnWarningContainer");
        Content = new HorizontalStackLayout { Spacing = 8, Padding = new Thickness(16, 6), Children = { Ui.Icon(Icons.CloudOff, 18, "OnWarningContainer"), _text } };
        this.Tint(BackgroundColorProperty, "WarningContainer");
        Loaded += (_, _) =>
        {
            Connectivity.ConnectivityChanged += OnChanged;
            Refresh();
        };
        Unloaded += (_, _) => Connectivity.ConnectivityChanged -= OnChanged;
    }

    private void OnChanged(object? sender, ConnectivityChangedEventArgs e) => MainThread.BeginInvokeOnMainThread(Refresh);

    private void Refresh()
    {
        try
        {
            _text.Text = Texts.Get("app.offlineBar");
            IsVisible = Connectivity.NetworkAccess is NetworkAccess.None or NetworkAccess.Local;
        }
        catch (Exception)
        {
            IsVisible = false;   // the strip is an extra; the page works without it
        }
    }
}
