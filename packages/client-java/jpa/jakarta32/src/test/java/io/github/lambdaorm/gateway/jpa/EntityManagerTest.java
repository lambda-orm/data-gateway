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
import jakarta.persistence.LockModeType;
import jakarta.persistence.PersistenceConfiguration;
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

class EntityManagerTest {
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

	private HttpServer server;
	private final List<Seen> seen = new ArrayList<>();
	private final Deque<String> answers = new ArrayDeque<>();
	private GatewayClient client;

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

	private EntityManager em() {
		return GatewayPersistence.createEntityManagerFactory(client, Country.class, State.class, Order.class, Detail.class).createEntityManager();
	}

	private String script(int i) {
		return seen.get(i).body().path("script").asText();
	}

	@Test
	void theEntityClassesAreCheckedAgainstTheDomain() {
		PersistenceException e = assertThrows(PersistenceException.class, () -> GatewayPersistence.createEntityManagerFactory(client, Wrong.class));
		assertTrue(e.getMessage().contains("Countries has no property region"), e.getMessage());
	}

	@Test
	void findReadsAnEntityWithItsRelationsEagerOnce() {
		answers.add("[{\"id\":7,\"name\":\"Cordoba\",\"countryCode\":\"ARG\",\"country\":{\"iso3\":\"ARG\",\"name\":\"Argentina\"}}]");
		EntityManager em = em();
		State cordoba = em.find(State.class, 7);
		assertEquals("Cordoba", cordoba.name);
		assertEquals("Argentina", cordoba.country.name);
		assertSame(cordoba, em.find(State.class, 7L));
		assertSame(cordoba.country, em.find(Country.class, "ARG"));
		assertEquals(1, seen.size());
		assertEquals("States.filter(p => p.id == key).include(p => p.country)", seen.get(0).body().path("query").asText());
		assertEquals(7, seen.get(0).body().path("data").path("key").asInt());
		assertTrue(em.getEntityManagerFactory().getPersistenceUnitUtil().isLoaded(cordoba, "country"));
		assertFalse(em.getEntityManagerFactory().getPersistenceUnitUtil().isLoaded(cordoba.country, "states"));
	}

	@Test
	void theWritesOfATransactionGoInOneScriptAtTheCommit() {
		answers.add("[null, 10, 11]");
		EntityManager em = em();
		Country argentina = new Country();
		argentina.iso3 = "ARG";
		argentina.name = "Argentina";
		for (String name : List.of("Cordoba", "Chaco")) {
			State s = new State();
			s.name = name;
			s.country = argentina;
			argentina.states.add(s);
		}
		em.getTransaction().begin();
		em.persist(argentina);
		em.flush();
		assertTrue(seen.isEmpty());
		em.getTransaction().commit();
		assertEquals("""
			r0 = orm.execute("Countries.insert()", w0);
			r1 = orm.execute("States.insert()", w1);
			r2 = orm.execute("States.insert()", w2);
			result = [r0, r1, r2];
			result""", script(0));
		JsonNode data = seen.get(0).body().path("data");
		assertEquals("{\"iso3\":\"ARG\",\"name\":\"Argentina\"}", data.path("w0").toString());
		assertEquals("{\"name\":\"Cordoba\",\"countryCode\":\"ARG\"}", data.path("w1").toString());
		assertEquals(10L, argentina.states.get(0).id);
		assertEquals(11L, argentina.states.get(1).id);
		assertEquals("lab", seen.get(0).path().split("/")[1]);

		// nothing changed: nothing is written
		em.getTransaction().begin();
		em.getTransaction().commit();
		assertEquals(1, seen.size());

		// a change, an orphan and a removal
		answers.add("[1, 1, 1]");
		em.getTransaction().begin();
		argentina.name = "Argentina!";
		argentina.states.remove(1);
		em.getTransaction().commit();
		assertEquals("""
			r0 = orm.execute("Countries.update()", w0);
			if (r0 == 0) { throw {status: 409, name: "OptimisticLockError", index: 0}; }
			r1 = orm.execute("States.delete()", w1);
			if (r1 == 0) { throw {status: 409, name: "OptimisticLockError", index: 1}; }
			result = [r0, r1];
			result""", script(1));
		assertEquals("Argentina!", seen.get(1).body().path("data").path("w0").path("name").asText());
		assertEquals(11, seen.get(1).body().path("data").path("w1").path("id").asInt());
		assertNull(em.find(State.class, 11L));
	}

	@Test
	void anIdTheSourceGeneratesIsTakenInTheScript() {
		answers.add("[{\"id\":5,\"customer\":\"ACME\"}, {\"id\":50,\"orderId\":5,\"quantity\":3}]");
		EntityManager em = em();
		Order order = new Order();
		order.customer = "ACME";
		Detail detail = new Detail();
		detail.quantity = 3;
		order.details.add(detail);
		em.getTransaction().begin();
		em.persist(order);
		em.getTransaction().commit();
		assertEquals("""
			r0 = orm.execute("Orders.insert()", w0);
			w1.orderId = r0.id;
			r1 = orm.execute("Details.insert()", w1);
			result = [r0, r1];
			result""", script(0));
		assertEquals(5L, order.id);
		assertEquals(50L, detail.id);
		assertEquals(5L, detail.orderId);
		assertEquals("Orders.filter(p => p.id == key).include(p => p.details)", Session.findQuery(
			((GatewayEntityManagerFactory) em.getEntityManagerFactory()).sessions().entityModel().require(Order.class)));
	}

