using LifeDrop.Mobile.Appearance;
using System.Globalization;
using LifeDrop.Mobile.Localization;
using LifeDrop.Mobile.Visits;

namespace LifeDrop.Mobile;

// The product gallery (plan step 4.43, redone as cards 2026-11-23): two cards per row, photo on top, then name, scientific name, expiry day and price.
// A tap opens ProductDetailPage with everything entered for the product. Search and the three filters (specialty, stock, manufacturer) work on the
// phone. Taking orders is a separate page (OrderEntryPage): this page only shows products. Online only.
public sealed class ProductsPage : ContentPage
{
    private readonly SearchRow _search;
    private readonly ChoiceField _specialty = new(Texts.Get("app.products.specialty"));
    private readonly ChoiceChips _stock;
    private readonly ChoiceField _manufacturer = new(Texts.Get("app.products.manufacturer"));
    private readonly Grid _gallery = new() { ColumnDefinitions = { new ColumnDefinition(GridLength.Star), new ColumnDefinition(GridLength.Star) }, ColumnSpacing = 12, RowSpacing = 12 };
    private readonly ActivityIndicator _spinner = new() { IsVisible = false };
    private IReadOnlyList<ProductItem> _all = Array.Empty<ProductItem>();
    private IReadOnlyList<string> _specialtyKeys = Array.Empty<string>();
    private IReadOnlyList<string> _manufacturers = Array.Empty<string>();
    private bool _loaded;
    private bool _cards = true;   // cards in two columns (default) or one compact line per product
    private readonly Button _viewButton;

    public ProductsPage()
    {
        FlowDirection = AppLanguage.Direction;
        Title = Texts.Get("app.products.title");
        _stock = new ChoiceChips([Texts.Get("app.products.stockAll"), Texts.Get("app.products.inStock"), Texts.Get("app.products.outOfStock")], Render);
        _search = new SearchRow(Texts.Get("app.products.search"), new VerticalStackLayout { Spacing = 12, Children = { new CaptionedField("app.products.specialty", _specialty), new CaptionedField("app.products.manufacturer", _manufacturer) } },
            () => (_specialty.SelectedIndex > 0 ? 1 : 0) + (_manufacturer.SelectedIndex > 0 ? 1 : 0));
        _search.Field.TextChanged += (_, _) => Render();
        _viewButton = _search.AddButton(Icons.FormatListBulleted, Texts.Get("web.catalog.table"));
        _viewButton.Clicked += (_, _) =>
        {
            _cards = !_cards;
            Render();
        };
        _specialty.SelectedIndexChanged += (_, _) => Render();
        _manufacturer.SelectedIndexChanged += (_, _) => Render();
        Content = new ScrollView
        {
            Content = new VerticalStackLayout
            {
                Padding = 16,
                Spacing = 12,
                Children = { _search, _stock, _spinner, _gallery }
            }
        };
    }

    protected override async void OnAppearing()
    {
        base.OnAppearing();
        if (_loaded) return;
        await LoadAsync();
    }

    private async Task LoadAsync()
    {
        var api = TrackingHost.ProductsApi;
        if (api is null)
        {
            AppLanguage.ShowRoot(new MainPage());
            return;
        }
        _gallery.Children.Clear();
        _spinner.IsVisible = _spinner.IsRunning = true;
        try
        {
            using var cts = new CancellationTokenSource(TimeSpan.FromSeconds(30));
            var (result, items) = await api.GetProductsAsync(cts.Token);
            if (result == VisitActionResult.SessionExpired)
            {
                AppLanguage.ShowRoot(new MainPage());
                return;
            }
            if (result != VisitActionResult.Success)
            {
                Fail(VisitLifecycle.Describe(result));
                return;
            }
            _all = items;
            _loaded = true;
            FillPickers();
            Render();
        }
        catch (OperationCanceledException)
        {
            Fail(Texts.Get("app.timeout"));
        }
        finally
        {
            _spinner.IsVisible = _spinner.IsRunning = false;
        }
    }

