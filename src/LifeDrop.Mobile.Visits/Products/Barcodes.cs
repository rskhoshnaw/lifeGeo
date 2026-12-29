namespace LifeDrop.Mobile.Visits;

// The barcode on a package (plan step 5.144-12): a scanned or typed code against the one the server keeps for a product.
public static class Barcodes
{
    public static bool Matches(string? ofProduct, string? code) =>
        !string.IsNullOrWhiteSpace(ofProduct) && !string.IsNullOrWhiteSpace(code) && string.Equals(ofProduct.Trim(), code.Trim(), StringComparison.OrdinalIgnoreCase);
}