	@Test
	void aRollbackOrACommitThatFailsWritesNothing() {
		EntityManager em = em();
		assertThrows(TransactionRequiredException.class, em::flush);
		Country c = new Country();
		c.iso3 = "BRA";
		em.getTransaction().begin();
		em.persist(c);
		em.getTransaction().rollback();
		assertFalse(em.contains(c));
		assertTrue(seen.isEmpty());

		answers.add("!{\"status\":422,\"name\":\"ScriptError\",\"message\":\"no\"}");
		em.getTransaction().begin();
		em.persist(c);
		RollbackException e = assertThrows(RollbackException.class, () -> em.getTransaction().commit());
		assertTrue(e.getMessage().contains("nothing was written"), e.getMessage());
		assertFalse(em.contains(c));
		assertFalse(em.getTransaction().isActive());
	}

	@Test
	void anEntityNotManagedInARelationIsAnError() {
		EntityManager em = em();
		State state = new State();
		state.country = new Country();
		state.country.iso3 = "URY";
		em.getTransaction().begin();
		em.persist(state);
		RollbackException e = assertThrows(RollbackException.class, () -> em.getTransaction().commit());
		assertTrue(e.getMessage().contains("not managed"), e.getMessage());
		assertTrue(seen.isEmpty());
	}

	@Test
	void aQueryOfLambdaOrmGivesManagedEntities() {
		answers.add("[{\"iso3\":\"ARG\",\"name\":\"Argentina\",\"states\":[{\"id\":1,\"name\":\"Cordoba\",\"countryCode\":\"ARG\"}]}]");
		EntityManager em = em();
		List<Country> countries = em.unwrap(GatewayEntityManager.class).query(Country.class,
			"Countries.filter(p => p.iso3 == iso3).include(p => p.states)", Map.of("iso3", "ARG"));
		assertEquals(1, countries.get(0).states.size());
		assertSame(countries.get(0).states.get(0), em.find(State.class, 1L));
	}

	@Test
	void thePersistenceUnitOfThePersistenceXml() {
		answers.add("[]");
		EntityManagerFactory emf = Persistence.createEntityManagerFactory("lab", Map.of(GatewayPersistence.CLIENT, client));
		assertEquals("lab.writer", emf.getProperties().get(GatewayPersistence.VIEW));
		EntityManager em = emf.createEntityManager();
		assertNull(em.find(Country.class, "XXX"));
		assertEquals("lab.writer", seen.get(0).body().path("options").path("view").asText());
		assertNotNull(em.unwrap(GatewayClient.class));
	}

	@Test
	void runInTransactionCommitsInOneScriptAndTheTimeoutGoesToIt() {
		answers.add("[{\"iso3\":\"URY\"}]");
		GatewayEntityManagerFactory emf = GatewayPersistence.createEntityManagerFactory(client, Country.class, State.class, Order.class, Detail.class);
		emf.runInTransaction(em -> {
			em.getTransaction().setTimeout(5);
			Country c = new Country();
			c.iso3 = "URY";
			em.persist(c);
		});
		assertEquals("""
			r0 = orm.execute("Countries.insert()", w0);
			result = [r0];
			result""", script(0));
		assertEquals(5000, seen.get(0).body().path("options").path("timeout").asInt());

		RuntimeException e = assertThrows(IllegalStateException.class, () -> emf.callInTransaction(em -> {
			Country c = new Country();
			c.iso3 = "PRY";
			em.persist(c);
			throw new IllegalStateException("no");
		}));
		assertEquals("no", e.getMessage());
		assertEquals(1, seen.size());
	}

	@Test
	void aPersistenceConfigurationOfJakartaPersistence32() {
		answers.add("[]");
		EntityManagerFactory emf = new PersistenceConfiguration("countries").provider(GatewayPersistenceProvider.class.getName())
			.managedClass(Country.class).managedClass(State.class).property(GatewayPersistence.CLIENT, client)
			.property(GatewayPersistence.VIEW, "lab.reader").createEntityManagerFactory();
		assertEquals("countries", emf.getName());
		EntityManager em = emf.createEntityManager();
		assertNull(em.find(Country.class, "XXX"));
		assertEquals("lab.reader", seen.get(0).body().path("options").path("view").asText());
		assertThrows(UnsupportedOperationException.class, () -> em.find(Country.class, "ARG", LockModeType.PESSIMISTIC_WRITE));
		assertSame(client, em.callWithConnection((GatewayClient c) -> c));
		assertTrue(emf.getPersistenceUnitUtil().isInstance(new Country(), Country.class));
	}
}
