using Microsoft.Maui.Controls.Shapes;

namespace LifeDrop.Mobile;

// The frame around a text, date or choice field: a visible border, 48 high, thicker in the theme colour while the user writes, red with the reason under it after a mistake.
public sealed class FieldFrame : VerticalStackLayout
{
    private readonly Border _frame;
    private readonly Label _error;
    private bool _focused;

    public FieldFrame(View field)
    {
        Spacing = 4;
        _frame = new Border { Content = field, Padding = new Thickness(12, 0), StrokeShape = new RoundRectangle { CornerRadius = 8 } };
        _error = new Label { FontSize = 12, IsVisible = false }.Tint("ErrorText");
        Children.Add(_frame);
        Children.Add(_error);
        field.Focused += (_, _) => { _focused = true; Paint(); };
        field.Unfocused += (_, _) => { _focused = false; Paint(); };
        field.HandlerChanged += (_, _) => RemoveNativeLine(field);
        RemoveNativeLine(field);
        Paint();
    }

    public static bool Fits(View field) => field is Entry or Editor or Picker or DatePicker or TimePicker;

    // Puts a frame and a caption around a field that already stands in a page written in XAML; the field itself stays the same object. The caption also stays when the field is filled.
    public static void Wrap(View field, string caption)
    {
        if (field.Parent is not Layout parent) return;
        var (at, column, shown) = (parent.IndexOf(field), Grid.GetColumn(field), field.IsVisible);
        parent.RemoveAt(at);
        var frame = new FieldFrame(field) { IsVisible = shown };
        frame.Insert(0, new Label { Text = caption, FontSize = 13, FontFamily = "VazirmatnSemibold" });
        field.Named(caption);
        Grid.SetColumn(frame, column);
        parent.Insert(at, frame);
    }

    // null takes the mark away.
    public void SetError(string? text)
    {
        _error.Text = text;
        _error.IsVisible = !string.IsNullOrEmpty(text);
        Paint();
    }

    private void Paint()
    {
        _frame.Tint(Border.StrokeProperty, _error.IsVisible ? "ErrorTextBrush" : _focused ? "PrimaryBrush" : "FieldOutlineBrush");
        _frame.StrokeThickness = _focused || _error.IsVisible ? 2 : 1;
    }

    // The system draws its own line or box; the frame replaces it.
    internal static void RemoveNativeLine(View field)
    {
#if ANDROID
        if (field.Handler?.PlatformView is Android.Views.View view) view.Background = null;
#elif IOS
        if (field.Handler?.PlatformView is UIKit.UITextField text) text.BorderStyle = UIKit.UITextBorderStyle.None;
#endif
    }
}
