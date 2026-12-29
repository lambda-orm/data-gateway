using System.Buffers.Binary;
using System.Collections.Concurrent;
using System.Linq.Expressions;
using System.Net;
using System.Reflection;
using System.Runtime.CompilerServices;
using System.Text;
using System.Text.Json;
using System.Text.Json.Serialization.Metadata;

namespace LambdaOrm.DataGateway.Transports;

/// <summary>
/// The rows of an answer in the binary format of the gateway (application/vnd.lambdaorm.rows, docs/ROWS_FORMAT.md), straight
/// into the type of the program. The values are the ones of the JSON of the answer, and what is not of the most used types is
/// read by System.Text.Json from its JSON.
/// </summary>
internal static class Rows
{
    public const string MediaType = "application/vnd.lambdaorm.rows";
    public const string OrJson = MediaType + ", application/json;q=0.9";
    public const string OrLines = MediaType + ", application/x-ndjson;q=0.9";

    public static bool Has(HttpResponseMessage response) => response.Content.Headers.ContentType?.MediaType == MediaType;

    /// <summary>A whole answer: its rows are decoded while they arrive</summary>
    public static async Task<T> ReadAsync<T>(Stream body, CancellationToken cancel)
    {
        var source = new RowsSource(body);
        if (!await source.OpenAsync(cancel).ConfigureAwait(false)) return source.Decoder.Read<T>()!;
        return await RowReader<T>.ReadList(source, cancel).ConfigureAwait(false);
    }

    public static GatewayException Cut() => GatewayException.OfTransport(Transport.Http, "the answer was cut before its end");

    public static GatewayException Wrong() =>
        GatewayException.OfTransport(Transport.Http, "the answer is not rows in binary, or it is of another version");
}

internal static class Tag
{
    public const byte Null = 0, False = 1, True = 2, Int = 3, Double = 4, Text = 5, Ascii = 6, Instant = 7, Day = 8, List = 9, ListOpen = 10,
        ListEnd = 11, Shape = 12, Object = 13, Shared = 14, SharedRef = 15, Error = 16, Batch = 17, Short = 0x40, SmallInt = 0x80;
}

/// <summary>The names of the properties of some objects, and how each type that they were read into takes them</summary>
internal sealed class Shape(string[] names)
{
    public readonly string[] Names = names;
    public readonly Dictionary<Type, Array> Setters = [];
}

/// <summary>The rows that arrive: the ones that are whole are decoded, and the bytes of a batch are freed at its end</summary>
internal sealed class RowsSource(Stream body)
{
    private static readonly byte[] Header = [(byte)'L', (byte)'R', 1];

    public readonly RowsDecoder Decoder = new();
    private readonly Stack<int> open = new();
    private byte[] bytes = new byte[32 * 1024];
    // up to where there are bytes, up to where they were gone over, and where the last whole row ends
    private int length, at, ends;
    private bool ended;
    private GatewayException? failure;

    /// <summary>Whether the answer is a list that comes by parts. If not, the decoder has it whole.</summary>
    public async Task<bool> OpenAsync(CancellationToken cancel)
    {
        while (length <= Header.Length)
            if (!await MoreAsync(cancel).ConfigureAwait(false)) throw Rows.Cut();
        if (!bytes.AsSpan(0, Header.Length).SequenceEqual(Header)) throw Rows.Wrong();
        at = Header.Length;
        if (bytes[at] == Tag.ListOpen)
        {
            ends = ++at;
            return true;
        }
        while (await MoreAsync(cancel).ConfigureAwait(false)) { }
        Decoder.Of(bytes, at, length);
        return false;
    }

    private async Task<bool> MoreAsync(CancellationToken cancel)
    {
        if (bytes.Length - length < 4096) Array.Resize(ref bytes, bytes.Length * 2);
        var read = await body.ReadAsync(bytes.AsMemory(length), cancel).ConfigureAwait(false);
        length += read;
        return read > 0;
    }

