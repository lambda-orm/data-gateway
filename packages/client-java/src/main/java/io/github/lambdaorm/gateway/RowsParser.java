package io.github.lambdaorm.gateway;

import com.fasterxml.jackson.core.Base64Variant;
import com.fasterxml.jackson.core.JsonLocation;
import com.fasterxml.jackson.core.JsonParseException;
import com.fasterxml.jackson.core.JsonStreamContext;
import com.fasterxml.jackson.core.JsonToken;
import com.fasterxml.jackson.core.ObjectCodec;
import com.fasterxml.jackson.core.StreamReadConstraints;
import com.fasterxml.jackson.core.Version;
import com.fasterxml.jackson.core.base.ParserMinimalBase;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.JsonNodeFactory;
import java.io.EOFException;
import java.io.IOException;
import java.io.InputStream;
import java.lang.invoke.MethodHandles;
import java.lang.invoke.VarHandle;
import java.math.BigDecimal;
import java.math.BigInteger;
import java.nio.ByteOrder;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;

/**
 * The rows of an answer in the binary format of the gateway ({@code application/vnd.lambdaorm.rows},
 * {@code docs/ROWS_FORMAT.md}), as a parser of Jackson: they are read into any class as if they were their JSON, while
 * they arrive. An object that is in several rows comes once; see {@link SharedObjects}.
 */
final class RowsParser extends ParserMinimalBase {
	static final String MEDIA_TYPE = "application/vnd.lambdaorm.rows";

	private static final int NULL = 0;
	private static final int FALSE = 1;
	private static final int TRUE = 2;
	private static final int INT = 3;
	private static final int DOUBLE = 4;
	private static final int TEXT = 5;
	private static final int ASCII = 6;
	private static final int INSTANT = 7;
	private static final int DAY = 8;
	private static final int LIST = 9;
	private static final int LIST_OPEN = 10;
	private static final int LIST_END = 11;
	private static final int SHAPE = 12;
	private static final int OBJECT = 13;
	private static final int SHARED = 14;
	private static final int SHARED_REF = 15;
	private static final int ERROR = 16;
	private static final int BATCH = 17;
	private static final int SHORT = 0x40;
	private static final int SMALL_INT = 0x80;

	private static final VarHandle DOUBLES = MethodHandles.byteArrayViewVarHandle(double[].class, ByteOrder.LITTLE_ENDIAN);
	private static final int BUFFER = 64 * 1024;

	/** The read failed in the gateway after its first rows */
	static final class Failed extends IOException {
		private static final long serialVersionUID = 1L;
		/** the JSON of the error */
		final String error;

		Failed(String error) {
			super(error);
			this.error = error;
		}
	}

	/** Where the parser is: a list, an object, or an object known by its number that nobody has gone into yet */
	private static final class Frame extends JsonStreamContext {
		final Frame parent;
		Frame child;
		/** the properties of an object; null in a list */
		String[] names;
		/** the next property, or the values of the list that are left (-1: up to its end) */
		int next;
		/** the number of an object that is in several places, or -1 */
		int shared = -1;
		/** where its bytes start, to keep them */
		int start;
		/** its bytes are not read yet: it came by its number */
		boolean unread;
		/** the bytes to go back to at its end */
		byte[] back;
		int backPosition;
		int backEnd;
		InputStream backIn;

		Frame(Frame parent) {
			this.parent = parent;
		}

		Frame push(String[] names, int next) {
			Frame f = child == null ? child = new Frame(this) : child;
			f._type = names == null ? TYPE_ARRAY : TYPE_OBJECT;
			f._index = -1;
			f.names = names;
			f.next = next;
			f.shared = -1;
			f.unread = false;
			f.back = null;
			return f;
		}

		@Override
		public JsonStreamContext getParent() {
			return parent;
		}

		@Override
		public String getCurrentName() {
			return names != null && next > 0 && next <= names.length ? names[next - 1] : null;
		}
	}

	private InputStream in;
	private byte[] buffer;
	private int position;
	private int end;
	private boolean closed;
	/** the error of the gateway that ended the rows: who reads them may wrap it in others */
	Failed failed;
	private final boolean sharing;
	private ObjectCodec codec;

	private final Frame root = new Frame(null);
	private Frame frame = root;
	private RowNode.Names[] shapes = new RowNode.Names[8];

	/** the bytes of each object that is in several places, and what it was read into (by which reader) */
	private byte[][] sharedBytes = new byte[8][];
	private Object[] sharedValues = new Object[8];
	private Object[] sharedReaders = new Object[8];

