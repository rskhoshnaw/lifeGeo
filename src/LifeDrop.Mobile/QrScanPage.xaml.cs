using LifeDrop.Mobile.Auth;
using LifeDrop.Mobile.Appearance;
using LifeDrop.Mobile.Localization;
using ZXing.Net.Maui;
using ZXing.Net.Maui.Controls;

namespace LifeDrop.Mobile;

public partial class QrScanPage : ContentPage
{
    // Called back on the UI thread; the caller sets the code field and disposes the page.
    private readonly Action<string> _onCode;
    private bool _handled;

    public BarcodeReaderOptions ScanOptions { get; } = new()
    {
        Formats = BarcodeFormats.All,
        AutoRotate = true,
        Multiple = false,
    };

    // What is taken from the picture: the company code, or the barcode as it is. Null means "not that, keep looking".
    private readonly Func<string, string?> _read;

    public QrScanPage(Action<string> onCode) : this(onCode, CompanyJoinLink.TryGetCode, "app.login.scanHint") { }

    private QrScanPage(Action<string> onCode, Func<string, string?> read, string hint)
    {
        InitializeComponent();
        _onCode = onCode;
        _read = read;
        HintLabel.Text = Texts.Get(hint);
    }

    // The barcode of a product (plan step 5.144-12). Asks for the camera first; without it nothing opens and the user is told why.
    public static async Task ScanProductAsync(Page from, Action<string> onCode)
    {
        var status = await Permissions.CheckStatusAsync<Permissions.Camera>();
        if (status != PermissionStatus.Granted) status = await Permissions.RequestAsync<Permissions.Camera>();
        if (status != PermissionStatus.Granted)
        {
            await from.TellAsync(Texts.Get("app.scan.button"), Texts.Get("app.scan.noCamera"));
            return;
        }
        await from.Navigation.PushAsync(new QrScanPage(onCode, raw => raw.Trim(), "app.scan.hint"));
    }

    protected override void OnAppearing()
    {
        base.OnAppearing();
        BarcodeReader.IsDetecting = true;
    }

    protected override void OnDisappearing()
    {
        BarcodeReader.IsDetecting = false;
        base.OnDisappearing();
    }

    private void OnBarcodesDetected(object? sender, BarcodeDetectionEventArgs e)
    {
        if (_handled) return;
        var raw = e.Results.FirstOrDefault()?.Value;
        if (string.IsNullOrWhiteSpace(raw)) return;
        _handled = true;

        MainThread.BeginInvokeOnMainThread(async () =>
        {
            var code = _read(raw);
            if (code is null) { _handled = false; return; }
            await Navigation.PopAsync();
            _onCode(code);
        });
    }
}