    /// <summary>How many rows there are now in the decoder, 0 at the end. It waits for one at least.</summary>
    public async ValueTask<int> NextAsync(CancellationToken cancel)
    {
        while (true)
        {
            var rows = Arrived();
            if (rows > 0)
            {
                Decoder.Of(bytes, first, ends);
                return rows;
            }
            if (failure is not null) throw failure;
            if (ended) return 0;
            if (!await MoreAsync(cancel).ConfigureAwait(false)) throw Rows.Cut();
        }
    }

    // where the rows that were not given yet begin
    private int first;

    /// <summary>Goes over the rows of this batch that are whole. The end of the batch waits for its rows to be given.</summary>
    private int Arrived()
    {
        var rows = 0;
        first = ends;
        while (true)
        {
            var cursor = new Cursor(bytes, at, length);
            if (open.Count == 0)
            {
                if (at == length) return rows;
                var tag = bytes[at];
                if (tag is Tag.Batch or Tag.ListEnd or Tag.Error)
                {
                    if (rows > 0) return rows;
                    if (tag == Tag.ListEnd)
                    {
                        ended = true;
                        return 0;
                    }
                    if (tag == Tag.Error)
                    {
                        cursor.At++;
                        if (cursor.TryText(out var text)) failure = Failed(text);
                        return 0;
                    }
                    length -= at + 1;
                    Buffer.BlockCopy(bytes, at + 1, bytes, 0, length);
                    at = ends = first = 0;
                    Decoder.Clear();
                    continue;
                }
            }
            var whole = cursor.TrySkip(Decoder, open);
            at = cursor.At;
            if (!whole) return rows;
            ends = at;
            rows++;
        }
    }

    private static GatewayException Failed(string json)
    {
        var body = ErrorBody.Of(System.Text.Json.Nodes.JsonNode.Parse(json));
        return GatewayException.OfGateway(Transport.Http, body.Status != 0 ? body.Status : 500, body.Error, body.Code, body.Message ?? "", body.Suggestions, body);
    }
}

/// <summary>Reads the pieces of the format; false when their bytes are not all there</summary>
internal ref struct Cursor(byte[] bytes, int at, int end)
{
    public int At = at;

    public bool TryVarint(out ulong number)
    {
        number = 0;
        for (var shift = 0; shift < 64; shift += 7)
        {
            if (At >= end) return false;
            var next = bytes[At++];
            number |= (ulong)(next & 0x7f) << shift;
            if (next < 0x80) return true;
        }
        throw Rows.Wrong();
    }

    public bool TrySize(out int size)
    {
        var there = TryVarint(out var number);
        if (number > int.MaxValue) throw Rows.Wrong();
        size = (int)number;
        return there;
    }

    public bool TryTake(int length)
    {
        if (length > end - At) return false;
        At += length;
        return true;
    }

    public bool TryText(out string text)
    {
        text = "";
        if (At >= end) return false;
        var tag = bytes[At++];
        var size = tag - Tag.Short;
        if (tag is Tag.Text or Tag.Ascii)
        {
            if (!TrySize(out size)) return false;
        }
        else if (tag is < Tag.Short or >= Tag.SmallInt) throw Rows.Wrong();
        if (!TryTake(size)) return false;
        text = Encoding.UTF8.GetString(bytes, At - size, size);
        return true;
    }

    private bool TryShape(RowsDecoder known)
    {
        if (!TrySize(out var number) || !TrySize(out var count)) return false;
        if (number > known.Shapes.Count) throw Rows.Wrong();
        if (count > end - At) return false;
        var names = new string[count];
        for (var i = 0; i < count; i++)
        {
            if (!TrySize(out var size) || !TryTake(size)) return false;
            names[i] = Encoding.UTF8.GetString(bytes, At - size, size);
        }
        // one that is known comes from a value that is read again
        if (number == known.Shapes.Count) known.Shapes.Add(new Shape(names));
        return true;
    }

    private bool TryShared(RowsDecoder known)
    {
        if (!TrySize(out var number)) return false;
        if (number > known.Shared.Count) throw Rows.Wrong();
        if (number == known.Shared.Count) known.Shared.Add(At);
        return true;
    }

    /// <summary>A shape or the number of an object, that go before a value</summary>
    public bool TryBefore(byte tag, RowsDecoder known) => tag == Tag.Shape ? TryShape(known) : TryShared(known);

    /// <summary>Goes over a value. `open` has the values left of each list and object: without all the bytes, it goes on later.</summary>
    public bool TrySkip(RowsDecoder known, Stack<int> open)
    {
        while (true)
        {
            var start = At;
            if (At >= end) return false;
            var tag = bytes[At++];
            var inside = 0;
            bool there;
            switch (tag)
            {
                case >= Tag.SmallInt or <= Tag.True: there = true; break;
                case >= Tag.Short: there = TryTake(tag - Tag.Short); break;
                case Tag.Int or Tag.Instant or Tag.Day or Tag.SharedRef: there = TryVarint(out _); break;
                case Tag.Double: there = TryTake(8); break;
                case Tag.Text or Tag.Ascii: there = TrySize(out var length) && TryTake(length); break;
                case Tag.List: there = TrySize(out inside); break;
                case Tag.Object:
                    there = TrySize(out var shape);
                    if (there) inside = known.Names(shape).Names.Length;
                    break;
                case Tag.Shape or Tag.Shared:
                    if (TryBefore(tag, known)) continue;
                    there = false;
                    break;
                default: throw Rows.Wrong();
            }
            if (!there)
            {
                At = start;
                return false;
            }
            if (inside > 0)
            {
                open.Push(inside);
                continue;
            }
            // this value ended, and with it the ones that it was the last of
            while (true)
            {
                if (!open.TryPop(out var left)) return true;
                if (left == 1) continue;
                open.Push(left - 1);
                break;
            }
        }
    }
}