	/** the value of the current token */
	private long integer;
	private double decimal;
	private String text;
	/** the text of the token is a date: 0 no, INSTANT (integer: its milliseconds), DAY (its days) */
	private int date;

	/**
	 * @param in the body of the answer
	 * @param size how many bytes it has, or -1
	 * @param sharing as nodes, an object that is in several rows is the same node in all of them; if not, each has its own
	 */
	RowsParser(InputStream in, long size, boolean sharing) throws IOException {
		super(StreamReadConstraints.defaults());
		this.in = in;
		this.sharing = sharing;
		this.buffer = new byte[size >= 0 && size < BUFFER ? Math.max(16, (int) size) : BUFFER];
		need(3);
		if (buffer[0] != 'L' || buffer[1] != 'R' || buffer[2] != 1) throw new JsonParseException(this, "the rows are in a format this client doesn't know");
		position = 3;
	}

	// ── the bytes ────────────────────────────────────────────────────────────────────────────────────────────────────

	/** At least n bytes from the position on */
	private void need(int n) throws IOException {
		if (end - position < n) fill(n);
	}

	private void fill(int n) throws IOException {
		if (in == null) throw new EOFException("the answer was cut");
		// what is before the first object whose bytes are kept can go
		int from = position;
		for (Frame f = frame; f != null; f = f.parent) if (f.shared >= 0 && !f.unread) from = Math.min(from, f.start);
		int have = end - from;
		if (position - from + n > buffer.length) {
			buffer = Arrays.copyOfRange(buffer, from, from + Math.max(position - from + n, buffer.length * 2));
		} else if (from > 0) {
			System.arraycopy(buffer, from, buffer, 0, have);
		}
		if (from > 0) for (Frame f = frame; f != null; f = f.parent) if (f.shared >= 0) f.start -= from;
		position -= from;
		end = have;
		while (end - position < n) {
			int read = in.read(buffer, end, buffer.length - end);
			if (read < 0) throw new EOFException("the answer was cut before its end");
			end += read;
		}
	}

	private int varint() throws IOException {
		if (position < end) {
			int b = buffer[position];
			if (b >= 0) {
				position++;
				return b;
			}
		}
		long n = varlong();
		if (n < 0 || n > Integer.MAX_VALUE) throw new JsonParseException(this, "a length out of range: " + n);
		return (int) n;
	}

	private long varlong() throws IOException {
		long n = 0;
		for (int shift = 0; shift < 64; shift += 7) {
			need(1);
			byte b = buffer[position++];
			n |= (long) (b & 0x7f) << shift;
			if (b >= 0) return n;
		}
		throw new JsonParseException(this, "a number that has no end");
	}

	private long zigzag() throws IOException {
		long n = varlong();
		return n >>> 1 ^ -(n & 1);
	}

	private double readDouble() throws IOException {
		need(8);
		double d = (double) DOUBLES.get(buffer, position);
		position += 8;
		return d;
	}

	private String ascii(int length) throws IOException {
		need(length);
		String s = new String(buffer, position, length, StandardCharsets.ISO_8859_1);
		position += length;
		return s;
	}

	private String utf8(int length) throws IOException {
		need(length);
		String s = new String(buffer, position, length, StandardCharsets.UTF_8);
		position += length;
		return s;
	}

	/** The tag of the next value, after the names of the properties it may bring */
	private int tag() throws IOException {
		while (true) {
			need(1);
			int tag = buffer[position++] & 0xff;
			if (tag != SHAPE) return tag;
			int shape = varint();
			String[] names = new String[varint()];
			for (int i = 0; i < names.length; i++) names[i] = utf8(varint()).intern();
			if (shape >= shapes.length) shapes = Arrays.copyOf(shapes, Math.max(shape + 1, shapes.length * 2));
			shapes[shape] = new RowNode.Names(names);
		}
	}

	private RowNode.Names readShape() throws IOException {
		int shape = varint();
		RowNode.Names names = shape < shapes.length ? shapes[shape] : null;
		if (names == null) throw new JsonParseException(this, "an object without the names of its properties");
		return names;
	}

	private int sharedNumber() throws IOException {
		int number = varint();
		if (number >= sharedBytes.length) {
			int size = Math.max(number + 1, sharedBytes.length * 2);
			sharedBytes = Arrays.copyOf(sharedBytes, size);
			sharedValues = Arrays.copyOf(sharedValues, size);
			sharedReaders = Arrays.copyOf(sharedReaders, size);
		}
		return number;
	}

	private IOException unknown(int tag) throws IOException {
		if (tag == ERROR) {
			int t = tag();
			return failed = new Failed(t >= SHORT ? ascii(t & 0x3f) : t == ASCII || t == TEXT ? utf8(varint()) : "{}");
		}
		return new JsonParseException(this, "a value of a kind this client doesn't know: " + tag);
	}

