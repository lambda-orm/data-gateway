package io.github.lambdaorm.gateway.jpa;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertSame;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fasterxml.jackson.databind.JsonNode;
import com.sun.net.httpserver.HttpServer;
import io.github.lambdaorm.gateway.GatewayClient;
import io.github.lambdaorm.gateway.GatewayOptions;
import io.github.lambdaorm.gateway.jpa.core.application.Session;
import io.github.lambdaorm.gateway.jpa.core.domain.Values;
import jakarta.persistence.CascadeType;
import jakarta.persistence.Entity;
import jakarta.persistence.EntityManager;
import jakarta.persistence.EntityManagerFactory;
import jakarta.persistence.FetchType;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.ManyToOne;
import jakarta.persistence.OneToMany;
import jakarta.persistence.Persistence;
import jakarta.persistence.PersistenceException;
import jakarta.persistence.RollbackException;
import jakarta.persistence.TransactionRequiredException;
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
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

/**
 * What the tests of the EntityManager of both providers share (3.1 and 3.2: jpa/shared-tests, a test source of each):
 * the entity classes, the domain, and a gateway over HTTP that answers what it is told.
 */
abstract class GatewayTestBase {
	@Entity(name = "Countries")
	public static class Country {
		@Id
		String iso3;
		String name;
		@OneToMany(cascade = CascadeType.ALL, orphanRemoval = true)
		List<State> states = new ArrayList<>();
	}

	@Entity(name = "States")
	public static class State {
		@Id
		@GeneratedValue(strategy = GenerationType.IDENTITY)
		Long id;
		String name;
		@ManyToOne
		Country country;
	}

	@Entity(name = "Orders")
	public static class Order {
		@Id
		@GeneratedValue
		Long id;
		String customer;
		@OneToMany(cascade = CascadeType.PERSIST, fetch = FetchType.EAGER)
		List<Detail> details = new ArrayList<>();
	}

	@Entity(name = "Details")
	public static class Detail {
		@Id
		@GeneratedValue
		Long id;
		Long orderId;
		Integer quantity;
	}

	@Entity(name = "Countries")
	public static class Wrong {
		@Id
		String iso3;
		String region;
	}

	static final String DOMAIN = """
		[{"name":"Countries","primaryKey":["iso3"],"properties":[{"name":"iso3"},{"name":"name"}],
		  "relations":[{"name":"states","type":"manyToOne","from":"iso3","entity":"States","to":"countryCode"}]},
		 {"name":"States","primaryKey":["id"],"properties":[{"name":"id","type":"integer","autoIncrement":true},{"name":"name"},{"name":"countryCode"}],
		  "relations":[{"name":"country","type":"oneToMany","from":"countryCode","entity":"Countries","to":"iso3"}]},
		 {"name":"Orders","primaryKey":["id"],"properties":[{"name":"id","autoIncrement":true},{"name":"customer"}],
		  "relations":[{"name":"details","type":"manyToOne","from":"id","entity":"Details","to":"orderId"}]},
		 {"name":"Details","primaryKey":["id"],"properties":[{"name":"id","autoIncrement":true},{"name":"orderId"},{"name":"quantity"}]}]
		""";

	record Seen(String path, JsonNode body) {
	}

	HttpServer server;
	final List<Seen> seen = new ArrayList<>();
	final Deque<String> answers = new ArrayDeque<>();
	/** what {@code /sources} answers: the capabilities of the source of each entity */
	String sources = "[]";
	/** what {@code /whoami} answers: the access of the credential to each entity */
	String whoami = "{\"name\":\"test\"}";
	GatewayClient client;

	@BeforeEach
	void start() throws IOException {
		server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
		server.createContext("/", exchange -> {
			String text = new String(exchange.getRequestBody().readAllBytes(), StandardCharsets.UTF_8);
			String path = exchange.getRequestURI().getPath();
			String answer;
			int status = 200;
			if (path.endsWith("/entities")) {
				answer = DOMAIN;
			} else if (path.endsWith("/sources")) {
				answer = sources;
			} else if (path.endsWith("/whoami")) {
				answer = whoami;
			} else {
				seen.add(new Seen(path, text.isEmpty() ? null : Values.MAPPER.readTree(text)));
				answer = answers.isEmpty() ? "[]" : answers.removeFirst();
				if (answer.startsWith("!")) {
					status = 422;
					answer = answer.substring(1);
				}
			}
			byte[] body = answer.getBytes(StandardCharsets.UTF_8);
			exchange.getResponseHeaders().add("Content-Type", "application/json");
			exchange.sendResponseHeaders(status, body.length);
			try (OutputStream out = exchange.getResponseBody()) {
				out.write(body);
			}
			exchange.close();
		});
		server.start();
		client = GatewayClient.connect("http://127.0.0.1:" + server.getAddress().getPort() + "/lab", GatewayOptions.defaults());
	}

	@AfterEach
	void stop() {
		client.close();
		server.stop(0);
	}

	/** An EntityManager whose transactions are scripts (the writes of a commit in one script) */
	EntityManager em() {
		return GatewayPersistence.createEntityManagerFactory(java.util.Map.of(GatewayPersistence.CLIENT, client, "lambdaorm.gateway.transactions", "script"),
			Country.class, State.class, Order.class, Detail.class).createEntityManager();
	}

	String script(int i) {
		return seen.get(i).body().path("script").asText();
	}
}