/// <summary>Reads values that are whole, one after the other</summary>
internal sealed class RowsDecoder
{
    private const int MaxDepth = 512;

    public readonly List<Shape> Shapes = [];
    public readonly List<int> Shared = [];
    private readonly Stack<int> open = new();
    private byte[] bytes = [];
    private int at, end, depth;

    public void Of(byte[] of, int from, int to) => (bytes, at, end) = (of, from, to);

    public void Clear()
    {
        Shapes.Clear();
        Shared.Clear();
    }

    public Shape Names(int shape) => shape < Shapes.Count ? Shapes[shape] : throw Rows.Wrong();

    public T? Read<T>() => RowReader<T>.Read(this);

    /// <summary>The tag of the next value, that stays there: the shapes and the numbers of the objects before it are taken</summary>
    public byte Peek()
    {
        while (true)
        {
            if (at >= end) throw Rows.Cut();
            var tag = bytes[at];
            if (tag is not (Tag.Shape or Tag.Shared)) return tag;
            var cursor = new Cursor(bytes, at + 1, end);
            if (!cursor.TryBefore(tag, this)) throw Rows.Cut();
            at = cursor.At;
        }
    }

    public void Skip()
    {
        var cursor = new Cursor(bytes, at, end);
        open.Clear();
        if (!cursor.TrySkip(this, open)) throw Rows.Cut();
        at = cursor.At;
    }

    private ulong Varint()
    {
        var cursor = new Cursor(bytes, at, end);
        if (!cursor.TryVarint(out var number)) throw Rows.Cut();
        at = cursor.At;
        return number;
    }

    private int Size() => Varint() is var number && number <= int.MaxValue ? (int)number : throw Rows.Wrong();

    private long Zigzag()
    {
        var number = Varint();
        return (long)(number >> 1) ^ -(long)(number & 1);
    }

    public bool TryNull()
    {
        if (Peek() != Tag.Null) return false;
        at++;
        return true;
    }

    public bool TryBool(out bool value)
    {
        var tag = Peek();
        value = tag == Tag.True;
        if (tag is not (Tag.True or Tag.False)) return false;
        at++;
        return true;
    }

    public bool TryInteger(out long value)
    {
        var tag = Peek();
        value = tag - Tag.SmallInt;
        if (tag < Tag.SmallInt && tag != Tag.Int) return false;
        at++;
        if (tag == Tag.Int) value = Zigzag();
        return true;
    }

