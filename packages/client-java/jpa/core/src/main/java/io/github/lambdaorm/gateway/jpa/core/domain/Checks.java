package io.github.lambdaorm.gateway.jpa.core.domain;

import java.lang.reflect.Method;
import java.lang.reflect.Modifier;
import java.math.BigDecimal;
import java.math.BigInteger;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * The checks of the entity classes at the start (§3.4 of the analysis) that are not errors of the model but warnings
 * (level 1: rules of JPA that don't break the provider; level 2: types and nullability against the domain of λORM).
 */
final class Checks {
	private Checks() {
	}

	/** The Java types each type of λORM takes (after a converter): a property without a type is a string */
	private static final Map<String, Set<Class<?>>> TYPES = Map.ofEntries(
		Map.entry("string", Set.of(String.class, Character.class, char.class, java.util.UUID.class)),
		Map.entry("text", Set.of(String.class)),
		Map.entry("integer", Set.of(Integer.class, int.class, Long.class, long.class, Short.class, short.class, Byte.class, byte.class, BigInteger.class)),
		Map.entry("decimal", Set.of(BigDecimal.class, Double.class, double.class, Float.class, float.class)),
		Map.entry("number", Set.of(BigDecimal.class, Double.class, double.class, Float.class, float.class)),
		Map.entry("boolean", Set.of(Boolean.class, boolean.class)),
		Map.entry("date", Set.of(java.time.LocalDate.class, java.sql.Date.class, java.util.Date.class)),
		Map.entry("time", Set.of(java.time.LocalTime.class, java.sql.Time.class)),
		Map.entry("dateTime", Set.of(java.time.LocalDateTime.class, java.time.Instant.class, java.time.OffsetDateTime.class, java.time.ZonedDateTime.class,
			java.sql.Timestamp.class, java.util.Date.class)),
		Map.entry("uuid", Set.of(java.util.UUID.class, String.class)),
		Map.entry("buffer", Set.of(byte[].class)));

	/**
	 * @param lambdaType the type of a property in λORM, or null (string)
	 * @param value how a field is the property
	 * @return the field can be the property: its type (after its converter; an enum by its name a string, by its ordinal
	 *     an integer) is one of those of the type of λORM (json takes any)
	 */
	static boolean compatible(String lambdaType, ValueType value) {
		String t = lambdaType == null ? "string" : lambdaType;
		if (t.equals("json")) return true;
		Class<?> java = value.converter() != null ? value.converter().sourceType() : value.type();
		if (java.isEnum()) return value.ordinal() ? t.equals("integer") : t.equals("string") || t.equals("text");
		Set<Class<?>> types = TYPES.get(t);
		// a type of λORM not known here: nothing to say
		return types == null || types.contains(java);
	}

	/** The warnings of the class of an entity: rules of JPA that don't break this provider (it has no proxies) */
	static void rules(EntityType type, java.lang.reflect.Constructor<?> constructor, List<String> warnings) {
		Class<?> c = type.type();
		String where = c.getName();
		if (Modifier.isFinal(c.getModifiers())) warnings.add(where + " is final (JPA asks for it not to be; this provider has no proxies)");
		for (Method m : c.getDeclaredMethods()) {
			if (Modifier.isFinal(m.getModifiers()) && Modifier.isPublic(m.getModifiers()) && !Modifier.isStatic(m.getModifiers())) {
				warnings.add(where + "." + m.getName() + "() is final (JPA asks for it not to be; this provider has no proxies)");
			}
		}
		if (constructor != null && !Modifier.isPublic(constructor.getModifiers()) && !Modifier.isProtected(constructor.getModifiers())) {
			warnings.add(where + ": its constructor without arguments is not public nor protected (JPA asks for one of them)");
		}
		Class<?> idType = type.idType();
		if (type.shape() != EntityType.IdShape.SIMPLE && !idType.isRecord() && (!declares(idType, "equals", Object.class) || !declares(idType, "hashCode"))) {
			warnings.add(where + ": the class of its id " + idType.getSimpleName() + " has no equals and hashCode of its own (JPA asks for them)");
		}
	}

	private static boolean declares(Class<?> type, String name, Class<?>... parameters) {
		for (Class<?> c = type; c != null && c != Object.class; c = c.getSuperclass()) {
			try {
				c.getDeclaredMethod(name, parameters);
				return true;
			} catch (NoSuchMethodException e) {
				// its superclass
			}
		}
		return false;
	}
}
