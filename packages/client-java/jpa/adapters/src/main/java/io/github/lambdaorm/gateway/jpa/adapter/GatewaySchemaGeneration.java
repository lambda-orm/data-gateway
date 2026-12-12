package io.github.lambdaorm.gateway.jpa.adapter;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import io.github.lambdaorm.gateway.AdminClient;
import io.github.lambdaorm.gateway.GatewayException;
import io.github.lambdaorm.gateway.jpa.core.application.SchemaGenerator;
import io.github.lambdaorm.gateway.jpa.core.domain.PersistenceError;
import java.io.IOException;
import java.io.Writer;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.Collection;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * The schema generation of Jakarta Persistence (P1c, G10 of the analysis): with {@code
 * jakarta.persistence.schema-generation.database.action} or {@code scripts.action} other than {@code none}, the domain
 * and the mapping of the classes of the unit, from their annotations (P1b), go to the gateway by its command {@code
 * generate} (management, {@code lambdaorm.gateway.admin.url} and its credential), with the stage and the view of the
 * unit: the gateway puts the entities in its domain and their mappings in the mapping of each source of the stage, and
 * applies their DDL (create, drop, drop-and-create), or only gives its SQL for the scripts. Only the owner role of the
 * schema may (the gateway says so). Without those properties nothing of this runs.
 */
public final class GatewaySchemaGeneration {
	/** none, create, drop, drop-and-create: on the databases of the stage */
	public static final String DATABASE_ACTION = "jakarta.persistence.schema-generation.database.action";
	/** none, create, drop, drop-and-create: the SQL written to the targets */
	public static final String SCRIPTS_ACTION = "jakarta.persistence.schema-generation.scripts.action";
	/** metadata (the annotations) only: a script is SQL of the client, which the gateway doesn't run */
	public static final String CREATE_SOURCE = "jakarta.persistence.schema-generation.create-source";
	public static final String DROP_SOURCE = "jakarta.persistence.schema-generation.drop-source";
	public static final String CREATE_SCRIPT_SOURCE = "jakarta.persistence.schema-generation.create-script-source";
	public static final String DROP_SCRIPT_SOURCE = "jakarta.persistence.schema-generation.drop-script-source";
	public static final String SQL_LOAD_SCRIPT_SOURCE = "jakarta.persistence.sql-load-script-source";
	/** where the SQL of the scripts goes: a file (a path or a URI) or a Writer */
	public static final String CREATE_TARGET = "jakarta.persistence.schema-generation.scripts.create-target";
	public static final String DROP_TARGET = "jakarta.persistence.schema-generation.scripts.drop-target";
	/** the management port of the gateway: http(s)://host:port[/basePath] */
	public static final String ADMIN_URL = "lambdaorm.gateway.admin.url";
	/** its credential: an API key, a token, or a user and its password */
	public static final String ADMIN_API_KEY = "lambdaorm.gateway.admin.apiKey";
	public static final String ADMIN_TOKEN = "lambdaorm.gateway.admin.token";
	public static final String ADMIN_USER = "lambdaorm.gateway.admin.user";
	public static final String ADMIN_PASSWORD = "lambdaorm.gateway.admin.password";
	/**
	 * whether the scripts keep {@code IF NOT EXISTS} of the DDL of λORM ({@code CREATE TABLE IF NOT EXISTS …}); default
	 * true, as λORM writes it; false: a script to create from scratch, {@code CREATE TABLE …}. What runs on the databases
	 * doesn't change.
	 */
	public static final String SCRIPTS_IF_NOT_EXISTS = "lambdaorm.gateway.scripts.ifNotExists";
	/** the route of the schema in the gateway (default: the path of {@code lambdaorm.gateway.url}) */
	public static final String ADMIN_SCHEMA = "lambdaorm.gateway.admin.schema";

	private static final List<String> ACTIONS = List.of("none", "create", "drop", "drop-and-create");

	private GatewaySchemaGeneration() {
	}

	private static String action(Map<String, ?> properties, String key) {
		Object value = properties.get(key);
		String action = value == null ? "none" : value.toString().trim().toLowerCase(java.util.Locale.ROOT);
		if (!ACTIONS.contains(action)) throw error(key + " is one of " + String.join(", ", ACTIONS) + ", not " + value);
		return action;
	}

