package io.github.lambdaorm.gateway;

import com.fasterxml.jackson.core.JsonGenerator;
import com.fasterxml.jackson.core.JsonParser;
import com.fasterxml.jackson.core.JsonToken;
import com.fasterxml.jackson.databind.DeserializationContext;
import com.fasterxml.jackson.databind.SerializerProvider;
import com.fasterxml.jackson.databind.deser.std.StdScalarDeserializer;
import com.fasterxml.jackson.databind.module.SimpleModule;
import com.fasterxml.jackson.databind.ser.std.StdScalarSerializer;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.time.DateTimeException;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.LocalTime;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.time.ZonedDateTime;
import java.time.format.DateTimeFormatter;
import java.util.function.Function;

/**
 * The dates of java.time in the values of the client, without another module of Jackson. The gateway gives a date as
 * {@code 2022-07-30T00:00:00.000Z}, in UTC: a LocalDate is its day and a LocalDateTime its time there.
 */
final class JavaTime extends SimpleModule {
	private static final long serialVersionUID = 1L;

	JavaTime() {
		super("lambdaorm-java-time");
		add(LocalDate.class, m -> LocalDate.ofEpochDay(Math.floorDiv(m, 86_400_000L)), JavaTime::date, LocalDate::toString);
		add(LocalDateTime.class, m -> LocalDateTime.ofEpochSecond(Math.floorDiv(m, 1000L), nanos(m), ZoneOffset.UTC), JavaTime::dateTime,
			DateTimeFormatter.ISO_LOCAL_DATE_TIME::format);
		add(Instant.class, Instant::ofEpochMilli, s -> offset(s).toInstant(), Instant::toString);
		add(OffsetDateTime.class, m -> Instant.ofEpochMilli(m).atOffset(ZoneOffset.UTC), JavaTime::offset, DateTimeFormatter.ISO_OFFSET_DATE_TIME::format);
		add(ZonedDateTime.class, m -> Instant.ofEpochMilli(m).atZone(ZoneOffset.UTC), s -> offset(s).toZonedDateTime(), DateTimeFormatter.ISO_OFFSET_DATE_TIME::format);
		add(LocalTime.class, m -> LocalTime.ofNanoOfDay(Math.floorMod(m, 86_400_000L) * 1_000_000L), LocalTime::parse, DateTimeFormatter.ISO_LOCAL_TIME::format);
	}

	private static int nanos(long millis) {
		return (int) Math.floorMod(millis, 1000L) * 1_000_000;
	}

	private static LocalDate date(String text) {
		return LocalDate.parse(text.length() > 10 && text.charAt(10) == 'T' ? text.substring(0, 10) : text);
	}

	private static LocalDateTime dateTime(String text) {
		if (text.length() == 10) return LocalDate.parse(text).atStartOfDay();
		return hasOffset(text) ? offset(text).withOffsetSameInstant(ZoneOffset.UTC).toLocalDateTime() : LocalDateTime.parse(text);
	}

	private static OffsetDateTime offset(String text) {
		if (text.length() == 10) return LocalDate.parse(text).atStartOfDay().atOffset(ZoneOffset.UTC);
		return hasOffset(text) ? OffsetDateTime.parse(text) : LocalDateTime.parse(text).atOffset(ZoneOffset.UTC);
	}

	private static boolean hasOffset(String text) {
		return text.endsWith("Z") || text.lastIndexOf('+') > 10 || text.lastIndexOf('-') > 10;
	}

	private <T> void add(Class<T> type, Function<Long, T> ofMillis, Function<String, T> ofText, Function<T, String> toText) {
		addDeserializer(type, new StdScalarDeserializer<T>(type) {
			private static final long serialVersionUID = 1L;

			@Override
			@SuppressWarnings("unchecked")
			public T deserialize(JsonParser parser, DeserializationContext context) throws IOException {
				Long millis = parser instanceof RowsParser rows ? rows.millis() : null;
				if (millis != null) return ofMillis.apply(millis);
				if (parser.currentToken() != JsonToken.VALUE_STRING) return (T) context.handleUnexpectedToken(type, parser);
				String text = parser.getText().trim();
				if (text.isEmpty()) return null;
				try {
					return ofText.apply(text);
				} catch (DateTimeException e) {
					return (T) context.handleWeirdStringValue(type, text, "it is not a date or a time: %s", e.getMessage());
				}
			}
		});
		addSerializer(type, new StdScalarSerializer<T>(type) {
			private static final long serialVersionUID = 1L;

			@Override
			public void serialize(T value, JsonGenerator generator, SerializerProvider provider) throws IOException {
				generator.writeString(toText.apply(value));
			}
		});
	}

	// ── the texts of the JSON of the gateway ─────────────────────────────────────────────────────────────────────────

	/** {@code 2022-07-30T10:15:54.000Z} */
	static String instant(long millis) {
		long day = Math.floorDiv(millis, 86_400_000L);
		LocalDate date = LocalDate.ofEpochDay(day);
		if (date.getYear() < 0 || date.getYear() > 9999) return day(day) + "T" + instant(millis - day * 86_400_000L).substring(11);
		int time = (int) (millis - day * 86_400_000L);
		byte[] b = new byte[24];
		date(b, date);
		b[10] = 'T';
		digits(b, 11, time / 3_600_000, 2);
		b[13] = ':';
		digits(b, 14, time / 60_000 % 60, 2);
		b[16] = ':';
		digits(b, 17, time / 1000 % 60, 2);
		b[19] = '.';
		digits(b, 20, time % 1000, 3);
		b[23] = 'Z';
		return new String(b, StandardCharsets.ISO_8859_1);
	}

	/** {@code 2022-07-30} */
	static String day(long epochDay) {
		LocalDate date = LocalDate.ofEpochDay(epochDay);
		if (date.getYear() < 0 || date.getYear() > 9999) return date.toString();
		byte[] b = new byte[10];
		date(b, date);
		return new String(b, StandardCharsets.ISO_8859_1);
	}

	private static void date(byte[] b, LocalDate date) {
		digits(b, 0, date.getYear(), 4);
		b[4] = '-';
		digits(b, 5, date.getMonthValue(), 2);
		b[7] = '-';
		digits(b, 8, date.getDayOfMonth(), 2);
	}

	private static void digits(byte[] b, int at, int n, int count) {
		for (int i = at + count - 1; i >= at; i--) {
			b[i] = (byte) ('0' + n % 10);
			n /= 10;
		}
	}
}
