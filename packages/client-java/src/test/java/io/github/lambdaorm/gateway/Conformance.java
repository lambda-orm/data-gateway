package io.github.lambdaorm.gateway;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.NullNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.fasterxml.jackson.databind.node.TextNode;
import io.github.lambdaorm.gateway.Models.GatewayEvent;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Base64;
import java.util.Iterator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.stream.Stream;
import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;

/**
 * The conformance suite (packages/conformance) with the Java client: every case on the five transports, through the
 * public API of the client, and the subscriptions on ws. {@code scripts/mvn.sh test-compile exec:java@conformance}
 * with the environment of the suite up (packages/conformance/README.md); {@code -Dexec.args="--transport http,ws --case <text>"}.
 */
public final class Conformance {
	private static final String SCHEMA = "northwind";
	private static final List<String> TRANSPORTS = List.of("http", "ws", "mcp+http", "mcp+sse", "mcp+ws");

	// the JWT of the suite (runner/index.mjs): HS256 with this secret; public, only for tests
	private static final String JWT_SECRET = "conformance-jwt-secret-of-32-bytes!!";
	private static final String JWT_ISSUER = "https://conformance.lambdaorm";
	private static final String JWT_AUDIENCE = "data-gateway";

	private Conformance() {
	}

	private static Map<String, String> connections() {
		String host = System.getenv("CONFORMANCE_HOST");
		if (host == null || host.isEmpty()) host = "127.0.0.1";
		Map<String, String> urls = new LinkedHashMap<>();
		urls.put("http", "http://" + host + ":19080/" + SCHEMA);
		urls.put("ws", "ws://" + host + ":19083/" + SCHEMA);
		urls.put("mcp+http", "mcp+http://" + host + ":19081/" + SCHEMA);
		urls.put("mcp+sse", "mcp+sse://" + host + ":19081/" + SCHEMA);
		urls.put("mcp+ws", "mcp+ws://" + host + ":19082/" + SCHEMA);
		return urls;
	}

	private static String b64(byte[] bytes) {
		return Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
	}

	static String jwt(String sub, List<String> roles, long expiresIn, Map<String, Object> claims) {
		long now = Instant.now().getEpochSecond();
		ObjectNode payload = Json.object().put("iss", JWT_ISSUER).put("aud", JWT_AUDIENCE).put("sub", sub).put("tenant", "conformance").put("iat", now)
			.put("exp", now + expiresIn);
		payload.set("roles", Json.MAPPER.valueToTree(roles));
		claims.forEach((k, v) -> payload.set(k, Json.MAPPER.valueToTree(v)));
		String unsigned = b64("{\"alg\":\"HS256\",\"typ\":\"JWT\"}".getBytes(StandardCharsets.UTF_8)) + "." + b64(payload.toString().getBytes(StandardCharsets.UTF_8));
		try {
			Mac mac = Mac.getInstance("HmacSHA256");
			mac.init(new SecretKeySpec(JWT_SECRET.getBytes(StandardCharsets.UTF_8), "HmacSHA256"));
			return unsigned + "." + b64(mac.doFinal(unsigned.getBytes(StandardCharsets.UTF_8)));
		} catch (java.security.GeneralSecurityException e) {
			throw new IllegalStateException(e);
		}
	}

	/** How a credential of a case is sent: an API key, or a token */
	static GatewayOptions credentialOf(String name) {
		return switch (name) {
			case "jwtReader" -> GatewayOptions.builder().token(jwt("jwt-reader", List.of("northwind.shop.reader"), 600, Map.of())).build();
			case "jwtBackend" -> GatewayOptions.builder().token(jwt("jwt-backend", List.of("northwind.shop.backend"), 600, Map.of())).build();
			case "jwtExpired" -> GatewayOptions.builder().token(jwt("jwt-reader", List.of("northwind.shop.reader"), -120, Map.of())).build();
			case "jwtSales" -> GatewayOptions.builder().token(jwt("jwt-sales", List.of("northwind.sales.reader"), 600, Map.of("country", "Germany"))).build();
			case "jwtSeller" -> GatewayOptions.builder().token(jwt("jwt-seller", List.of("northwind.shop.seller"), 600, Map.of("country", "Germany"))).build();
			case "jwtCustomer" -> GatewayOptions.builder().token(jwt("jwt-customer", List.of("northwind.shop.customer"), 600, Map.of("country", "Germany"))).build();
			case "backend" -> GatewayOptions.builder().apiKey("conformance-backend-key").build();
			case "basicReader" -> GatewayOptions.builder().basic("basic-reader", "conformance-basic-password").build();
			case "basicWrong" -> GatewayOptions.builder().basic("basic-reader", "not-its-password").build();
			default -> GatewayOptions.builder().apiKey("conformance-reader-key").build();
		};
	}