    public bool TryDouble(out double value)
    {
        value = 0;
        if (Peek() != Tag.Double) return false;
        if (end - at < 9) throw Rows.Cut();
        value = BinaryPrimitives.ReadDoubleLittleEndian(bytes.AsSpan(at + 1));
        at += 9;
        return true;
    }

    /// <summary>The milliseconds since 1970 of an instant</summary>
    public bool TryInstant(out long millis)
    {
        millis = 0;
        if (Peek() != Tag.Instant) return false;
        at++;
        millis = Zigzag();
        return true;
    }

    /// <summary>The days since 1970 of a day</summary>
    public bool TryDay(out long days)
    {
        days = 0;
        if (Peek() != Tag.Day) return false;
        at++;
        days = Zigzag();
        return true;
    }

    public bool TryText(out ReadOnlySpan<byte> text)
    {
        var tag = Peek();
        text = default;
        if (tag is not (>= Tag.Short and < Tag.SmallInt or Tag.Text or Tag.Ascii)) return false;
        at++;
        var size = tag >= Tag.Short ? tag - Tag.Short : Size();
        if (size > end - at) throw Rows.Cut();
        text = bytes.AsSpan(at, size);
        at += size;
        return true;
    }

    private void Enter()
    {
        if (++depth > MaxDepth) throw Rows.Wrong();
    }

    public bool TryList(out int count)
    {
        count = 0;
        if (Peek() != Tag.List) return false;
        at++;
        count = Size();
        // each value is one byte at least
        if (count > end - at) throw Rows.Cut();
        Enter();
        return true;
    }

    /// <summary>The shape of an object, and where to go on after its values: the next byte, or the one of who refers to it</summary>
    public bool TryObject(out Shape shape, out int back)
    {
        (shape, back) = (null!, -1);
        var tag = Peek();
        if (tag == Tag.SharedRef)
        {
            at++;
            var number = Size();
            if (number >= Shared.Count) throw Rows.Wrong();
            back = at;
            at = Shared[number];
            if (Peek() != Tag.Object) throw Rows.Wrong();
        }
        else if (tag != Tag.Object) return false;
        at++;
        shape = Names(Size());
        Enter();
        return true;
    }

    public void Leave(int back = -1)
    {
        depth--;
        if (back >= 0) at = back;
    }

    /// <summary>The next value by System.Text.Json: the types that are not here, and what is not of its type, with its error</summary>
    public T? ReadJson<T>()
    {
        var buffer = new System.Buffers.ArrayBufferWriter<byte>();
        using (var json = new Utf8JsonWriter(buffer)) Write(json);
        return JsonSerializer.Deserialize<T>(buffer.WrittenSpan, GatewayClient.Json);
    }

    public void Write(Utf8JsonWriter json)
    {
        if (TryNull()) json.WriteNullValue();
        else if (TryBool(out var yes)) json.WriteBooleanValue(yes);
        else if (TryInteger(out var integer)) json.WriteNumberValue(integer);
        else if (TryDouble(out var number)) json.WriteNumberValue(number);
        else if (TryText(out var text)) json.WriteStringValue(text);
        else if (TryInstant(out var millis)) json.WriteStringValue(RowDates.Instant(millis).ToString("yyyy-MM-dd'T'HH:mm:ss.fff'Z'", System.Globalization.CultureInfo.InvariantCulture));
        else if (TryDay(out var days)) json.WriteStringValue(RowDates.Day(days).ToString("yyyy-MM-dd", System.Globalization.CultureInfo.InvariantCulture));
        else if (TryList(out var count))
        {
            json.WriteStartArray();
            for (var i = 0; i < count; i++) Write(json);
            json.WriteEndArray();
            Leave();
        }
        else if (TryObject(out var shape, out var back))
        {
            json.WriteStartObject();
            foreach (var name in shape.Names)
            {
                json.WritePropertyName(name);
                Write(json);
            }
            json.WriteEndObject();
            Leave(back);
        }
        else throw Rows.Wrong();
    }
}

