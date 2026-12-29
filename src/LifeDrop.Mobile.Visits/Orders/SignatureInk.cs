using System.IO.Compression;

namespace LifeDrop.Mobile.Visits;

// The signature of whoever took the goods (plan step 5.144-10): the lines drawn with a finger, and the PNG the server keeps (dark ink on white paper, at most 100 KB;
// a drawing of this size is a few KB). Drawn here and not by the phone, so it is the same on Android and iPhone and can be tested.
public sealed class SignatureInk
{
    public const int Width = 600, Height = 240;
    private const float MinimumLength = 30;   // a touch or a dot is not a signature
    private const int Pen = 2;                // radius in pixels of the picture
    private readonly List<List<(float X, float Y)>> _strokes = [];

    public IReadOnlyList<IReadOnlyList<(float X, float Y)>> Strokes => _strokes;

    // Positions are those of the drawing area, as is its size in Png.
    public void Start(float x, float y) => _strokes.Add([(x, y)]);

    public void Move(float x, float y)
    {
        if (_strokes.Count > 0) _strokes[^1].Add((x, y));
    }

    public void Clear() => _strokes.Clear();

    public bool IsSigned => _strokes.Sum(s => s.Zip(s.Skip(1), (a, b) => MathF.Sqrt((b.X - a.X) * (b.X - a.X) + (b.Y - a.Y) * (b.Y - a.Y))).Sum()) >= MinimumLength;

    // Null when there is no signature. The drawing keeps its shape: one scale for both directions.
    public byte[]? Png(float areaWidth, float areaHeight)
    {
        if (!IsSigned || !(areaWidth > 0) || !(areaHeight > 0)) return null;
        var scale = Math.Min(Width / areaWidth, Height / areaHeight);
        var rows = new byte[Height * (Width + 1)];   // every row starts with its filter byte (0 = none)
        for (var y = 0; y < Height; y++) rows.AsSpan(y * (Width + 1) + 1, Width).Fill(255);
        foreach (var stroke in _strokes)
        {
            for (var i = 0; i < stroke.Count; i++)
            {
                var (ax, ay) = (stroke[i].X * scale, stroke[i].Y * scale);
                var (bx, by) = i + 1 < stroke.Count ? (stroke[i + 1].X * scale, stroke[i + 1].Y * scale) : (ax, ay);
                var steps = (int)Math.Min(2000, Math.Ceiling(Math.Max(Math.Abs(bx - ax), Math.Abs(by - ay)))) + 1;
                for (var step = 0; step <= steps; step++)
                    Dot(rows, ax + (bx - ax) * step / steps, ay + (by - ay) * step / steps);
            }
        }

        using var png = new MemoryStream();
        png.Write([0x89, (byte)'P', (byte)'N', (byte)'G', 0x0D, 0x0A, 0x1A, 0x0A]);
        var header = new byte[13];
        System.Buffers.Binary.BinaryPrimitives.WriteInt32BigEndian(header, Width);
        System.Buffers.Binary.BinaryPrimitives.WriteInt32BigEndian(header.AsSpan(4), Height);
        header[8] = 8;   // eight bits of grey
        Chunk(png, "IHDR", header);
        using var packed = new MemoryStream();
        using (var zlib = new ZLibStream(packed, CompressionLevel.SmallestSize, leaveOpen: true)) zlib.Write(rows);
        Chunk(png, "IDAT", packed.ToArray());
        Chunk(png, "IEND", []);
        return png.ToArray();
    }

    private static void Dot(byte[] rows, float x, float y)
    {
        var (cx, cy) = ((int)MathF.Round(x), (int)MathF.Round(y));
        for (var dy = -Pen; dy <= Pen; dy++)
            for (var dx = -Pen; dx <= Pen; dx++)
            {
                var (px, py) = (cx + dx, cy + dy);
                if (dx * dx + dy * dy <= Pen * Pen && px >= 0 && px < Width && py >= 0 && py < Height) rows[py * (Width + 1) + 1 + px] = 17;
            }
    }

    private static void Chunk(Stream to, string name, byte[] data)
    {
        var length = new byte[4];
        System.Buffers.Binary.BinaryPrimitives.WriteInt32BigEndian(length, data.Length);
        to.Write(length);
        var body = System.Text.Encoding.ASCII.GetBytes(name).Concat(data).ToArray();
        to.Write(body);
        System.Buffers.Binary.BinaryPrimitives.WriteUInt32BigEndian(length, Crc(body));
        to.Write(length);
    }

    private static uint Crc(byte[] data)
    {
        var crc = 0xFFFFFFFFu;
        foreach (var value in data)
        {
            crc ^= value;
            for (var bit = 0; bit < 8; bit++) crc = (crc & 1) != 0 ? 0xEDB88320u ^ (crc >> 1) : crc >> 1;
        }
        return ~crc;
    }
}