	private static final List<String> SKIPPED = java.util.Arrays.stream(String.valueOf(System.getenv("CONFORMANCE_SKIP")).split(","))
		.map(String::trim).filter(f -> !f.isEmpty() && !f.equals("null")).toList();

	private static List<ObjectNode> loadCases() throws IOException {
		Path dir = Path.of(System.getProperty("user.dir"), "..", "conformance", "cases").normalize();
		List<ObjectNode> cases = new ArrayList<>();
		try (Stream<Path> files = Files.list(dir)) {
			for (Path file : files.filter(f -> f.toString().endsWith(".json")).sorted().toList()) {
				for (JsonNode c : Json.MAPPER.readTree(file.toFile())) {
					// the features of the gateway CONFORMANCE_SKIP leaves out: the cases that require one of them
					boolean skipped = false;
					for (JsonNode feature : c.path("requires")) skipped |= SKIPPED.contains(feature.asText());
					if (!skipped) cases.add((ObjectNode) c);
				}
			}
		}
		return cases;
	}

	/** "$0", "$1"… is the result of that step ("$0.id" a field of it); "$transport" the name of the transport */
	private static JsonNode resolve(JsonNode value, List<JsonNode> results, String transport) {
		if (value == null) return null;
		if (value.isTextual()) {
			String s = value.asText();
			if (s.equals("$transport")) return TextNode.valueOf(transport);
			if (s.matches("\\$\\d+(\\.\\w+)*")) {
				String[] parts = s.substring(1).split("\\.");
				int i = Integer.parseInt(parts[0]);
				JsonNode out = i < results.size() && results.get(i) != null ? results.get(i) : NullNode.getInstance();
				for (int k = 1; k < parts.length; k++) out = out.path(parts[k]);
				return out.isMissingNode() ? NullNode.getInstance() : out.deepCopy();
			}
			return TextNode.valueOf(s.replace("$transport", transport));
		}
		if (value.isArray()) {
			ArrayNode out = Json.NODES.arrayNode();
			value.forEach(e -> out.add(resolve(e, results, transport)));
			return out;
		}
		if (value.isObject()) {
			ObjectNode out = Json.object();
			value.fields().forEachRemaining(e -> out.set(e.getKey(), resolve(e.getValue(), results, transport)));
			return out;
		}
		return value.deepCopy();
	}

	private static String s(JsonNode a, String key) {
		String text = Json.text(a, key);
		return text == null ? "" : text;
	}

	private static <T extends QueryOptions> T options(JsonNode a, Class<T> type) {
		JsonNode o = a.get("options");
		return Json.isNull(o) ? null : Json.MAPPER.convertValue(o, type);
	}

	private static JsonNode plain(Object value) {
		return value == null ? NullNode.getInstance() : Json.MAPPER.valueToTree(value);
	}

	/** stream: its batches in one list; take: stop once it has that many (closing it stops the read in the gateway) */
	private static JsonNode collect(GatewayClient c, JsonNode a) {
		int take = a.path("take").asInt(-1);
		ArrayNode rows = Json.MAPPER.createArrayNode();
		try (RowStream stream = c.stream(s(a, "query"), a.get("data"), options(a, QueryOptions.class))) {
			for (ArrayNode batch = stream.nextBatch(); batch != null; batch = stream.nextBatch()) {
				rows.addAll(batch);
				if (take >= 0 && rows.size() >= take) {
					while (rows.size() > take) rows.remove(rows.size() - 1);
					break;
				}
			}
		}
		return rows;
	}

	/** The transactions the cases began, by their id */
	private static final Map<String, Transaction> TRANSACTIONS = new java.util.concurrent.ConcurrentHashMap<>();