    private void FillPickers()
    {
        _specialtyKeys = ProductFilter.Specialties(_all);
        _specialty.Items = new[] { Texts.Get("app.products.specialtyAll") }.Concat(_specialtyKeys.Select(k => Texts.Get("specialty." + k))).ToList();
        _specialty.SelectedIndex = 0;
        _manufacturers = ProductFilter.Manufacturers(_all);
        _manufacturer.Items = new[] { Texts.Get("app.products.manufacturerAll") }.Concat(_manufacturers).ToList();
        _manufacturer.SelectedIndex = 0;
    }

    private void Render()
    {
        if (!_loaded) return;
        var specialty = _specialty.SelectedIndex > 0 && _specialty.SelectedIndex - 1 < _specialtyKeys.Count ? _specialtyKeys[_specialty.SelectedIndex - 1] : null;
        var manufacturer = _manufacturer.SelectedIndex > 0 && _manufacturer.SelectedIndex - 1 < _manufacturers.Count ? _manufacturers[_manufacturer.SelectedIndex - 1] : null;
        var stock = _stock.SelectedIndex switch { 1 => StockFilter.InStock, 2 => StockFilter.OutOfStock, _ => StockFilter.All };
        var shown = ProductFilter.Apply(_all, _search.Field.Text, specialty, stock, manufacturer);
        _gallery.Children.Clear();
        _gallery.RowDefinitions.Clear();
        _viewButton.Text = _cards ? Icons.FormatListBulleted : Icons.GridView;
        _viewButton.Named(Texts.Get(_cards ? "web.catalog.table" : "web.catalog.gallery"));
        _search.Refresh();
        _gallery.ColumnDefinitions.Clear();
        _gallery.ColumnDefinitions.Add(new ColumnDefinition(GridLength.Star));
        if (_cards) _gallery.ColumnDefinitions.Add(new ColumnDefinition(GridLength.Star));
        if (shown.Count == 0)
        {
            _gallery.ColumnDefinitions.Clear();
            _gallery.Add(Ui.Card(Ui.Empty(Texts.Get("app.products.none"))));
        }
        var today = DateOnly.FromDateTime(DateTime.Today);
        for (var i = 0; i < shown.Count; i++)
        {
            if (!_cards)
            {
                _gallery.RowDefinitions.Add(new RowDefinition(GridLength.Auto));
                _gallery.Add(Line(shown[i], today, shown, i), 0, i);
                continue;
            }
            if (i % 2 == 0) _gallery.RowDefinitions.Add(new RowDefinition(GridLength.Auto));
            _gallery.Add(Card(shown[i], today, shown, i), i % 2, i / 2);
        }
    }

    private View Card(ProductItem product, DateOnly today, IReadOnlyList<ProductItem> shown, int index)
    {
        var lines = new VerticalStackLayout { Spacing = 3, Padding = new Thickness(10, 8, 10, 10) };
        lines.Children.Add(new Label { Text = product.DisplayName(Texts.Language), FontAttributes = FontAttributes.Bold, FontSize = 14, MaxLines = 2, LineBreakMode = LineBreakMode.TailTruncation });
        lines.Children.Add(new Label
        {
            Text = string.IsNullOrWhiteSpace(product.ScientificName) ? " " : product.ScientificName,   // a blank line keeps the cards of one row the same height
            FontSize = 12, FontAttributes = FontAttributes.Italic, MaxLines = 1, LineBreakMode = LineBreakMode.TailTruncation
        }.Tint("Muted"));
        if (product.ExpiryDate is { } expiry)
        {
            var status = product.ExpiryStatusOn(today);
            lines.Children.Add(new Label
            {
                Text = status == ExpiryStatus.Expired ? Texts.Get("app.products.expired") + " · " + Day(expiry) : Texts.Get("app.products.expires", ("date", Day(expiry))),
                FontSize = 12
            }.Tint(StatusTones.ForExpiry(status)));
        }
        else lines.Children.Add(new Label { Text = " ", FontSize = 12 });
        lines.Children.Add(new Label
        {
            Text = product.PricesHidden ? " " : $"{Money(product.BasePrice)} {product.Currency}",
            FontSize = 16, FontAttributes = FontAttributes.Bold
        }.Tint("Primary"));
        var card = new VerticalStackLayout { Spacing = 0, Children = { Photo(product, 130), lines } };
        var border = new Border
        {
            Padding = 0,
            Content = card,
            Opacity = product.Available ? 1 : 0.6
        };
        var tap = new TapGestureRecognizer();
        tap.Tapped += async (_, _) => await Navigation.PushAsync(new ProductDetailPage(shown, index));
        border.GestureRecognizers.Add(tap);
        return border;
    }

