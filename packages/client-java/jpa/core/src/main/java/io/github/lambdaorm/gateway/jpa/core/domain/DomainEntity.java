package io.github.lambdaorm.gateway.jpa.core.domain;

import com.fasterxml.jackson.databind.JsonNode;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * An entity of the domain of λORM, as the gateway gives it: its properties, its primary key and its relations. The
 * relation {@code name} of an entity A to an entity B links {@code A[from] == B[to]} (one property each, or several: a
 * composite key); its type {@code manyToOne} is a list of B, the others ({@code oneToMany}, the default, and
 * {@code oneToOne}) one B.
 *
 * @param name the name
 * @param primaryKey the properties of its primary key, in order (empty: none)
 * @param properties its properties by name
 * @param relations its relations by name
 * @param intermediate the link of a many-to-many (a table of two keys): not an entity of JPA
 */
public record DomainEntity(String name, List<String> primaryKey, Map<String, DomainProperty> properties, Map<String, DomainRelation> relations,
	boolean intermediate) {
	/**
	 * A property of an entity of the domain.
	 *
	 * @param name its name
	 * @param type its type in λORM ({@code string}, {@code integer}, {@code decimal}, {@code uuid}…), or null (string)
	 * @param required it can't be null
	 * @param autoIncrement the source generates its value
	 */
	public record DomainProperty(String name, String type, boolean required, boolean autoIncrement) {
	}

	/**
	 * A relation of an entity of the domain.
	 *
	 * @param name its name
	 * @param entity the entity on the other side
	 * @param many a list (manyToOne of λORM) or one entity
	 * @param from the properties of this entity
	 * @param to the properties of the other entity, in the order of {@code from}
	 * @param composite the entities of the other side are parts of this one
	 * @param left {@code join: left} in the schema: a query that navigates it joins it with LEFT JOIN
	 */
	public record DomainRelation(String name, String entity, boolean many, List<String> from, List<String> to, boolean composite, boolean left) {
		/** A relation joined as by default (INNER JOIN) */
		public DomainRelation(String name, String entity, boolean many, List<String> from, List<String> to, boolean composite) {
			this(name, entity, many, from, to, composite, false);
		}
	}

	/**
	 * @param entity an entity of the domain, as the gateway gives it (GET /entities)
	 * @return the entity
	 */
	public static DomainEntity of(JsonNode entity) {
		Map<String, DomainProperty> properties = new LinkedHashMap<>();
		List<String> primaryKey = new ArrayList<>(keys(entity.get("primaryKey")));
		for (JsonNode p : entity.path("properties")) {
			String name = p.path("name").asText();
			String type = p.hasNonNull("type") ? p.get("type").asText() : null;
			properties.put(name, new DomainProperty(name, type, p.path("required").asBoolean(false) || p.path("primaryKey").asBoolean(false),
				p.path("autoIncrement").asBoolean(false)));
			if (p.path("primaryKey").asBoolean(false) && !primaryKey.contains(name)) primaryKey.add(name);
		}
		Map<String, DomainRelation> relations = new LinkedHashMap<>();
		for (JsonNode r : entity.path("relations")) {
			String name = r.path("name").asText();
			List<String> from = keys(r.get("from"));
			List<String> to = keys(r.get("to"));
			// a composite key, as λORM completes it: its pairs in keys (from and to keep only the last one)
			if (r.path("keys").isArray() && !r.path("keys").isEmpty()) {
				from = new ArrayList<>();
				to = new ArrayList<>();
				for (JsonNode k : r.path("keys")) {
					from.add(k.path("from").asText());
					to.add(k.path("to").asText());
				}
			}
			relations.put(name, new DomainRelation(name, r.path("entity").asText(), "manyToOne".equals(r.path("type").asText()), from, to,
				r.path("composite").asBoolean(false), "left".equals(r.path("join").asText())));
		}
		return new DomainEntity(entity.path("name").asText(), List.copyOf(primaryKey), properties, relations,
			entity.path("intermediate").asBoolean(false));
	}

	/** A key of λORM: a text, or a list of them */
	private static List<String> keys(JsonNode key) {
		List<String> keys = new ArrayList<>();
		if (key == null || key.isNull()) return keys;
		if (key.isTextual()) {
			keys.add(key.asText());
		} else if (key.isArray()) {
			key.forEach(k -> keys.add(k.asText()));
		}
		return keys;
	}
}