internal static class RowDates
{
    private const long MillisOfDay = 86_400_000;

    public static DateTime Instant(long millis) => At(millis / MillisOfDay, millis, DateTimeKind.Utc);

    public static DateTime Day(long days) => At(days, days is > -1_000_000 and < 4_000_000 ? days * MillisOfDay : 0, DateTimeKind.Unspecified);

    // the years that DateTime has: from 1 to 9999
    private static DateTime At(long days, long millis, DateTimeKind kind) =>
        days is > -719_163 and < 2_932_897
            ? new DateTime(DateTime.UnixEpoch.Ticks + millis * TimeSpan.TicksPerMillisecond, kind)
            : throw new JsonException("a date of the answer is not one of DateTime");
}

/// <summary>How a type is read from the format: chosen once, by System.Text.Json's own view of it</summary>
internal static class RowReader<T>
{
    public static readonly Func<RowsDecoder, T?> Read = RowReaders.Of<T>();

    /// <summary>The rows of an answer that comes by parts</summary>
    public static readonly Func<RowsSource, CancellationToken, Task<T>> ReadList = RowReaders.ListOf<T>();
}

internal delegate void RowSetter<T>(RowsDecoder decoder, ref T row);

internal static class RowReaders
{
    private const BindingFlags Own = BindingFlags.NonPublic | BindingFlags.Static;

    private static readonly ConcurrentDictionary<Type, bool> BuiltIn = new();

    /// <summary>Whether a type is read as System.Text.Json does by itself: no converter of the program changes it</summary>
    private static bool IsBuiltIn(Type type) => BuiltIn.GetOrAdd(type, static t =>
        Info(t).Converter.GetType().Assembly == typeof(JsonSerializer).Assembly && Info(t).NumberHandling is null);

    private static JsonTypeInfo Info(Type type)
    {
        if (!GatewayClient.Json.IsReadOnly) GatewayClient.Json.MakeReadOnly(populateMissingResolver: true);
        return GatewayClient.Json.GetTypeInfo(type);
    }

    public static Func<RowsDecoder, T?> Of<T>()
    {
        var type = typeof(T);
        // without code made while it runs (AOT), all by System.Text.Json
        if (!RuntimeFeature.IsDynamicCodeSupported) return Json<T>;
        try
        {
            if (!IsBuiltIn(type)) return Json<T>;
        }
        // the type is not one that System.Text.Json reads: it says why, for each answer
        catch (Exception e) when (e is NotSupportedException or InvalidOperationException) { return Json<T>; }
        if (Leaf(type) is { } leaf) return (Func<RowsDecoder, T?>)leaf;
        if (Nullable.GetUnderlyingType(type) is { } inner) return (Func<RowsDecoder, T?>)Make(nameof(OfNullable), inner);
        if (Element(type) is { } element) return (Func<RowsDecoder, T?>)Make(nameof(OfList), type, element);
        return Info(type).Kind == JsonTypeInfoKind.Object ? OfObject<T>() ?? Json<T> : Json<T>;
    }

    private static object Make(string method, params Type[] types) =>
        typeof(RowReaders).GetMethod(method, Own)!.MakeGenericMethod(types).Invoke(null, null)!;

    private static T? Json<T>(RowsDecoder decoder) => decoder.ReadJson<T>();

    // ------------------------------------------------------------------------------------------------------- the values