	/** Each operation of the cases as the public API of the client does it */
	private static Object run(GatewayClient c, String operation, JsonNode a) {
		JsonNode data = a.get("data");
		String tx = s(a, "transaction");
		if (tx != null && !tx.isEmpty() && operation.equals("execute")) return TRANSACTIONS.get(tx).execute(s(a, "query"), data);
		if (tx != null && !tx.isEmpty() && operation.equals("executeScript")) return TRANSACTIONS.get(tx).executeScript(s(a, "script"), data);
		return switch (operation) {
			case "transactionBegin" -> {
				Transaction begun = c.begin(null);
				TRANSACTIONS.put(begun.id(), begun);
				yield Map.of("id", begun.id());
			}
			case "transactionCommit" -> {
				TRANSACTIONS.get(s(a, "id")).commit();
				yield null;
			}
			case "transactionRollback" -> {
				TRANSACTIONS.get(s(a, "id")).rollback();
				yield null;
			}
			case "execute" -> c.execute(s(a, "query"), data, options(a, QueryOptions.class));
			case "stream" -> collect(c, a);
			case "executeScript" -> c.executeScript(s(a, "script"), data, options(a, ScriptOptions.class));
			case "plan" -> c.plan(s(a, "query"), options(a, QueryOptions.class));
			case "metadata" -> c.metadata(s(a, "query"));
			case "model" -> c.model(s(a, "query"));
			case "parameters" -> c.parameters(s(a, "query"));
			case "constraints" -> c.constraints(s(a, "query"));
			case "queries" -> c.queries();
			case "query" -> c.query(s(a, "name"), data, options(a, QueryOptions.class));
			case "schemaVersion" -> c.schema().version();
			case "domain" -> c.schema().domain();
			case "entities" -> c.schema().entities();
			case "entity" -> c.schema().entity(s(a, "entity"));
			case "search" -> c.schema().search(s(a, "text"));
			case "describe" -> {
				List<String> names = new ArrayList<>();
				a.path("entities").forEach(e -> names.add(e.asText()));
				yield c.schema().describe(names);
			}
			case "enums" -> c.schema().enums();
			case "enum" -> c.schema().enumOf(s(a, "enum"));
			case "sources" -> c.schema().sources();
			case "source" -> c.schema().source(s(a, "source"));
			case "mappings" -> c.schema().mappings();
			case "mapping" -> c.schema().mapping(s(a, "mapping"));
			case "stages" -> c.schema().stages();
			case "stage" -> c.schema().stage(s(a, "stage"));
			case "views" -> c.schema().views();
			case "stageExists" -> Json.object().put("exists", c.stage().exists(s(a, "stage")));
			case "stageExport" -> c.stage().export(s(a, "stage"));
			case "version" -> c.general().version();
			case "health" -> c.general().health();
			case "ping" -> c.general().ping();
			case "schemas" -> c.general().schemas();
			case "typings" -> c.schema().typings();
			case "whoami" -> c.whoami();
			case "files" -> c.files().list();
			case "fileUpload" -> c.files().upload(s(a, "entity"), s(a, "property"),
				new Models.FileUploadRequest(s(a, "name"), s(a, "type"), a.path("size").asLong()));
			case "fileUrl" -> c.files().url(s(a, "entity"), s(a, "property"), s(a, "key"));
			default -> throw new UnsupportedOperationException("the runner has no operation " + operation);
		};
	}

	/** Equal as JSON: the order of the keys doesn't matter, and 97 is 97.0 */
	private static boolean equal(JsonNode a, JsonNode b) {
		if (Json.isNull(a) || Json.isNull(b)) return Json.isNull(a) && Json.isNull(b);
		if (a.isNumber() && b.isNumber()) return a.asDouble() == b.asDouble();
		if (a.isArray() && b.isArray()) {
			if (a.size() != b.size()) return false;
			for (int i = 0; i < a.size(); i++) if (!equal(a.get(i), b.get(i))) return false;
			return true;
		}
		if (a.isObject() && b.isObject()) {
			if (a.size() != b.size()) return false;
			for (Iterator<Map.Entry<String, JsonNode>> it = a.fields(); it.hasNext();) {
				Map.Entry<String, JsonNode> e = it.next();
				if (!b.has(e.getKey()) || !equal(e.getValue(), b.get(e.getKey()))) return false;
			}
			return true;
		}
		return a.equals(b);
	}

