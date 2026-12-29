using LifeDrop.Mobile.Localization;

namespace LifeDrop.Mobile;

// Language and reading direction of the app (plan step 1.21). The choice is kept on the phone; Sorani Kurdish is
// the default. Changing it rebuilds the current screen so every text and the direction follow at once.
public static class AppLanguage
{
    private const string PreferenceKey = "lang";

    public static void Load()
    {
        Texts.Language = Preferences.Get(PreferenceKey, Texts.DefaultLanguage);
        Texts.Profile = Preferences.Get("Industry", "") == "food" ? "food" : "";   // wording of the company (plan step 4.3)
        Texts.SetOverrides(Texts.ParseOverrides(Preferences.Get("TextOverrides", "")));   // the company's own wording (plan step 4.48)
    }

    public static FlowDirection Direction => Texts.IsRightToLeft ? FlowDirection.RightToLeft : FlowDirection.LeftToRight;

    public static string CurrentName => Texts.Languages.First(l => l.Code == Texts.Language).Name;

    public static NavigationPage Root(Page page) => new AppNavigation(page) { FlowDirection = Direction };

    public static void ShowRoot(Page page)
    {
        TurnHeader();
        Tabs.Start(page);
        Application.Current!.Windows[0].Page = Root(page);
    }

    // The page header (title, back arrow, buttons) is drawn by Android and follows its window, not the page: without this it stays left-to-right in Kurdish, Arabic and Persian.
    private static void TurnHeader()
    {
#if ANDROID
        if (Platform.CurrentActivity?.Window?.DecorView is { } window)
            window.LayoutDirection = Texts.IsRightToLeft ? Android.Views.LayoutDirection.Rtl : Android.Views.LayoutDirection.Ltr;
#endif
    }

    public static async Task ChooseAsync(Page from, Func<Page> rebuild, bool fromHeader = false)
    {
        var picked = await Dialogs.ChooseAsync(from, Texts.Get("app.language"), Texts.Languages.Select(l => l.Name).ToList(), Texts.Languages.ToList().FindIndex(l => l.Code == Texts.Language), fromHeader);
        if (picked is not { } index || Texts.Languages[index].Code is not { } code || code == Texts.Language) return;
        Texts.Language = code;
        Preferences.Set(PreferenceKey, code);
        ShowRoot(rebuild());
    }
}