    private static Delegate? Leaf(Type type) => Type.GetTypeCode(type) switch
    {
        _ when type.IsEnum => null,
        TypeCode.String => (RowsDecoder d) => d.TryText(out var text) ? Encoding.UTF8.GetString(text) : d.TryNull() ? null : d.ReadJson<string>(),
        TypeCode.Boolean => (RowsDecoder d) => d.TryBool(out var value) ? value : d.ReadJson<bool>(),
        TypeCode.Int32 => (RowsDecoder d) => Integer<int>(d, int.MinValue, int.MaxValue, static n => (int)n),
        TypeCode.Int64 => (RowsDecoder d) => Integer<long>(d, long.MinValue, long.MaxValue, static n => n),
        TypeCode.Int16 => (RowsDecoder d) => Integer<short>(d, short.MinValue, short.MaxValue, static n => (short)n),
        TypeCode.Byte => (RowsDecoder d) => Integer<byte>(d, 0, byte.MaxValue, static n => (byte)n),
        TypeCode.UInt32 => (RowsDecoder d) => Integer<uint>(d, 0, uint.MaxValue, static n => (uint)n),
        TypeCode.UInt64 => (RowsDecoder d) => Integer<ulong>(d, 0, long.MaxValue, static n => (ulong)n),
        TypeCode.Double => (RowsDecoder d) => d.TryDouble(out var value) ? value : Integer<double>(d, long.MinValue, long.MaxValue, static n => n),
        TypeCode.Decimal => (Func<RowsDecoder, decimal>)Decimal,
        TypeCode.DateTime => (RowsDecoder d) =>
            d.TryInstant(out var millis) ? RowDates.Instant(millis) : d.TryDay(out var days) ? RowDates.Day(days) : d.ReadJson<DateTime>(),
        _ when type == typeof(DateTimeOffset) => (RowsDecoder d) =>
            d.TryInstant(out var millis) ? new DateTimeOffset(RowDates.Instant(millis)) : d.ReadJson<DateTimeOffset>(),
        _ when type == typeof(DateOnly) => (RowsDecoder d) => d.TryDay(out var days) ? DateOnly.FromDateTime(RowDates.Day(days)) : d.ReadJson<DateOnly>(),
        _ => null,
    };

    private static T Integer<T>(RowsDecoder decoder, long least, long most, Func<long, T> to)
    {
        if (!decoder.TryInteger(out var value)) return decoder.ReadJson<T>()!;
        return value >= least && value <= most
            ? to(value)
            : JsonSerializer.Deserialize<T>(value.ToString(System.Globalization.CultureInfo.InvariantCulture), GatewayClient.Json)!;
    }

    private static decimal Decimal(RowsDecoder decoder)
    {
        if (decoder.TryInteger(out var integer)) return integer;
        if (!decoder.TryDouble(out var number)) return decoder.ReadJson<decimal>();
        // the conversion keeps 15 digits: when they are not all, the ones of the text of the number
        if (Math.Abs(number) is > 1e-5 and < 1e15)
        {
            var value = (decimal)number;
            if ((double)value == number) return value;
        }
        return JsonSerializer.Deserialize<decimal>(JsonSerializer.SerializeToUtf8Bytes(number), GatewayClient.Json);
    }

    private static Func<RowsDecoder, T?> OfNullable<T>() where T : struct =>
        static decoder => decoder.TryNull() ? null : decoder.Read<T>();

    // -------------------------------------------------------------------------------------------------------- the lists

    /// <summary>The type of the values of an array, of a List, or of one of the interfaces that a List is given as</summary>
    private static Type? Element(Type type)
    {
        if (type.IsSZArray) return type.GetElementType() == typeof(byte) ? null : type.GetElementType();
        if (!type.IsGenericType) return null;
        var of = type.GetGenericTypeDefinition();
        return of == typeof(List<>) || of == typeof(IList<>) || of == typeof(ICollection<>) || of == typeof(IEnumerable<>)
            || of == typeof(IReadOnlyList<>) || of == typeof(IReadOnlyCollection<>) ? type.GetGenericArguments()[0] : null;
    }

    private static TList To<TList, T>(List<T?> rows) => (TList)(typeof(TList).IsArray ? rows.ToArray() : (object)rows);

    private static Func<RowsDecoder, TList?> OfList<TList, T>() => static decoder =>
    {
        if (!decoder.TryList(out var count)) return decoder.TryNull() ? default : decoder.ReadJson<TList>();
        var rows = new List<T?>(count);
        for (var i = 0; i < count; i++) rows.Add(decoder.Read<T>());
        decoder.Leave();
        return To<TList, T>(rows);
    };