	private static PersistenceError error(String message) {
		return new PersistenceError(PersistenceError.Kind.MODEL, "the schema generation: " + message);
	}

	/**
	 * @param properties the properties of the unit
	 * @return whether the unit asks for the schema generation (database.action or scripts.action other than none)
	 */
	public static boolean requested(Map<String, ?> properties) {
		return !"none".equals(action(properties, DATABASE_ACTION)) || !"none".equals(action(properties, SCRIPTS_ACTION));
	}

	/**
	 * Runs the schema generation the unit asks for; nothing when it asks for none.
	 *
	 * @param properties the properties of the unit
	 * @param classes its classes
	 */
	public static void run(Map<String, ?> properties, Collection<Class<?>> classes) {
		if (!requested(properties)) return;
		String database = action(properties, DATABASE_ACTION);
		String scripts = action(properties, SCRIPTS_ACTION);
		for (String key : List.of(CREATE_SOURCE, DROP_SOURCE)) {
			Object source = properties.get(key);
			if (source != null && !"metadata".equalsIgnoreCase(source.toString().trim()))
				throw error(key + " is metadata (the annotations): a script is SQL of the client, which the gateway doesn't run");
		}
		for (String key : List.of(CREATE_SCRIPT_SOURCE, DROP_SCRIPT_SOURCE, SQL_LOAD_SCRIPT_SOURCE)) {
			if (properties.get(key) != null) throw error(key + " is SQL of the client, which the gateway doesn't run");
		}
		Object url = properties.get(ADMIN_URL);
		if (url == null || url.toString().isBlank())
			throw error("it writes the schema of the gateway by its management port: the unit has no " + ADMIN_URL);
		AdminClient.Credential credential = credential(properties);
		String schema = schemaOf(properties);
		// with the orm.xml of the unit, when it has one (P12)
		OrmXml xml = properties.get(Bootstrap.ORM_XML) instanceof OrmXml x ? x : null;
		SchemaGenerator.Generated generated = SchemaGeneration.generate(classes, "default", xml);
		Map<String, Object> request = new LinkedHashMap<>();
		Object stage = properties.get(Bootstrap.STAGE);
		Object view = properties.get(Bootstrap.VIEW);
		if (stage != null) request.put("stage", stage.toString());
		if (view != null) request.put("view", view.toString());
		Map<String, Object> body = new LinkedHashMap<>();
		body.put("entities", generated.schema().path("domain").path("entities"));
		body.put("mappings", generated.schema().path("infrastructure").path("mappings").path(0).path("entities"));
		request.put("schema", body);
		request.put("action", database);
		AdminClient admin = new AdminClient(url.toString());
		try {
			admin.login(credential);
			ObjectNode preview = admin.preview(schema, "generate", request);
			if (!"none".equals(scripts)) {
				boolean ifNotExists = !"false".equalsIgnoreCase(String.valueOf(properties.get(SCRIPTS_IF_NOT_EXISTS)).trim());
				if (scripts.equals("drop") || scripts.equals("drop-and-create"))
					write(properties.get(DROP_TARGET), DROP_TARGET, preview.path("drop"), ifNotExists);
				if (scripts.equals("create") || scripts.equals("drop-and-create"))
					write(properties.get(CREATE_TARGET), CREATE_TARGET, preview.path("create"), ifNotExists);
			}
			if (!"none".equals(database)) {
				AdminClient.Job job = admin.run(schema, "generate", Map.of("previewId", preview.path("previewId").asText()));
				if (job.running()) job = admin.waitJob(schema, job.id());
				if ("failed".equals(job.status()))
					throw error("the gateway: " + (job.error() == null ? "generate failed" : job.error().message()));
			}
		} catch (GatewayException e) {
			throw new PersistenceError(PersistenceError.Kind.MODEL, "the schema generation, the gateway: " + e.getMessage(), 0, e);
		} finally {
			try {
				admin.logout();
			} catch (RuntimeException ignored) {
				// the session ends anyway
			}
		}
	}

