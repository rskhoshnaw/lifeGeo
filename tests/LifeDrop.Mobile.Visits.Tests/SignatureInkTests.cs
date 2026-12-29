using System.Buffers.Binary;
using System.IO.Compression;
using LifeDrop.Mobile.Visits;
using Xunit;

namespace LifeDrop.Mobile.Visits.Tests;

// The picture of the receiver's signature (plan step 5.144-10).
public class SignatureInkTests
{
    private static SignatureInk Line()
    {
        var ink = new SignatureInk();
        ink.Start(10, 60);
        ink.Move(290, 60);
        return ink;
    }

    [Fact]
    public void NothingAndADotAreNoSignature()
    {
        var ink = new SignatureInk();
        Assert.Null(ink.Png(300, 120));
        ink.Start(5, 5);
        ink.Move(6, 6);
        Assert.False(ink.IsSigned);
        Assert.Null(ink.Png(300, 120));
    }

    [Fact]
    public void ClearTakesTheSignatureAway()
    {
        var ink = Line();
        Assert.True(ink.IsSigned);
        ink.Clear();
        Assert.False(ink.IsSigned);
    }

    // The server takes a PNG of at most 100 KB; the ink is where the finger was, scaled to the picture.
    [Fact]
    public void ThePictureIsASmallPngWithTheInkWhereTheFingerWas()
    {
        var png = Line().Png(300, 120)!;

        Assert.Equal([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A], png[..8]);
        Assert.InRange(png.Length, 60, 100_000);
        Assert.Equal(SignatureInk.Width, BinaryPrimitives.ReadInt32BigEndian(png.AsSpan(16)));
        Assert.Equal(SignatureInk.Height, BinaryPrimitives.ReadInt32BigEndian(png.AsSpan(20)));
        Assert.Equal(0xAE426082u, BinaryPrimitives.ReadUInt32BigEndian(png.AsSpan(png.Length - 4)));   // the fixed check sum of the end chunk

        var length = BinaryPrimitives.ReadInt32BigEndian(png.AsSpan(33));
        using var zlib = new ZLibStream(new MemoryStream(png, 41, length), CompressionMode.Decompress);
        using var raw = new MemoryStream();
        zlib.CopyTo(raw);
        var rows = raw.ToArray();
        Assert.Equal(SignatureInk.Height * (SignatureInk.Width + 1), rows.Length);
        byte At(int x, int y) => rows[y * (SignatureInk.Width + 1) + 1 + x];
        Assert.Equal(17, At(300, 120));
        Assert.Equal(255, At(300, 60));
        Assert.Equal(255, At(2, 120));
    }
}