	/** Every key of expected is in actual with a matching value; lists have the same length and match one by one */
	private static boolean matches(JsonNode actual, JsonNode expected) {
		if (expected.isArray()) {
			if (actual == null || !actual.isArray() || actual.size() != expected.size()) return false;
			for (int i = 0; i < expected.size(); i++) if (!matches(actual.get(i), expected.get(i))) return false;
			return true;
		}
		if (expected.isObject()) {
			if (actual == null || !actual.isObject()) return false;
			for (Iterator<Map.Entry<String, JsonNode>> it = expected.fields(); it.hasNext();) {
				Map.Entry<String, JsonNode> e = it.next();
				if (!matches(actual.get(e.getKey()), e.getValue())) return false;
			}
			return true;
		}
		return equal(actual, expected);
	}

	private static String typeOf(JsonNode v) {
		if (v == null) return "object";
		if (v.isTextual()) return "string";
		if (v.isNumber()) return "number";
		if (v.isBoolean()) return "boolean";
		return "object";
	}

	private static String show(JsonNode v) {
		String text = v == null ? "null" : v.toString();
		return text.length() > 300 ? text.substring(0, 300) + "…" : text;
	}

	/** null when the outcome is what was expected; else what went wrong */
	private static String check(JsonNode expect, JsonNode result, GatewayException e) {
		JsonNode expected = expect.get("error");
		if (expected != null) {
			if (e == null) return "expected the error " + show(expected) + ", got the result " + show(result);
			String code = s(expected, "code");
			if (!e.code().text().equals(code)) return "expected the error code " + code + ", got " + e.code() + " (" + e.name() + " " + e.status() + ": " + e.getMessage() + ")";
			String name = s(expected, "name");
			if (!name.isEmpty() && !name.equals(e.name())) return "expected the error " + name + ", got " + e.name();
			String[][] fault = { { "category", e.category() }, { "entity", e.entity() }, { "action", e.action() } };
			for (String[] f : fault) {
				String want = s(expected, f[0]);
				if (!want.isEmpty() && !want.equals(f[1])) return "expected the error " + f[0] + " " + want + ", got " + f[1];
			}
			return null;
		}
		if (e != null) return "unexpected error " + e.code() + " (" + e.name() + " " + e.status() + "): " + e.getMessage();
		if (expect.has("result") && !equal(result, expect.get("result"))) return "expected " + show(expect.get("result")) + ", got " + show(result);
		if (expect.has("match") && !matches(result, expect.get("match"))) return "expected to match " + show(expect.get("match")) + ", got " + show(result);
		if (expect.has("length") && (result == null || !result.isArray() || result.size() != expect.get("length").asInt())) {
			return "expected a list of " + expect.get("length") + ", got " + show(result);
		}
		if (expect.has("keys")) {
			for (JsonNode k : expect.get("keys")) {
				if (result == null || !result.isObject() || !result.has(k.asText())) return "expected the keys " + show(expect.get("keys")) + ", got " + show(result);
			}
		}
		if (expect.has("type") && !typeOf(result).equals(expect.get("type").asText())) return "expected a " + expect.get("type").asText() + ", got " + show(result);
		return null;
	}

	private static String runCase(ObjectNode c, String transport, Map<String, GatewayClient> open, String url) {
		String credential = c.has("credential") ? c.get("credential").asText() : "reader";
		// root: the root of the gateway, its URL without the schema (the operations of the gateway, as schemas)
		boolean root = c.path("root").asBoolean(false);
		String key = root ? credential + " /" : credential;
		String to = root ? url.substring(0, url.lastIndexOf('/')) : url;
		List<ObjectNode> steps = new ArrayList<>();
		if (c.get("steps") instanceof ArrayNode list) list.forEach(st -> steps.add((ObjectNode) st));
		else steps.add(c);
		List<JsonNode> results = new ArrayList<>();
		for (int i = 0; i < steps.size(); i++) {
			ObjectNode step = steps.get(i);
			String operation = s(step, "operation");
			GatewayClient conn;
			try {
				conn = open.computeIfAbsent(key, k -> GatewayClient.connect(to, credentialOf(credential)));
			} catch (GatewayException e) {
				return "failed to connect: " + e;
			}
			JsonNode a = resolve(step.get("args"), results, transport);
			if (a == null || !a.isObject()) a = Json.object();
			JsonNode result = null;
			GatewayException error = null;
			try {
				result = plain(run(conn, operation, a));
			} catch (GatewayException e) {
				error = e;
			} catch (UnsupportedOperationException e) {
				return "step " + i + ": " + e.getMessage();
			}
			results.add(result);
			JsonNode expect = transport.startsWith("mcp+") && step.get("mcp") instanceof ObjectNode mcp ? mcp : step.get("expect");
			String problem = check(resolve(expect == null ? Json.object() : expect, results, transport), result, error);
			if (problem != null) return "step " + i + " (" + operation + "): " + problem;
		}
		return null;
	}

