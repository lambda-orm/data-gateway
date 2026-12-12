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

/** The tests of what Jakarta Persistence 3.2 adds (the others: jpa/shared-tests) */
class EntityManager32Test extends GatewayTestBase {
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
		assertThrows(jakarta.persistence.TransactionRequiredException.class, () -> em.find(Country.class, "ARG", LockModeType.PESSIMISTIC_WRITE));
		assertSame(client, em.callWithConnection((GatewayClient c) -> c));
		assertTrue(emf.getPersistenceUnitUtil().isInstance(new Country(), Country.class));
	}
}
