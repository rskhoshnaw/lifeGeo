using Microsoft.Extensions.Logging;
using LifeDrop.Mobile.Auth;
using ZXing.Net.Maui.Controls;
#if ANDROID
using LifeDrop.Mobile.Auth.Android;
#endif

namespace LifeDrop.Mobile;

public static class MauiProgram
{
	public static MauiApp CreateMauiApp()
	{
		CrashGuard.Install();
		// Also the background service must know that the company is stopped, so the place is set before anything else starts (plan step 5.122).
		LifeDrop.Mobile.Auth.CompanyAccess.RememberIn(() => Preferences.Get("CompanySuspended", false), value => Preferences.Set("CompanySuspended", value));
		var builder = MauiApp.CreateBuilder();
		builder
			.UseMauiApp<App>()
			.UseBarcodeReader()
			.ConfigureFonts(fonts =>
			{
				fonts.AddFont("Vazirmatn-Regular.ttf", "VazirmatnRegular");
				fonts.AddFont("Vazirmatn-SemiBold.ttf", "VazirmatnSemibold");
				fonts.AddFont("MaterialSymbols-Subset.ttf", Icons.Font);
			});

		// Removed hardcoded API URL. The authentication screen will construct
		// the client dynamically to support development-only URLs.

#if ANDROID
		builder.Services.AddSingleton<ISecureCredentialStore>(sp => 
			new AndroidSecureCredentialStore(Android.App.Application.Context));
#elif IOS
		builder.Services.AddSingleton<ISecureCredentialStore>(sp => new IosSecureCredentialStore());
#endif

		builder.Services.AddTransient<DeviceRegistrationCoordinator>();
		builder.Services.AddTransient<LoginCoordinator>();
		builder.Services.AddTransient<LogoutCoordinator>();

#if DEBUG
		builder.Logging.AddDebug();
#endif

		return builder.Build();
	}
}
