package io.github.lambdaorm.gateway.jpa.core.domain;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;

import com.fasterxml.jackson.databind.JsonNode;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.List;
import org.junit.jupiter.api.Test;

/** The values converted without Jackson are the ones Jackson gives */
class ValuesTest {
	@Test
	void theSameJsonAsJackson() {
		for (Object value : List.of("", "ñandú", 0, -7, Integer.MAX_VALUE, 5L, Long.MIN_VALUE, 1.5, 3.0, 1e300, true, false, LocalDate.of(1996, 3, 13),
			LocalDate.of(-5, 1, 1), LocalDate.of(12345, 1, 1), new BigDecimal("1.50"), (short) 3, 1.5f)) {
			JsonNode expected = Values.MAPPER.valueToTree(value);
			assertEquals(expected, Values.toJson(value, false), value.toString());
			assertEquals(expected.getClass(), Values.toJson(value, false).getClass(), value.toString());
		}
	}

	@Test
	void theSameValuesAsJackson() throws Exception {
		List<Class<?>> types = List.of(String.class, Integer.class, int.class, Long.class, long.class, Double.class, double.class, Float.class, Short.class,
			BigDecimal.class, Boolean.class, boolean.class, LocalDate.class, LocalDateTime.class, java.time.Instant.class, Object.class);
		for (String json : List.of("0", "-7", "2147483648", "1.5", "0.1", "1e300", "true", "\"\"", "\"x\"", "\"7\"", "\"1996-03-13\"", "\"1996-02-29\"",
			"\"1997-02-29\"", "\"1996-02-31\"", "\"1996-13-01\"", "\"1996-03-13T00:00:00.000Z\"", "\"1996-03-31T10:15:54.123Z\"", "\"1996-03-13T24:00:00.000Z\"",
			"\"1996-03-13T10:15:54\"", "\"1996/03/13\"", "\"1996-03-1x\"", "\"+996-03-13\"")) {
			JsonNode node = Values.MAPPER.readTree(json);
			for (Class<?> type : types) {
				Object expected;
				try {
					expected = Values.MAPPER.treeToValue(node, type);
				} catch (Exception e) {
					assertThrows(PersistenceError.class, () -> Values.fromJson(node, type), json + " as " + type);
					continue;
				}
				assertEquals(expected, Values.fromJson(node, type), json + " as " + type);
			}
		}
	}
}