	/** A write reaches the subscription of its entity and the one of a query that reads it */
	private static String subscriptions(String url) throws InterruptedException {
		try (GatewayClient c = GatewayClient.connect(url, credentialOf("backend"))) {
			String name = "conformance java client subscription " + System.nanoTime();
			List<GatewayEvent> events = new ArrayList<>();
			Subscription entity = c.subscribe(SubscribeTarget.entity("Categories"), e -> {
				synchronized (events) {
					events.add(e);
				}
			});
			Subscription query = c.subscribe(SubscribeTarget.query("Categories.filter(p => p.name == name).map(p => p.name)", Map.of("name", name)), e -> {
				synchronized (events) {
					events.add(e);
				}
			});
			if (query.result() == null || !query.result().isArray() || query.result().size() != 0) return "the first result of the query: " + show(query.result());
			c.execute("Categories.insert()", Map.of("name", name), null);
			JsonNode want = Json.MAPPER.valueToTree(List.of(Map.of("name", name)));
			Instant end = Instant.now().plusSeconds(3);
			while (!arrived(events, entity, query, want) && Instant.now().isBefore(end)) Thread.sleep(50);
			c.execute("Categories.delete().filter(p => p.name == name)", Map.of("name", name), null);
			entity.unsubscribe();
			query.unsubscribe();
			if (!arrived(events, entity, query, want)) {
				synchronized (events) {
					return "events: " + events;
				}
			}
			return null;
		}
	}

	private static boolean arrived(List<GatewayEvent> events, Subscription entity, Subscription query, JsonNode want) {
		synchronized (events) {
			boolean data = events.stream().anyMatch(e -> e.type().equals(GatewayClient.DATA_CHANGED) && e.subscription().equals(entity.id()));
			boolean changed = events.stream()
				.anyMatch(e -> e.type().equals(GatewayClient.QUERY_CHANGED) && e.subscription().equals(query.id()) && equal(e.params().get("result"), want));
			return data && changed;
		}
	}

	/**
	 * @param args {@code --transport http,ws,…} and {@code --case <text>}
	 * @throws Exception when the cases can't be read
	 */
	public static void main(String[] args) throws Exception {
		List<String> chosen = TRANSPORTS;
		String filter = "";
		for (int i = 0; i < args.length; i++) {
			switch (args[i].replaceFirst("^-+", "")) {
				case "transport" -> chosen = List.of(args[++i].split(","));
				case "case" -> filter = args[++i];
				default -> {
					System.err.println("unknown argument " + args[i] + ": --transport http,ws,… --case <text>");
					System.exit(2);
				}
			}
		}
		String only = filter;
		List<ObjectNode> cases = loadCases().stream().filter(c -> only.isEmpty() || c.get("name").asText().contains(only)).toList();
		Map<String, String> urls = connections();
		int passed = 0;
		int failures = 0;
		for (String transport : chosen) {
			String url = urls.get(transport);
			System.out.println("\n" + transport + "  " + url);
			Map<String, GatewayClient> open = new LinkedHashMap<>();
			for (ObjectNode c : cases) {
				if (c.get("transports") instanceof ArrayNode list) {
					boolean on = false;
					for (JsonNode t : list) on |= t.asText().equals(transport);
					if (!on) continue;
				}
				String problem = runCase(c, transport, open, url);
				if (problem == null) {
					passed++;
					System.out.println("  ✓ " + c.get("name").asText());
				} else {
					failures++;
					System.out.println("  ✗ " + c.get("name").asText() + "\n      " + problem);
				}
			}
			open.values().forEach(GatewayClient::close);
		}
		if (chosen.contains("ws") && filter.isEmpty()) {
			String problem = subscriptions(urls.get("ws"));
			if (problem == null) {
				passed++;
				System.out.println("  ✓ subscriptions: an entity and a query");
			} else {
				failures++;
				System.out.println("  ✗ subscriptions: an entity and a query\n      " + problem);
			}
		}
		System.out.println("\n" + passed + " passed, " + failures + " failed (" + cases.size() + " cases × " + chosen.size() + " transports, and the subscriptions)");
		System.exit(failures > 0 ? 1 : 0);
	}
}
