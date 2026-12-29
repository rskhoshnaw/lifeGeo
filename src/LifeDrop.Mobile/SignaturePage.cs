using LifeDrop.Mobile.Appearance;
using LifeDrop.Mobile.Localization;
using LifeDrop.Mobile.Visits;

namespace LifeDrop.Mobile;

// Whoever takes the goods signs with a finger (plan step 5.144-10). A page of its own: nothing under the finger scrolls. The paper is white and the ink dark in every theme,
// as the picture is kept. The drawing and the picture are in SignatureInk (tested).
public sealed class SignaturePage : ContentPage
{
    private readonly SignatureInk _ink = new();

    public SignaturePage(Action<byte[]> done)
    {
        FlowDirection = AppLanguage.Direction;
        Title = Texts.Get("app.delivery.signature");
        // Left to right: a mirrored drawing area would mirror the signature.
        var pad = new GraphicsView { Drawable = new Paper(_ink), FlowDirection = FlowDirection.LeftToRight, HeightRequest = 220 }.Named(Texts.Get("app.delivery.signHint"));
        pad.SizeChanged += (_, _) =>
        {
            if (pad.Width > 0) pad.HeightRequest = pad.Width * SignatureInk.Height / SignatureInk.Width;
        };
        var use = new Button { Text = Texts.Get("app.ok"), IsEnabled = false };
        var clear = Ui.Secondary(Texts.Get("app.delivery.signClear"));
        void Draw(TouchEventArgs e, bool start)
        {
            if (e.Touches.Length == 0) return;
            var at = e.Touches[0];
            if (start) _ink.Start(at.X, at.Y);
            else _ink.Move(at.X, at.Y);
            use.IsEnabled = _ink.IsSigned;
            pad.Invalidate();
        }
        pad.StartInteraction += (_, e) => Draw(e, start: true);
        pad.DragInteraction += (_, e) => Draw(e, start: false);
        clear.Clicked += (_, _) =>
        {
            _ink.Clear();
            use.IsEnabled = false;
            pad.Invalidate();
        };
        use.Clicked += async (_, _) =>
        {
            if (_ink.Png((float)pad.Width, (float)pad.Height) is not { } png) return;
            use.IsEnabled = false;
            done(png);
            await Navigation.PopAsync();
        };
        var body = new VerticalStackLayout
        {
            Padding = 16,
            Spacing = 12,
            Children = { new Label { Text = Texts.Get("app.delivery.signHint"), FontSize = 13 }.Tint("Muted"), new Border { Padding = 0, Content = pad }.Tint(BackgroundColorProperty, "LogoBack") }
        };
        Content = Ui.WithBottomBar(body, use, clear);
    }

    private sealed class Paper(SignatureInk ink) : IDrawable
    {
        public void Draw(ICanvas canvas, RectF dirtyRect)
        {
            canvas.FillColor = (Color)Application.Current!.Resources["LogoBack"];
            canvas.FillRectangle(dirtyRect);
            canvas.StrokeColor = (Color)Application.Current.Resources["PaperInk"];
            canvas.StrokeSize = 3;
            canvas.StrokeLineCap = LineCap.Round;
            canvas.StrokeLineJoin = LineJoin.Round;
            foreach (var stroke in ink.Strokes)
                for (var i = 1; i < stroke.Count; i++)
                    canvas.DrawLine(stroke[i - 1].X, stroke[i - 1].Y, stroke[i].X, stroke[i].Y);
        }
    }
}