	// ── the tokens ───────────────────────────────────────────────────────────────────────────────────────────────────

	@Override
	public JsonToken nextToken() throws IOException {
		if (_currToken == JsonToken.FIELD_NAME) return _currToken = value(tag());
		Frame f = frame;
		if (f.unread) enter(f);
		if (f.names != null) {
			if (f.next == f.names.length) return _currToken = endObject(f);
			f.next++;
			return _currToken = JsonToken.FIELD_NAME;
		}
		if (f == root) return _currToken = value(tag());
		if (f.next == 0) {
			frame = f.parent;
			return _currToken = JsonToken.END_ARRAY;
		}
		if (f.next > 0) {
			f.next--;
			return _currToken = value(tag());
		}
		int tag = rowTag();
		if (tag != LIST_END) return _currToken = value(tag);
		frame = f.parent;
		return _currToken = JsonToken.END_ARRAY;
	}

	/** The tag of the next row of a list without a length: a new batch forgets what the one before said */
	private int rowTag() throws IOException {
		int tag = tag();
		while (tag == BATCH) {
			newBatch();
			tag = tag();
		}
		return tag;
	}

	private void newBatch() {
		Arrays.fill(shapes, null);
		Arrays.fill(sharedBytes, null);
		Arrays.fill(sharedValues, null);
		Arrays.fill(sharedReaders, null);
	}

	@Override
	public String nextFieldName() throws IOException {
		return nextToken() == JsonToken.FIELD_NAME ? frame.names[frame.next - 1] : null;
	}

	private JsonToken value(int tag) throws IOException {
		if (tag >= SMALL_INT) {
			integer = tag & 0x7f;
			return JsonToken.VALUE_NUMBER_INT;
		}
		date = 0;
		if (tag >= SHORT) {
			text = ascii(tag & 0x3f);
			return JsonToken.VALUE_STRING;
		}
		switch (tag) {
			case NULL:
				return JsonToken.VALUE_NULL;
			case FALSE:
				return JsonToken.VALUE_FALSE;
			case TRUE:
				return JsonToken.VALUE_TRUE;
			case INT:
				integer = zigzag();
				return JsonToken.VALUE_NUMBER_INT;
			case DOUBLE:
				decimal = readDouble();
				return JsonToken.VALUE_NUMBER_FLOAT;
			case TEXT:
				text = utf8(varint());
				return JsonToken.VALUE_STRING;
			case ASCII:
				text = ascii(varint());
				return JsonToken.VALUE_STRING;
			case INSTANT, DAY:
				integer = zigzag();
				date = tag;
				text = null;
				return JsonToken.VALUE_STRING;
			case LIST:
				frame = frame.push(null, varint());
				return JsonToken.START_ARRAY;
			case LIST_OPEN:
				frame = frame.push(null, -1);
				return JsonToken.START_ARRAY;
			case OBJECT:
				frame = frame.push(readShape().names, 0);
				return JsonToken.START_OBJECT;
			case SHARED: {
				int number = sharedNumber();
				int start = position;
				// the names are read again with the object, if its bytes are: they are part of them
				frame = frame.push(NONE, 0);
				frame.shared = number;
				frame.start = start;
				if (tag() != OBJECT) throw new JsonParseException(this, "a shared value that is not an object");
				frame.names = readShape().names;
				return JsonToken.START_OBJECT;
			}
			case SHARED_REF: {
				int number = sharedNumber();
				if (sharedBytes[number] == null) throw new JsonParseException(this, "an object that didn't come: " + number);
				frame = frame.push(NONE, 0);
				frame.shared = number;
				frame.unread = true;
				return JsonToken.START_OBJECT;
			}
			default:
				throw unknown(tag);
		}
	}

	private static final String[] NONE = {};

	/** Goes into an object that came by its number: its bytes are read again */
	private void enter(Frame f) throws IOException {
		f.unread = false;
		f.back = buffer;
		f.backPosition = position;
		f.backEnd = end;
		f.backIn = in;
		buffer = sharedBytes[f.shared];
		position = 0;
		end = buffer.length;
		in = null;
		tag();
		f.names = readShape().names;
	}

	private JsonToken endObject(Frame f) {
		if (f.back != null) {
			buffer = f.back;
			position = f.backPosition;
			end = f.backEnd;
			in = f.backIn;
			f.back = null;
		} else if (f.shared >= 0) {
			sharedBytes[f.shared] = Arrays.copyOfRange(buffer, f.start, position);
		}
		frame = f.parent;
		return JsonToken.END_OBJECT;
	}

