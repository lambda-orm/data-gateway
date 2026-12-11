package tck;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import io.github.lambdaorm.gateway.jpa.adapter.SchemaGeneration;
import jakarta.persistence.Converter;
import jakarta.persistence.Embeddable;
import jakarta.persistence.Entity;
import jakarta.persistence.MappedSuperclass;
import java.io.File;
import java.util.ArrayList;
import java.util.Enumeration;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.jar.JarEntry;
import java.util.jar.JarFile;

/**
 * The relations the classes of the TCK declare (@JoinColumn, @JoinTable, @CollectionTable, JOINED), by table and
 * column, for catalog.py: the DDL of the TCK declares no foreign key for many of them, and a schema of the database
 * would not have them (what someone who reviews the lambdaORM.yaml of a database without foreign keys adds). The schema
 * of the classes of each package is generated as P1b does; its relations to one (those of a one-to-one marked: their
 * inverse is to one too), and its entities of links, are written.
 *
 * <pre>
 * Relations &lt;out.json&gt;
 * </pre>
 */
public final class Relations {
	private Relations() {
	}

	public static void main(String[] args) throws Exception {
		Map<String, List<Class<?>>> byPackage = new LinkedHashMap<>();
		// the jar of the tests, and the common one (the classes of schema30 that many tests share)
		for (String marker : List.of("ee/jakarta/tck/persistence/core/entityManager/Client1.class",
			"ee/jakarta/tck/persistence/common/schema30/Customer.class")) {
			classes(marker, byPackage);
		}
		ObjectMapper json = new ObjectMapper();
		ArrayNode out = json.createArrayNode();
		int failed = 0;
		for (Map.Entry<String, List<Class<?>>> p : byPackage.entrySet()) {
			JsonNode schema;
			try {
				schema = SchemaGeneration.generate(p.getValue(), "default").schema();
			} catch (RuntimeException e) {
				failed++;
				continue;
			}
			Map<String, JsonNode> mapping = new LinkedHashMap<>();
			for (JsonNode m : schema.path("infrastructure").path("mappings").get(0).path("entities")) mapping.put(m.path("name").asText(), m);
			Map<String, JsonNode> entities = new LinkedHashMap<>();
			for (JsonNode e : schema.path("domain").path("entities")) entities.put(e.path("name").asText(), e);
			for (JsonNode e : schema.path("domain").path("entities")) {
				JsonNode m = mapping.get(e.path("name").asText());
				String table = m.path("mapping").asText();
				if (e.path("intermediate").asBoolean(false)) out.addObject().put("table", table).put("intermediate", true);
				for (JsonNode r : e.path("relations")) {
					if ("manyToOne".equals(r.path("type").asText())) continue;
					JsonNode t = mapping.get(r.path("entity").asText());
					if (t == null) continue;
					// the owner of the key only: its to is the primary key of its target (the inverse of a one-to-one isn't)
					if (!keys(r.get("to")).equals(keys(entities.get(r.path("entity").asText()).path("primaryKey")))) continue;
					ObjectNode x = out.addObject();
					x.put("table", table);
					x.set("from", columns(json, m, r.get("from")));
					x.put("targetTable", t.path("mapping").asText());
					x.set("to", columns(json, t, r.get("to")));
					if ("oneToOne".equals(r.path("type").asText())) x.put("oneToOne", true);
				}
			}
		}
		json.writerWithDefaultPrettyPrinter().writeValue(new File(args[0]), out);
		System.out.println(out.size() + " relations of " + byPackage.size() + " packages (" + failed + " not generated)");
	}

	/** The entity classes (and embeddables, mapped superclasses, converters) of the jar of a class, by package */
	private static void classes(String marker, Map<String, List<Class<?>>> byPackage) throws Exception {
		String path = Relations.class.getClassLoader().getResource(marker).getPath();
		String jar = path.substring("file:".length(), path.indexOf("!/"));
		try (JarFile file = new JarFile(new File(java.net.URLDecoder.decode(jar, "UTF-8")))) {
			for (Enumeration<JarEntry> e = file.entries(); e.hasMoreElements();) {
				String name = e.nextElement().getName();
				if (!name.endsWith(".class") || name.contains("$")) continue;
				String cls = name.substring(0, name.length() - ".class".length()).replace('/', '.');
				Class<?> c;
				try {
					c = Class.forName(cls, false, Relations.class.getClassLoader());
				} catch (Throwable t) {
					continue;
				}
				if (c.isAnnotationPresent(Entity.class) || c.isAnnotationPresent(Embeddable.class) || c.isAnnotationPresent(MappedSuperclass.class)
					|| c.isAnnotationPresent(Converter.class)) {
					byPackage.computeIfAbsent(c.getPackageName(), k -> new ArrayList<>()).add(c);
				}
			}
		}
	}

	private static List<String> keys(JsonNode keys) {
		List<String> names = new ArrayList<>();
		if (keys == null || keys.isMissingNode() || keys.isNull()) return names;
		if (keys.isTextual()) names.add(keys.asText());
		else keys.forEach(k -> names.add(k.asText()));
		return names;
	}

	/** The columns of some properties of an entity, by its mapping */
	private static ArrayNode columns(ObjectMapper json, JsonNode mapping, JsonNode keys) {
		List<String> names = new ArrayList<>();
		if (keys.isTextual()) names.add(keys.asText());
		else keys.forEach(k -> names.add(k.asText()));
		ArrayNode out = json.createArrayNode();
		for (String n : names) {
			String column = n;
			for (JsonNode p : mapping.path("properties")) {
				if (p.path("name").asText().equals(n)) column = p.path("mapping").asText();
			}
			out.add(column);
		}
		return out;
	}
}
