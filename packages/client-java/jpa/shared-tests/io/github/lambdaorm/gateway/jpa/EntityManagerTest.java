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

/** The tests of the EntityManager of both providers (3.1 and 3.2), on the gateway of GatewayTestBase */
class EntityManagerTest extends GatewayTestBase {
	@Test
	void theEntityClassesAreCheckedAgainstTheDomain() {
		PersistenceException e = assertThrows(PersistenceException.class, () -> GatewayPersistence.createEntityManagerFactory(client, Wrong.class));
		assertTrue(e.getMessage().contains("Countries has no property region"), e.getMessage());
	}

	@Test
	void aPessimisticLockOnASourceWithoutLocksSaysWhy() {
		sources = "[{\"name\":\"docs\",\"dialect\":\"MongoDB\",\"capabilities\":{\"transactions\":false,\"locks\":false,"
				+ "\"joins\":false,\"sequences\":false},\"entities\":[\"States\"]}]";
		EntityManager em = em();
		UnsupportedOperationException e = assertThrows(UnsupportedOperationException.class,
				() -> em.find(State.class, 7, jakarta.persistence.LockModeType.PESSIMISTIC_WRITE));
		assertEquals("States is on the source docs (MongoDB): it has no pessimistic locks", e.getMessage());
		// in a transaction of scripts (the default): it says it needs an interactive one
		answers.add("[{\"iso3\":\"ARG\",\"name\":\"Argentina\"}]");
		em.getTransaction().begin();
		e = assertThrows(UnsupportedOperationException.class, () -> em.find(Country.class, "ARG", jakarta.persistence.LockModeType.PESSIMISTIC_READ));
		assertTrue(e.getMessage().contains("interactive transaction"), e.getMessage());
	}

	@Test
	void findReadsAnEntityWithItsRelationsEagerOnce() {
		answers.add("[{\"id\":7,\"name\":\"Cordoba\",\"countryCode\":\"ARG\",\"country\":{\"iso3\":\"ARG\",\"name\":\"Argentina\"}}]");
		EntityManager em = em();
		State cordoba = em.find(State.class, 7L);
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
		answers.add("[null, [{\"id\":10}, {\"id\":11}]]");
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
			r1 = orm.execute("States.bulkInsert()", w1);
			result = [r0, r1];
			result""", script(0));
		JsonNode data = seen.get(0).body().path("data");
		assertEquals("{\"iso3\":\"ARG\",\"name\":\"Argentina\"}", data.path("w0").toString());
		assertEquals("{\"name\":\"Cordoba\",\"countryCode\":\"ARG\"}", data.path("w1").get(0).toString());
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
		// a new entity (without its id): a detached one (with its id) is written by its key
		state.country = new Country();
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
}
