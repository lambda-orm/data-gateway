package io.github.lambdaorm.gateway.jpa.core.domain;

import com.fasterxml.jackson.databind.JsonNode;
import java.util.LinkedHashMap;
import java.util.Map;

/**
 * An entity of the domain of λORM, as the gateway gives it: its properties, its primary key and its relations. The
 * relation {@code name} of an entity A to an entity B links {@code A[from] == B[to]}; its type {@code manyToOne} is a
 * list of B, the others ({@code oneToMany}, the default, and {@code oneToOne}) one B.
 *
 * @param name the name
 * @param primaryKey the property of its primary key, or null (none, or composite)
 * @param properties its properties by name: true when the source generates its value (autoIncrement)
 * @param relations its relations by name
 */
public record DomainEntity(String name, String primaryKey, Map<String, Boolean> properties, Map<String, DomainRelation> relations) {

	/**
	 * A relation of an entity of the domain.
	 *
	 * @param name its name
	 * @param entity the entity on the other side
	 * @param many a list (manyToOne of λORM) or one entity
	 * @param from the property of this entity (null: a composite key)
	 * @param to the property of the other entity (null: a composite key)
	 */
	public record DomainRelation(String name, String entity, boolean many, String from, String to) {
	}

	/**
	 * @param entity an entity of the domain, as the gateway gives it (GET /entities)
	 * @return the entity
	 */
	public static DomainEntity of(JsonNode entity) {
		Map<String, Boolean> properties = new LinkedHashMap<>();
		String primaryKey = single(entity.get("primaryKey"));
		for (JsonNode p : entity.path("properties")) {
			String name = p.path("name").asText();
			properties.put(name, p.path("autoIncrement").asBoolean(false));
			if (primaryKey == null && p.path("primaryKey").asBoolean(false)) primaryKey = name;
		}
		Map<String, DomainRelation> relations = new LinkedHashMap<>();
		for (JsonNode r : entity.path("relations")) {
			String name = r.path("name").asText();
			relations.put(name, new DomainRelation(name, r.path("entity").asText(), "manyToOne".equals(r.path("type").asText()),
				single(r.get("from")), single(r.get("to"))));
		}
		return new DomainEntity(entity.path("name").asText(), primaryKey, properties, relations);
	}

	/** A key of λORM: a text, or a list of one text; a composite key is null */
	private static String single(JsonNode key) {
		if (key == null) return null;
		if (key.isTextual()) return key.asText();
		if (key.isArray() && key.size() == 1) return key.get(0).asText();
		return null;
	}
}
