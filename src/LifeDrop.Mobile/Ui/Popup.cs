using LifeDrop.Mobile.Localization;
using Microsoft.Maui.Controls.Shapes;
using Microsoft.Maui.Platform;

namespace LifeDrop.Mobile;

public enum PopupPlace { Center, Top, Bottom }

// A window of ours over the page, in the look of the app (plan step 5.144). It is a window of the phone and not a modal page, so the page below gets no OnDisappearing / OnAppearing and does not load again:
// for the page it is the same as the phone's own question. A tap outside or the back button closes it without an answer.
public static class Popup
{
    private static bool _open;

    // "build" makes the content and gets the way to answer. Top = under the header at the side of its buttons.
    public static async Task<T?> ShowAsync<T>(Page from, PopupPlace place, Func<Action<T?>, View> build)
    {
        if (_open || from.Handler?.MauiContext is not { } context) return default;   // a double tap opens one window
        _open = true;
        var answer = new TaskCompletionSource<T?>(TaskCreationOptions.RunContinuationsAsynchronously);
        try
        {
            var card = new Border { Padding = 0, StrokeThickness = 0, Content = build(value => answer.TrySetResult(value)) };
            var outside = new BoxView { Color = Themes.Clear, BackgroundColor = Themes.Clear, HeightRequest = -1, VerticalOptions = LayoutOptions.Fill };
            outside.Named(Texts.Get("app.cancel")).OnTap(() => { answer.TrySetResult(default); return Task.CompletedTask; });
            switch (place)
            {
                case PopupPlace.Bottom:
                    card.StrokeShape = new RoundRectangle { CornerRadius = new CornerRadius(24, 24, 0, 0) };
                    card.VerticalOptions = LayoutOptions.End;
                    break;
                case PopupPlace.Top:
                    card.StrokeShape = new RoundRectangle { CornerRadius = 16 };
                    card.VerticalOptions = LayoutOptions.Start;
                    card.HorizontalOptions = LayoutOptions.End;
                    card.WidthRequest = 240;
                    card.Margin = new Thickness(12, 64, 12, 12);
                    break;
                default:
                    card.StrokeShape = new RoundRectangle { CornerRadius = 24 };
                    card.VerticalOptions = LayoutOptions.Center;
                    card.Margin = 24;
                    card.MaximumWidthRequest = 420;
                    break;
            }
            var window = new ContentPage { ControlTemplate = null, Padding = 0, FlowDirection = AppLanguage.Direction, Content = new Grid { Children = { outside, card } } };   // no strip and no bar of the tabs
            window.Tint(VisualElement.BackgroundColorProperty, "SheetShade");
            return await PresentAsync(from, window, card, place, context, answer);
        }
        finally
        {
            _open = false;
        }
    }

#if ANDROID
    private static async Task<T?> PresentAsync<T>(Page from, ContentPage window, Border card, PopupPlace place, IMauiContext context, TaskCompletionSource<T?> answer)
    {
        if (Platform.CurrentActivity is not { IsFinishing: false } activity) return default;
        var view = window.ToPlatform(context);
        using var dialog = new Android.App.Dialog(activity, Android.Resource.Style.ThemeTranslucentNoTitleBar);
        dialog.SetContentView(view, new Android.Views.ViewGroup.LayoutParams(Android.Views.ViewGroup.LayoutParams.MatchParent, Android.Views.ViewGroup.LayoutParams.MatchParent));
        dialog.Window?.SetSoftInputMode(Android.Views.SoftInput.AdjustResize);
        dialog.DismissEvent += (_, _) => answer.TrySetResult(default);   // the back button
        dialog.Show();
        if (place == PopupPlace.Top && from.Handler?.PlatformView is Android.Views.View page)
            view.Post(() =>
            {
                // The page begins where the header ends; the window may begin under the status bar.
                int[] below = new int[2], own = new int[2];
                page.GetLocationOnScreen(below);
                view.GetLocationOnScreen(own);
                card.Margin = new Thickness(12, Math.Max(0, (below[1] - own[1]) / (activity.Resources?.DisplayMetrics?.Density ?? 1f)) + 4, 12, 12);
            });
        try { return await answer.Task; }
        finally
        {
            if (dialog.IsShowing && !activity.IsDestroyed) dialog.Dismiss();
            window.DisconnectHandlers();
        }
    }
#elif IOS
    private static async Task<T?> PresentAsync<T>(Page from, ContentPage window, Border card, PopupPlace place, IMauiContext context, TaskCompletionSource<T?> answer)
    {
        if (Platform.GetCurrentUIViewController() is not { } below) return default;
        var insets = below.View?.Window?.SafeAreaInsets ?? UIKit.UIEdgeInsets.Zero;
        if (place == PopupPlace.Top)
        {
            var top = from.Handler?.PlatformView is UIKit.UIView page ? page.ConvertPointToView(CoreGraphics.CGPoint.Empty, null).Y : 0;
            card.Margin = new Thickness(12, Math.Max((double)top, (double)insets.Top + 44) + 4, 12, 12);
        }
        else if (place == PopupPlace.Bottom) card.Padding = new Thickness(0, 0, 0, (double)insets.Bottom);
        var controller = window.ToUIViewController(context);
        controller.ModalPresentationStyle = UIKit.UIModalPresentationStyle.OverFullScreen;
        controller.ModalTransitionStyle = UIKit.UIModalTransitionStyle.CrossDissolve;
        await below.PresentViewControllerAsync(controller, true);
        try { return await answer.Task; }
        finally
        {
            await controller.DismissViewControllerAsync(true);
            window.DisconnectHandlers();
        }
    }
#else
    private static Task<T?> PresentAsync<T>(Page from, ContentPage window, Border card, PopupPlace place, IMauiContext context, TaskCompletionSource<T?> answer) => Task.FromResult<T?>(default);
#endif
}