    // One compact line per product (the "table" view): a small photo, the name with the scientific name and the expiry day, and the price on the right.
    private View Line(ProductItem product, DateOnly today, IReadOnlyList<ProductItem> shown, int index)
    {
        var text = new VerticalStackLayout { Spacing = 1, VerticalOptions = LayoutOptions.Center };
        text.Children.Add(new Label { Text = product.DisplayName(Texts.Language), FontAttributes = FontAttributes.Bold, FontSize = 14, MaxLines = 1, LineBreakMode = LineBreakMode.TailTruncation });
        if (!string.IsNullOrWhiteSpace(product.ScientificName))
            text.Children.Add(new Label { Text = product.ScientificName, FontSize = 12, FontAttributes = FontAttributes.Italic, MaxLines = 1, LineBreakMode = LineBreakMode.TailTruncation }.Tint("Muted"));
        if (product.ExpiryDate is { } expiry)
        {
            var status = product.ExpiryStatusOn(today);
            text.Children.Add(new Label { Text = Texts.Get("app.products.expires", ("date", Day(expiry))), FontSize = 12 }.Tint(StatusTones.ForExpiry(status)));
        }
        var row = new Grid { ColumnDefinitions = { new ColumnDefinition(GridLength.Auto), new ColumnDefinition(GridLength.Star), new ColumnDefinition(GridLength.Auto) }, ColumnSpacing = 10, Padding = new Thickness(0, 6) };
        row.Add(new Border { StrokeThickness = 0, WidthRequest = 56, HeightRequest = 56, StrokeShape = new Microsoft.Maui.Controls.Shapes.RoundRectangle { CornerRadius = 8 }, Content = Photo(product, 56) }, 0);
        row.Add(text, 1);
        if (!product.PricesHidden)
            row.Add(new Label { Text = $"{Money(product.BasePrice)} {product.Currency}", FontAttributes = FontAttributes.Bold, FontSize = 14, VerticalOptions = LayoutOptions.Center }.Tint("Primary"), 2);
        var holder = new VerticalStackLayout { Opacity = product.Available ? 1 : 0.6, Children = { row, Ui.Divider() } };
        var tap = new TapGestureRecognizer();
        tap.Tapped += async (_, _) => await Navigation.PushAsync(new ProductDetailPage(shown, index));
        holder.GestureRecognizers.Add(tap);
        return holder;
    }

    // The photo on top of a card or the detail page; a grey tile when the product has none.
    internal static View Photo(ProductItem product, double height)
    {
        if (TrackingHost.ProductsApi?.PhotoUrl(product.PhotoKey) is { } url)
            return new Image { Source = ImageSource.FromUri(new Uri(url)), HeightRequest = height, Aspect = Aspect.AspectFit }.Tint(VisualElement.BackgroundColorProperty, "CardSoft");
        return new Grid
        {
            HeightRequest = height,
            Children = { Ui.Icon(Icons.Medication, height / 3) }
        }.Tint(VisualElement.BackgroundColorProperty, "CardSoft");
    }

    internal static string Day(DateOnly day) => day.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);

    internal static string Money(decimal value) => value.ToString("#,##0.###", CultureInfo.InvariantCulture);

    private void Fail(string text)
    {
        _gallery.ColumnDefinitions.Clear();
        _gallery.Add(Ui.Card(Ui.Failed(text, LoadAsync)));
    }
}
