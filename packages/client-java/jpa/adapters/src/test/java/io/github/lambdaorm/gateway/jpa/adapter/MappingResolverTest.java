package io.github.lambdaorm.gateway.jpa.adapter;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import io.github.lambdaorm.gateway.jpa.core.application.MappingResolver;
import io.github.lambdaorm.gateway.jpa.core.domain.DomainEntity;
import io.github.lambdaorm.gateway.jpa.core.domain.EntityDescriptor;
import io.github.lambdaorm.gateway.jpa.core.domain.EntityMapping;
import io.github.lambdaorm.gateway.jpa.core.domain.EntityModel;
import io.github.lambdaorm.gateway.jpa.core.domain.PersistenceError;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;

/**
 * The association by the mapping (P1a): the classes of {@link SchemaGenerationTest} on a schema of the same tables and
 * columns where every name of λORM is another one (an entity, a property, a relation), as another lambdaORM.yaml of the
 * same database (one of dgw introspect) has them.
 */
class MappingResolverTest {
	private static final List<Class<?>> CLASSES = SchemaGenerationTest.CLASSES;

	private static List<EntityDescriptor> descriptors() {
		JakartaAnnotations annotations = new JakartaAnnotations(CLASSES);
		List<EntityDescriptor> list = new ArrayList<>();
		for (Class<?> c : CLASSES) {
			EntityDescriptor d = annotations.describe(c);
			if (d != null) list.add(d);
		}
		return list;
	}

	@Test
	void theClassesAreAssociatedByTheirTablesAndColumns() {
		ObjectNode schema = renamed(SchemaGeneration.generate(CLASSES, "default").schema());
		List<DomainEntity> domain = SchemaGenerationTest.domain(schema);
		List<EntityDescriptor> descriptors = descriptors();
		// by its names it is not the domain
		assertThrows(PersistenceError.class, () -> EntityModel.of(descriptors, domain));
		assertTrue(MappingResolver.needed(descriptors, domain));
		List<EntityDescriptor> resolved = MappingResolver.resolve(descriptors, domain, mappings(schema));
		EntityModel model = EntityModel.of(resolved, domain);
		assertEquals("DbCountry", model.get(SchemaGenerationTest.Country.class).name());
		assertEquals("DbState", model.get(SchemaGenerationTest.State.class).name());
		assertTrue(model.get(SchemaGenerationTest.Customer.class).attributes().stream().anyMatch(a -> a.name().equals("addressCityX")));
		assertTrue(model.get(SchemaGenerationTest.State.class).relations().stream().anyMatch(r -> r.name().equals("countryRel")));
	}

	@Test
	void classesOfTheDomainStayAssociatedByTheirNames() {
		// the schema generated from the classes: their names, no mapping needed
		ObjectNode schema = SchemaGeneration.generate(CLASSES, "default").schema();
		List<DomainEntity> domain = SchemaGenerationTest.domain(schema);
		List<EntityDescriptor> descriptors = descriptors();
		// the classes of @Table need it (their table is not their name), and it keeps their names
		assertTrue(MappingResolver.needed(descriptors, domain));
		EntityModel model = EntityModel.of(MappingResolver.resolve(descriptors, domain, mappings(schema)), domain);
		assertEquals("Country", model.get(SchemaGenerationTest.Country.class).name());
		assertFalse(model.entities().isEmpty());
	}

	/** Every name of λORM another one: entities Db…, properties …X, relations …Rel; the same tables and columns */
	static ObjectNode renamed(ObjectNode schema) {
		ObjectNode out = schema.deepCopy();
		Map<String, String> entities = new LinkedHashMap<>();
		for (JsonNode e : out.path("domain").path("entities")) entities.put(e.path("name").asText(), "Db" + e.path("name").asText());
		for (JsonNode node : out.path("domain").path("entities")) {
			ObjectNode e = (ObjectNode) node;
			e.put("name", entities.get(e.path("name").asText()));
			for (JsonNode p : e.path("properties")) ((ObjectNode) p).put("name", p.path("name").asText() + "X");
			for (String key : List.of("primaryKey", "uniqueKey")) {
				if (e.has(key)) e.set(key, x((ArrayNode) e.get(key)));
			}
			for (JsonNode node2 : e.path("relations")) {
				ObjectNode r = (ObjectNode) node2;
				r.put("name", r.path("name").asText() + "Rel");
				r.put("entity", entities.get(r.path("entity").asText()));
				r.set("from", x(r.get("from")));
				r.set("to", x(r.get("to")));
				if (r.has("target")) r.put("target", r.path("target").asText() + "Rel");
			}
		}
		for (JsonNode node : out.path("infrastructure").path("mappings").get(0).path("entities")) {
			ObjectNode e = (ObjectNode) node;
			e.put("name", entities.get(e.path("name").asText()));
			for (JsonNode p : e.path("properties")) ((ObjectNode) p).put("name", p.path("name").asText() + "X");
		}
		return out;
	}

	private static JsonNode x(JsonNode keys) {
		if (keys.isTextual()) return com.fasterxml.jackson.databind.node.TextNode.valueOf(keys.asText() + "X");
		ArrayNode a = com.fasterxml.jackson.databind.node.JsonNodeFactory.instance.arrayNode();
		keys.forEach(k -> a.add(k.asText() + "X"));
		return a;
	}

	/** The mapping of each entity, as the gateway gives it */
	static Map<String, EntityMapping> mappings(ObjectNode schema) {
		Map<String, EntityMapping> out = new LinkedHashMap<>();
		for (JsonNode e : schema.path("infrastructure").path("mappings").get(0).path("entities")) {
			Map<String, String> columns = new LinkedHashMap<>();
			for (JsonNode p : e.path("properties")) columns.put(p.path("name").asText(), p.path("mapping").asText());
			out.put(e.path("name").asText(), new EntityMapping(e.path("name").asText(), e.path("mapping").asText(), columns));
		}
		return out;
	}
}
