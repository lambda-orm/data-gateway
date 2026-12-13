package io.github.lambdaorm.gateway.jpa.core.application;

import com.fasterxml.jackson.databind.JsonNode;
import io.github.lambdaorm.gateway.jpa.core.domain.EntityType;
import io.github.lambdaorm.gateway.jpa.core.domain.Relation;
import io.github.lambdaorm.gateway.jpa.core.domain.ValueType;
import java.util.List;
import java.util.Set;

/**
 * A statement of JPQL translated to λORM (§5.1 of the analysis): the parts of the query (the session puts them
 * together with the include of its view and the page of each run), its variables (the literals, and those the
 * parameters give), and the shape of its result. The same for the same text: the factory keeps them (an LRU).
 *
 * @param kind what it gives
 * @param root the entity of FROM
 * @param statement for UPDATE and DELETE: the query of λORM, whole; else null
 * @param filter the condition of the query of λORM (of {@code p}), or null
 * @param sort its order ({@code [p.a, desc(p.b)]}), or null
 * @param map for SCALARS: what each row has ({@code {c0: …, c1: …}}); else null
 * @param having for SCALARS: the condition of the groups, or null
 * @param fetched the relations of the JOIN FETCH: read with the entities, with the EAGER ones
 * @param bindings the variables of the query: the literals and the parameters
 * @param columns for SCALARS: each value of a row
 * @param constructor for SCALARS: the class of {@code NEW}, or null
 * @param distinct SELECT DISTINCT: the entities (or rows) once
 * @param parameters the parameters of the statement: their names (or positions, as texts)
 */
public record QueryPlan(Kind kind, EntityType root, String statement, String filter, String sort, String map, String having,
	Set<Relation> fetched, List<Binding> bindings, List<Column> columns, String constructor, boolean distinct, Set<String> parameters) {
	/** What a statement gives */
	public enum Kind {
		/** entities of the root, managed */
		ENTITIES,
		/** values: one, an Object[], or an instance of a class (NEW) per row */
		SCALARS,
		/** an UPDATE: the rows it wrote */
		UPDATE,
		/** a DELETE: the rows it deleted */
		DELETE
	}

	/**
	 * A variable of the query of λORM: a literal (its value), a parameter, or a part of the key of an entity a
	 * parameter gives (compared with a relation or a variable of an entity).
	 *
	 * @param variable its name in the query
	 * @param value for a literal: its value; else null
	 * @param parameter for a parameter: its name (or its position, as a text); else null
	 * @param type how the value is the value of a property (the attribute it is compared with), or null
	 * @param entity for a part of the key of an entity: its type; else null
	 * @param property for a part of the key of an entity: the property of the key
	 * @param many the parameter is a collection (IN :list)
	 */
	public record Binding(String variable, JsonNode value, String parameter, ValueType type, EntityType entity, String property, boolean many) {
	}

	/**
	 * @param parameter a parameter of the query: its name, or its position
	 * @return its type, the one of what it is compared with: an entity class, the class of a field (boxed); Object when
	 *     the query doesn't say
	 */
	public Class<?> parameterType(String parameter) {
		for (Binding b : bindings) {
			if (!parameter.equals(b.parameter()) || b.many()) continue;
			if (b.entity() != null) return b.entity().type();
			if (b.type() != null) return io.github.lambdaorm.gateway.jpa.core.domain.Values.boxed(b.type().type());
		}
		return Object.class;
	}

	/**
	 * @param parameter a parameter of the query
	 * @param value a value for it
	 * @return the value may be its value: of its type, a number for a number, a date or time for one, a text or a
	 *     number for an enum (JPA: an IllegalArgumentException when it is not)
	 */
	public boolean accepts(String parameter, Object value) {
		if (value == null) return true;
		for (Binding b : bindings) {
			if (!parameter.equals(b.parameter()) || b.many() || b.entity() != null || b.type() == null) continue;
			if (b.type().converter() != null) continue;
			Class<?> k = io.github.lambdaorm.gateway.jpa.core.domain.Values.boxed(b.type().type());
			if (k.isInstance(value) || k == Object.class) continue;
			if (Number.class.isAssignableFrom(k) && value instanceof Number) continue;
			if (k.isEnum() && (value instanceof CharSequence || value instanceof Number)) continue;
			if (k == Character.class && value instanceof CharSequence c && c.length() == 1) continue;
			if (temporal(k) && temporal(value.getClass())) continue;
			if ((k == byte[].class || k == Byte[].class || k == char[].class || k == Character[].class) && (value.getClass().isArray() || value instanceof CharSequence)) continue;
			return false;
		}
		return true;
	}

	private static boolean temporal(Class<?> type) {
		return java.util.Date.class.isAssignableFrom(type) || java.util.Calendar.class.isAssignableFrom(type)
			|| java.time.temporal.Temporal.class.isAssignableFrom(type);
	}

	/**
	 * A value of a row of SCALARS.
	 *
	 * @param key its key in the row of λORM
	 * @param type how it is read: the attribute it is, or null
	 * @param java the class it is read as when it is not an attribute (Long for COUNT, Double for AVG…), or null (as
	 *     JSON gives it)
	 * @param entity the entity it is (a variable of a joined entity), or null
	 * @param alias its alias in the statement ({@code AS n}), or null
	 */
	public record Column(String key, ValueType type, Class<?> java, EntityType entity, String alias) {
	}
}