	/**
	 * The schema generation of a unit of the META-INF/persistence.xml of the class path ({@code
	 * Persistence.generateSchema}).
	 *
	 * @param unit the name of the unit
	 * @param given the properties given (they win over those of the unit)
	 * @return whether the unit asked for it (and it ran)
	 */
	public static boolean forUnit(String unit, Map<?, ?> given) {
		ClassLoader loader = Thread.currentThread().getContextClassLoader();
		if (loader == null) loader = GatewaySchemaGeneration.class.getClassLoader();
		PersistenceXml.Unit u = PersistenceXml.find(unit, loader);
		if (u == null) return false;
		Map<String, Object> all = new LinkedHashMap<>();
		u.properties().forEach((k, v) -> all.put(k, v instanceof String text ? Bootstrap.expand(text) : v));
		Map<String, Object> asked = new LinkedHashMap<>();
		Bootstrap.putAll(asked, given);
		asked.forEach((k, v) -> all.put(k, v instanceof String text ? Bootstrap.expand(text) : v));
		if (!requested(all)) return false;
		run(all, Bootstrap.load(u.classes(), loader));
		return true;
	}

	private static AdminClient.Credential credential(Map<String, ?> properties) {
		if (properties.get(ADMIN_API_KEY) != null) return AdminClient.apiKey(properties.get(ADMIN_API_KEY).toString());
		if (properties.get(ADMIN_TOKEN) != null) return AdminClient.bearer(properties.get(ADMIN_TOKEN).toString());
		if (properties.get(ADMIN_USER) != null)
			return AdminClient.basic(properties.get(ADMIN_USER).toString(), String.valueOf(properties.get(ADMIN_PASSWORD)));
		throw error("the unit has no credential of management (" + ADMIN_API_KEY + ", " + ADMIN_TOKEN + " or " + ADMIN_USER + ")");
	}

	/** the route of the schema: the property, else the path of the URL of the data (http://host:port/tck → tck) */
	static String schemaOf(Map<String, ?> properties) {
		Object given = properties.get(ADMIN_SCHEMA);
		if (given != null && !given.toString().isBlank()) return given.toString();
		Object url = properties.get(Bootstrap.URL);
		if (url == null) return "";
		String path = URI.create(url.toString()).getPath();
		return path == null ? "" : path.replaceAll("^/+|/+$", "");
	}

	/**
	 * A sentence of the DDL as the script writes it: without {@code IF NOT EXISTS} after {@code CREATE TABLE} or {@code
	 * CREATE [UNIQUE] INDEX} when the unit asks so ({@link #SCRIPTS_IF_NOT_EXISTS} false)
	 */
	static String script(String sentence, boolean ifNotExists) {
		if (ifNotExists) return sentence;
		return sentence.replaceFirst("(?i)^(\\s*CREATE\\s+(?:UNIQUE\\s+)?(?:TABLE|INDEX))\\s+IF\\s+NOT\\s+EXISTS\\b", "$1");
	}

	/** the sentences of a preview ([{ source, entity, sentence }]) as SQL, one by line, to a file or a Writer */
	private static void write(Object target, String key, JsonNode sentences, boolean ifNotExists) {
		if (target == null) throw error("the scripts need " + key);
		List<String> lines = new ArrayList<>();
		for (JsonNode s : sentences) lines.add(script(s.path("sentence").asText(), ifNotExists) + ";");
		String text = String.join(System.lineSeparator(), lines) + (lines.isEmpty() ? "" : System.lineSeparator());
		try {
			if (target instanceof Writer writer) {
				writer.write(text);
				writer.flush();
				return;
			}
			String name = target.toString();
			Path file = name.startsWith("file:") ? Path.of(URI.create(name)) : Path.of(name);
			if (file.getParent() != null) Files.createDirectories(file.getParent());
			Files.writeString(file, text, StandardCharsets.UTF_8);
		} catch (IOException | IllegalArgumentException e) {
			throw new PersistenceError(PersistenceError.Kind.MODEL, "the schema generation: the script can't be written to " + target + ": " + e.getMessage(), 0, e);
		}
	}
}