    public static Func<RowsSource, CancellationToken, Task<TList>> ListOf<TList>()
    {
        try
        {
            if (RuntimeFeature.IsDynamicCodeSupported && IsBuiltIn(typeof(TList)) && Element(typeof(TList)) is { } element)
                return (Func<RowsSource, CancellationToken, Task<TList>>)Make(nameof(RowsOf), typeof(TList), element);
        }
        catch (Exception e) when (e is NotSupportedException or InvalidOperationException) { }
        return JsonOf<TList>;
    }

    private static Func<RowsSource, CancellationToken, Task<TList>> RowsOf<TList, T>() => static async (source, cancel) =>
    {
        var rows = new List<T?>();
        while (await source.NextAsync(cancel).ConfigureAwait(false) is var count and > 0)
            for (var i = 0; i < count; i++) rows.Add(source.Decoder.Read<T>());
        return To<TList, T>(rows);
    };

    /// <summary>A type that is not a list of rows, as a JsonArray: from the JSON of all of them</summary>
    private static async Task<T> JsonOf<T>(RowsSource source, CancellationToken cancel)
    {
        var buffer = new System.Buffers.ArrayBufferWriter<byte>();
        await using (var json = new Utf8JsonWriter(buffer))
        {
            json.WriteStartArray();
            while (await source.NextAsync(cancel).ConfigureAwait(false) is var count and > 0)
                for (var i = 0; i < count; i++) source.Decoder.Write(json);
            json.WriteEndArray();
        }
        return JsonSerializer.Deserialize<T>(buffer.WrittenSpan, GatewayClient.Json)!;
    }

    // ------------------------------------------------------------------------------------------------------ the objects

    private static Func<RowsDecoder, T?>? OfObject<T>()
    {
        var info = Info(typeof(T));
        if (info.PolymorphismOptions is not null || info.OnDeserializing is not null || info.OnDeserialized is not null
            || info.UnmappedMemberHandling is not null || info.PreferredPropertyObjectCreationHandling is not null
            || info.Properties.Any(p => p.CustomConverter is not null || p.IsExtensionData || p.IsRequired || p.NumberHandling is not null
                || p.ObjectCreationHandling is not null || p.AttributeProvider is not (PropertyInfo or FieldInfo)))
            return null;
        var comparer = GatewayClient.Json.PropertyNameCaseInsensitive ? StringComparer.OrdinalIgnoreCase : StringComparer.Ordinal;
        var setters = new Dictionary<string, RowSetter<T>>(comparer);
        if (info.CreateObject is not null)
        {
            foreach (var property in info.Properties)
                if (property.Set is not null) setters[property.Name] = Setter<T>((MemberInfo)property.AttributeProvider!);
            var create = typeof(T).IsValueType ? static () => default! : Expression.Lambda<Func<T>>(Expression.New(typeof(T))).Compile();
            // a struct can have a constructor without parameters
            if (typeof(T).IsValueType && typeof(T).GetConstructor(Type.EmptyTypes) is { } own) create = Expression.Lambda<Func<T>>(Expression.New(own)).Compile();
            return decoder =>
            {
                if (!decoder.TryObject(out var shape, out var back)) return NotObject<T>(decoder);
                var row = create();
                foreach (var set in Setters(shape, setters))
                {
                    if (set is null) decoder.Skip();
                    else set(decoder, ref row);
                }
                decoder.Leave(back);
                return row;
            };
        }
        return OfConstructor<T>(info, comparer);
    }

    private static T? NotObject<T>(RowsDecoder decoder) => default(T) is null && decoder.TryNull() ? default : decoder.ReadJson<T>();

    /// <summary>The setter of each name of a shape: null for the ones that the type doesn't have</summary>
    private static TSetter?[] Setters<TSetter>(Shape shape, Dictionary<string, TSetter> setters) where TSetter : class
    {
        if (shape.Setters.TryGetValue(typeof(TSetter), out var known)) return (TSetter?[])known;
        var found = Array.ConvertAll(shape.Names, name => setters.GetValueOrDefault(name));
        shape.Setters[typeof(TSetter)] = found;
        return found;
    }