	// ── the objects in several rows ──────────────────────────────────────────────────────────────────────────────────

	/** @return the number of the object that starts here, when it is in several places; else -1 */
	int shared() {
		return _currToken == JsonToken.START_OBJECT ? frame.shared : -1;
	}

	/** @return what the object of the number was read into by a reader; or null */
	Object read(int number, Object reader) {
		return sharedReaders[number] == reader ? sharedValues[number] : null;
	}

	void read(int number, Object reader, Object value) {
		sharedReaders[number] = reader;
		sharedValues[number] = value;
	}

	/** Leaves the object that starts here without reading it: it came by its number */
	void leave() throws IOException {
		if (frame.unread) {
			frame.unread = false;
			frame = frame.parent;
			_currToken = JsonToken.END_OBJECT;
		} else {
			skipChildren();
		}
	}

	// ── the rows as nodes ────────────────────────────────────────────────────────────────────────────────────────────

	/** @return the next value of the answer as JSON, without going by its tokens; an object keeps the names it shares */
	JsonNode readNode() throws IOException {
		return node(tag());
	}

	/** @return the next row of a list that was opened ({@link #openRows}), or null at its end */
	JsonNode nextRow() throws IOException {
		int tag = rowTag();
		return tag == LIST_END ? null : node(tag);
	}

	/** @return the answer is a list whose rows come one after the other: it is opened, and {@link #nextRow} gives them */
	boolean openRows() throws IOException {
		need(1);
		if (buffer[position] != LIST_OPEN) return false;
		position++;
		return true;
	}

	/** Whether another row comes in the batch that was opened: false at its end */
	boolean moreInBatch() throws IOException {
		need(1);
		return buffer[position] != BATCH && buffer[position] != LIST_END && buffer[position] != ERROR;
	}

	/** Opens the next batch of a stream; false at its end */
	boolean openBatch() throws IOException {
		int tag = tag();
		if (tag == LIST_END) return false;
		if (tag != BATCH) throw unknown(tag);
		newBatch();
		return true;
	}

	private JsonNode node(int tag) throws IOException {
		JsonNodeFactory nodes = JsonNodeFactory.instance;
		if (tag >= SMALL_INT) return nodes.numberNode(tag & 0x7f);
		if (tag >= SHORT) return nodes.textNode(ascii(tag & 0x3f));
		switch (tag) {
			case NULL:
				return nodes.nullNode();
			case FALSE:
				return nodes.booleanNode(false);
			case TRUE:
				return nodes.booleanNode(true);
			case INT: {
				long n = zigzag();
				return n == (int) n ? nodes.numberNode((int) n) : nodes.numberNode(n);
			}
			case DOUBLE:
				return nodes.numberNode(readDouble());
			case TEXT:
				return nodes.textNode(utf8(varint()));
			case ASCII:
				return nodes.textNode(ascii(varint()));
			case INSTANT:
				return nodes.textNode(JavaTime.instant(zigzag()));
			case DAY:
				return nodes.textNode(JavaTime.day(zigzag()));
			case LIST: {
				int size = varint();
				ArrayNode list = nodes.arrayNode(Math.min(size, 1 << 16));
				for (int i = 0; i < size; i++) list.add(node(tag()));
				return list;
			}
			case LIST_OPEN: {
				ArrayNode list = nodes.arrayNode();
				for (int t = rowTag(); t != LIST_END; t = rowTag()) list.add(node(t));
				return list;
			}
			case OBJECT:
				return object();
			case SHARED: {
				int number = sharedNumber();
				if (sharing) {
					if (tag() != OBJECT) throw new JsonParseException(this, "a shared value that is not an object");
					JsonNode node = object();
					read(number, JsonNode.class, node);
					return node;
				}
				// each row with its own: the first one is copied
				JsonNode node = node(tag());
				read(number, JsonNode.class, node.deepCopy());
				return node;
			}
			case SHARED_REF: {
				int number = sharedNumber();
				JsonNode node = (JsonNode) read(number, JsonNode.class);
				if (node == null) throw new JsonParseException(this, "an object that didn't come: " + number);
				return sharing ? node : node.deepCopy();
			}
			default:
				throw unknown(tag);
		}
	}

	private JsonNode object() throws IOException {
		RowNode.Names names = readShape();
		JsonNode[] values = new JsonNode[names.names.length];
		for (int i = 0; i < values.length; i++) values[i] = node(tag());
		return new RowNode(names, values);
	}

	// ── what Jackson asks for ────────────────────────────────────────────────────────────────────────────────────────

