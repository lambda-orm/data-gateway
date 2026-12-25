package io.github.lambdaorm.gateway;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;

import com.fasterxml.jackson.annotation.JsonProperty;
import com.fasterxml.jackson.databind.JsonNode;
import com.sun.net.httpserver.HttpServer;
import java.io.IOException;
import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Deque;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;

class RepositoryTest {
	/** What the fake gateway was asked: method, path, body, session */
	record Seen(String method, String path, JsonNode body, String session, String apiKey) {
	}

	public static class Country {
		@JsonProperty("iso3")
		private String iso3;
		@JsonProperty("name")
		private String name;
		@JsonProperty("population")
		private Long population;

		public String getName() {
			return name;
		}

		public Country setIso3(String value) {
			this.iso3 = value;
			return this;
		}

		public Country setName(String value) {
			this.name = value;
			return this;
		}

		public Country setPopulation(Long value) {
			this.population = value;
			return this;
		}

		public String getIso3() {
			return iso3;
		}

		public Long getPopulation() {
			return population;
		}
	}

	private HttpServer server;
	private final List<Seen> seen = new ArrayList<>();

	private String serve(Object[][] answers) throws IOException {
		Deque<Object[]> queue = new ArrayDeque<>(List.of(answers));
		server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
		server.createContext("/", exchange -> {
			String text = new String(exchange.getRequestBody().readAllBytes(), StandardCharsets.UTF_8);
			seen.add(new Seen(exchange.getRequestMethod(), exchange.getRequestURI().getPath(), Json.parse(text),
				exchange.getRequestHeaders().getFirst(AdminClient.SESSION_HEADER), exchange.getRequestHeaders().getFirst("X-Api-Key")));
			Object[] answer = queue.removeFirst();
			byte[] body = ((String) answer[1]).getBytes(StandardCharsets.UTF_8);
			exchange.getResponseHeaders().add("Content-Type", "application/json");
			int status = (Integer) answer[0];
			exchange.sendResponseHeaders(status, status == 204 ? -1 : body.length);
			if (status != 204) try (OutputStream out = exchange.getResponseBody()) {
				out.write(body);
			}
			exchange.close();
		});
		server.start();
		return "http://127.0.0.1:" + server.getAddress().getPort();
	}

	@AfterEach
	void stop() {
		if (server != null) server.stop(0);
	}

	@Test
	void theQueriesOfARepositoryAreTextsOfLambdaOrm() throws IOException {
		String url = serve(new Object[][] {
			{ 200, "[{\"iso3\":\"ARG\",\"name\":\"Argentina\"}]" },
			{ 200, "[{\"iso3\":\"ARG\",\"name\":\"Argentina\"},{\"iso3\":\"BRA\",\"name\":\"Brasil\"}]" },
			{ 200, "2" },
			{ 200, "[1,1]" },
			{ 200, "1" },
			{ 200, "2" },
			{ 200, "1" },
			{ 200, "[]" } });
		try (GatewayClient client = GatewayClient.connect(url + "/lab", GatewayOptions.builder().env(name -> null).build())) {
			Repository<Country> countries = new Repository<>(client, "Countries", Country.class, RepositoryOptions.view("lab.reader"));
			Country argentina = countries.query().filter("p => p.iso3 == iso3").include("p => p.states").first(Map.of("iso3", "ARG"));
			assertEquals("Argentina", argentina.getName());
			assertEquals(2, countries.query().filter("p => p.region == 'Americas'").sort("p => p.name").page(1, 10).list(null).size());
			assertEquals(2, countries.query().filter("p => p.iso3 == iso3").deleteAll(Map.of("iso3", "ARG")));
			countries.bulkInsert(List.of(new Country().setIso3("ARG").setPopulation(45L)), "p => p.states");
			assertEquals(1, countries.update(new Country().setIso3("ARG").setName("Argentina!")));
			assertEquals(2, countries.bulkDelete(List.of(new Country().setIso3("ARG"), new Country().setIso3("BRA"))));
			assertEquals(1, countries.bulkDelete(List.of(new Country().setIso3("ARG")), "p => p.states"));
			assertNull(countries.query().filter("p => p.iso3 == 'XXX'").first(null));
			assertEquals("Countries.map(p => { name: p.name })", countries.query().map("p => { name: p.name }").text());
		}
		List<String> queries = List.of("Countries.first().filter(p => p.iso3 == iso3).include(p => p.states)",
			"Countries.filter(p => p.region == 'Americas').sort(p => p.name).page(1, 10)", "Countries.deleteAll().filter(p => p.iso3 == iso3)",
			"Countries.bulkInsert().include(p => p.states)", "Countries.update()",
			"Countries.bulkDelete()", "Countries.bulkDelete().include(p => p.states)");
		for (int i = 0; i < queries.size(); i++) {
			assertEquals(queries.get(i), seen.get(i).body().path("query").asText());
			assertEquals("lab.reader", seen.get(i).body().path("options").path("view").asText());
		}
		JsonNode inserted = seen.get(3).body().path("data").path(0);
		assertEquals(45, inserted.path("population").asInt());
		assertEquals(false, inserted.has("name"));
	}

	@Test
	void aSessionThenACommandFromItsPreviewToItsResult() throws IOException {
		String url = serve(new Object[][] {
			{ 201, "{\"id\":\"s1\",\"token\":\"tok\",\"credential\":\"lab\",\"permissions\":[\"*\"]}" },
			{ 200, "{\"previewId\":\"p1\",\"command\":\"pull\"}" },
			{ 202, "{\"id\":\"j1\",\"schema\":\"lab\",\"command\":\"pull\",\"status\":\"running\"}" },
			{ 200, "{\"id\":\"j1\",\"schema\":\"lab\",\"command\":\"pull\",\"status\":\"done\",\"result\":{\"added\":3}}" },
			{ 200, "{\"id\":\"j2\",\"command\":\"fetch\",\"status\":\"failed\",\"error\":{\"name\":\"SchemaError\",\"message\":\"no source\",\"status\":400}}" },
			{ 204, "" } });
		AdminClient admin = new AdminClient(url);
		assertEquals("tok", admin.login(AdminClient.apiKey("k")).token());
		assertEquals(3, admin.command("lab", "pull", null).result().path("added").asInt());
		GatewayException e = assertThrows(GatewayException.class, () -> admin.command("lab", "fetch", null));
		assertEquals(ErrorCode.INVALID, e.code());
		assertEquals("no source", e.getMessage());
		admin.logout();
		assertNull(admin.session());
		assertEquals("/sessions", seen.get(0).path());
		assertEquals("k", seen.get(0).apiKey());
		assertEquals("/admin/workspaces/lab/commands/pull/preview", seen.get(1).path());
		assertEquals("p1", seen.get(2).body().path("previewId").asText());
		assertEquals("tok", seen.get(2).session());
		assertEquals("/admin/workspaces/lab/jobs/j1", seen.get(3).path());
		assertEquals("DELETE", seen.get(5).method());
	}
}