    /// <summary>(decoder, ref row) => row.Property = decoder.Read&lt;TProperty&gt;()</summary>
    private static RowSetter<T> Setter<T>(MemberInfo member)
    {
        var decoder = Expression.Parameter(typeof(RowsDecoder));
        var row = Expression.Parameter(typeof(T).MakeByRefType());
        var property = member is PropertyInfo p ? Expression.Property(row, p) : Expression.Field(row, (FieldInfo)member);
        return Expression.Lambda<RowSetter<T>>(Expression.Assign(property, Reading(decoder, property.Type)), decoder, row).Compile();
    }

    private static MethodCallExpression Reading(Expression decoder, Type type) => Expression.Call(decoder, nameof(RowsDecoder.Read), [type]);

    /// <summary>A record: the values of its constructor first, and the other properties after</summary>
    private static Func<RowsDecoder, T?>? OfConstructor<T>(JsonTypeInfo info, StringComparer comparer)
    {
        var constructors = typeof(T).GetConstructors();
        var chosen = constructors.Where(c => c.IsDefined(typeof(System.Text.Json.Serialization.JsonConstructorAttribute))).ToArray();
        if (chosen.Length == 0) chosen = constructors;
        if (chosen.Length != 1) return null;
        var parameters = chosen[0].GetParameters();
        var values = new Dictionary<string, RowSetter<object?[]>>(comparer);
        var slots = Expression.Parameter(typeof(object[]));
        var defaults = new object?[parameters.Length];
        var arguments = new Expression[parameters.Length];
        var seen = 0;
        for (var i = 0; i < parameters.Length; i++)
        {
            var parameter = parameters[i];
            var property = info.Properties.FirstOrDefault(p => comparer.Equals(((MemberInfo)p.AttributeProvider!).Name, parameter.Name)
                || string.Equals(((MemberInfo)p.AttributeProvider!).Name, parameter.Name, StringComparison.OrdinalIgnoreCase));
            if (property is null || property.PropertyType != parameter.ParameterType) return null;
            values[property.Name] = Slot(i, parameter.ParameterType);
            defaults[i] = parameter.HasDefaultValue ? parameter.DefaultValue : null;
            if (parameter.HasDefaultValue && parameter.DefaultValue is { } value && !parameter.ParameterType.IsInstanceOfType(value)) return null;
            var slot = Expression.ArrayIndex(slots, Expression.Constant(i));
            arguments[i] = Expression.Condition(Expression.Equal(slot, Expression.Constant(null)), Expression.Default(parameter.ParameterType),
                Expression.Convert(slot, parameter.ParameterType));
            seen++;
        }
        // the ones that are not of the constructor need the object: they are left to System.Text.Json
        if (info.Properties.Count(p => p.Set is not null && !values.ContainsKey(p.Name)) > 0 || seen == 0) return null;
        var create = Expression.Lambda<Func<object?[], T>>(Expression.New(chosen[0], arguments), slots).Compile();
        return decoder =>
        {
            if (!decoder.TryObject(out var shape, out var back)) return NotObject<T>(decoder);
            var row = (object?[])defaults.Clone();
            foreach (var set in OfType(shape))
            {
                if (set is null) decoder.Skip();
                else set(decoder, ref row);
            }
            decoder.Leave(back);
            return create(row);
        };

        RowSetter<object?[]>?[] OfType(Shape shape)
        {
            if (shape.Setters.TryGetValue(typeof(T), out var known)) return (RowSetter<object?[]>?[])known;
            var found = Array.ConvertAll(shape.Names, name => values.GetValueOrDefault(name));
            shape.Setters[typeof(T)] = found;
            return found;
        }
    }

    private static RowSetter<object?[]> Slot(int i, Type type)
    {
        var decoder = Expression.Parameter(typeof(RowsDecoder));
        var row = Expression.Parameter(typeof(object?[]).MakeByRefType());
        var place = Expression.ArrayAccess(row, Expression.Constant(i));
        return Expression.Lambda<RowSetter<object?[]>>(Expression.Assign(place, Expression.Convert(Reading(decoder, type), typeof(object))), decoder, row).Compile();
    }
}