	/** @return the milliseconds since 1970 of the current token when it is an instant or a day of the format; else null */
	Long millis() {
		if (_currToken != JsonToken.VALUE_STRING || date == 0) return null;
		return date == INSTANT ? integer : Math.multiplyExact(integer, 86_400_000L);
	}

	@Override
	public String getText() {
		if (_currToken == null) return null;
		return switch (_currToken) {
			case VALUE_STRING -> {
				if (text == null) text = date == INSTANT ? JavaTime.instant(integer) : JavaTime.day(integer);
				yield text;
			}
			case FIELD_NAME -> currentName();
			case VALUE_NUMBER_INT -> Long.toString(integer);
			case VALUE_NUMBER_FLOAT -> Double.toString(decimal);
			default -> _currToken.asString();
		};
	}

	@Override
	public String currentName() {
		Frame f = _currToken == JsonToken.START_OBJECT || _currToken == JsonToken.START_ARRAY ? frame.parent : frame;
		return f == null ? null : f.getCurrentName();
	}

	@Override
	@Deprecated
	public String getCurrentName() {
		return currentName();
	}

	@Override
	@Deprecated
	public void overrideCurrentName(String name) {
		// only for the formats that change the names while they are read
	}

	@Override
	public char[] getTextCharacters() {
		String s = getText();
		return s == null ? null : s.toCharArray();
	}

	@Override
	public boolean hasTextCharacters() {
		return false;
	}

	@Override
	public int getTextLength() {
		String s = getText();
		return s == null ? 0 : s.length();
	}

	@Override
	public int getTextOffset() {
		return 0;
	}

	@Override
	public byte[] getBinaryValue(Base64Variant variant) throws IOException {
		if (_currToken != JsonToken.VALUE_STRING) throw new JsonParseException(this, "the value is not a text in base64");
		try {
			return variant.decode(getText());
		} catch (IllegalArgumentException e) {
			throw new JsonParseException(this, "the value is not base64: " + e.getMessage(), e);
		}
	}

	private boolean floating() throws IOException {
		if (_currToken == JsonToken.VALUE_NUMBER_FLOAT) return true;
		if (_currToken == JsonToken.VALUE_NUMBER_INT) return false;
		throw new JsonParseException(this, "the value is not a number: " + _currToken);
	}

	@Override
	public Number getNumberValue() throws IOException {
		if (floating()) return decimal;
		if (integer == (int) integer) return (int) integer;
		return integer;
	}

	@Override
	public NumberType getNumberType() throws IOException {
		if (_currToken != JsonToken.VALUE_NUMBER_FLOAT && _currToken != JsonToken.VALUE_NUMBER_INT) return null;
		return floating() ? NumberType.DOUBLE : integer == (int) integer ? NumberType.INT : NumberType.LONG;
	}

	@Override
	public int getIntValue() throws IOException {
		long n = getLongValue();
		if (n != (int) n) reportOverflowInt();
		return (int) n;
	}

	@Override
	public long getLongValue() throws IOException {
		if (!floating()) return integer;
		if (decimal < Long.MIN_VALUE || decimal > Long.MAX_VALUE) reportOverflowLong();
		return (long) decimal;
	}

	@Override
	public BigInteger getBigIntegerValue() throws IOException {
		return floating() ? BigDecimal.valueOf(decimal).toBigInteger() : BigInteger.valueOf(integer);
	}

	@Override
	public float getFloatValue() throws IOException {
		return (float) getDoubleValue();
	}

	@Override
	public double getDoubleValue() throws IOException {
		return floating() ? decimal : integer;
	}

	@Override
	public BigDecimal getDecimalValue() throws IOException {
		return floating() ? BigDecimal.valueOf(decimal) : BigDecimal.valueOf(integer);
	}

	@Override
	protected void _handleEOF() {
		// the end inside a value is already an error (fill)
	}

	@Override
	public JsonStreamContext getParsingContext() {
		return frame;
	}

	@Override
	@Deprecated
	public JsonLocation getTokenLocation() {
		return JsonLocation.NA;
	}

	@Override
	@Deprecated
	public JsonLocation getCurrentLocation() {
		return JsonLocation.NA;
	}

	@Override
	public ObjectCodec getCodec() {
		return codec;
	}

	@Override
	public void setCodec(ObjectCodec codec) {
		this.codec = codec;
	}

	@Override
	public Version version() {
		return Version.unknownVersion();
	}

	@Override
	public boolean isClosed() {
		return closed;
	}

	/** The body is of who opened it */
	@Override
	public void close() {
		closed = true;
	}
}
