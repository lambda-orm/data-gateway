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

	/** A class as most applications write them: its fields private (one that getReference doesn't have to read) */
	@Entity(name = "Countries")
	public static class Land {
		@Id
		private String iso3;
		private String name;

		protected Land() {
		}

		public String getIso3() {
			return iso3;
		}

		public String getName() {
			return name;
		}
	}

	@Test
	void aReferenceIsReadWhenItIsUsed() {
		GatewayEntityManagerFactory emf = GatewayPersistence.createEntityManagerFactory(client, Land.class);
		var util = emf.getPersistenceUnitUtil();
		var provider = new GatewayPersistenceProvider().getProviderUtil();
		EntityManager em = emf.createEntityManager();
		Land arg = em.getReference(Land.class, "ARG");
		assertEquals("ARG", arg.getIso3());
		assertEquals("ARG", util.getIdentifier(arg));
		assertSame(Land.class, util.getClass(arg));
		assertFalse(util.isLoaded(arg));
		// what a Bean Validation asks before it looks at its fields
		assertEquals(jakarta.persistence.spi.LoadState.NOT_LOADED, provider.isLoaded(arg));
		assertEquals(jakarta.persistence.spi.LoadState.NOT_LOADED, provider.isLoadedWithoutReference(arg, "name"));
		assertSame(arg, em.getReference(arg));
		assertTrue(seen.isEmpty());
		answers.add("[{\"iso3\":\"ARG\",\"name\":\"Argentina\"}]");
		util.load(arg);
		assertTrue(util.isLoaded(arg));
		assertEquals("Argentina", arg.getName());
		assertEquals(1, seen.size());

		Land none = em.getReference(Land.class, "XXX");
		answers.add("[]");
		assertThrows(jakarta.persistence.EntityNotFoundException.class, none::getName);
		Land late = em.getReference(Land.class, "URY");
		em.close();
		assertThrows(io.github.lambdaorm.gateway.jpa.adapter.LazyInitializationException.class, late::getName);
	}
}
