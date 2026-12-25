package e2e;

import static e2e.Main.check;

import io.github.lambdaorm.gateway.GatewayClient;
import io.github.lambdaorm.gateway.jpa.GatewayEntityManager;
import jakarta.persistence.EntityManager;
import jakarta.persistence.EntityManagerFactory;
import jakarta.persistence.RollbackException;
import java.math.BigDecimal;
import java.util.List;
import java.util.Map;

/** The first program of the provider (J1): persist with cascade, find, LAZY and EAGER, orphans, generated ids, a commit that fails, remove */
final class Basics {
	private Basics() {
	}

	static void run(EntityManagerFactory emf, GatewayClient client) {
		client.execute("Details.deleteAll()");
		client.execute("Orders.deleteAll()");
		client.execute("States.deleteAll()");
		client.execute("Countries.deleteAll()");

		// 1. persist with cascade, in one script
		EntityManager em = emf.createEntityManager();
		Country arg = new Country();
		arg.iso3 = "ARG";
		arg.name = "Argentina";
		arg.states.add(new State(1, "Cordoba", arg));
		arg.states.add(new State(2, "Chaco", arg));
		em.getTransaction().begin();
		em.persist(arg);
		em.getTransaction().commit();
		check(client.execute("States.filter(p => p.countryCode == 'ARG')").size() == 2, "a country and its states, inserted");

		// 2. read in another EntityManager
		EntityManager em2 = emf.createEntityManager();
		Country read = em2.find(Country.class, "ARG");
		check(read != null && "Argentina".equals(read.name), "find a country");
		check(!emf.getPersistenceUnitUtil().isLoaded(read, "states"), "its states LAZY are not read: " + read.states);
		State cordoba = em2.find(State.class, 1L);
		check(cordoba.country == read, "find a state: its country EAGER is the one of the context");
		List<Country> withStates = em2.unwrap(GatewayEntityManager.class).query(Country.class,
			"Countries.filter(p => p.iso3 == iso3).include(p => p.states)", Map.of("iso3", "ARG"));
		check(withStates.get(0) == read, "a query of λORM gives the managed entity");

		// 3. update, orphan
		Country loaded = em.find(Country.class, "ARG");
		em.getTransaction().begin();
		loaded.name = "Argentina!";
		loaded.states.removeIf(s -> s.id == 2L);
		em.getTransaction().commit();
		check("Argentina!".equals(client.execute("Countries.filter(p => p.iso3 == 'ARG')").get(0).path("name").asText()), "the name, updated");
		check(client.execute("States.filter(p => p.countryCode == 'ARG')").size() == 1, "the orphan, deleted");

		// 4. ids the source generates
		Order order = new Order();
		order.customer = "ACME";
		order.total = new BigDecimal("12.50");
		order.details.add(new Detail("tea", 2));
		order.details.add(new Detail("coffee", 1));
		em.getTransaction().begin();
		em.persist(order);
		em.getTransaction().commit();
		check(order.id != null && order.details.get(0).id != null, "the ids: order " + order.id + ", details " + order.details.get(0).id + ", " + order.details.get(1).id);
		check(order.id.equals(order.details.get(1).orderId) && client.execute("Details.filter(p => p.orderId == id)", Map.of("id", order.id), null).size() == 2,
			"the details have the id of their order");
		EntityManager em3 = emf.createEntityManager();
		Order again = em3.find(Order.class, order.id);
		check(again.details.size() == 2 && again.total.compareTo(new BigDecimal("12.5")) == 0, "find an order with its details EAGER");

		// 5. a commit that fails writes nothing
		em3.getTransaction().begin();
		Order other = new Order();
		other.customer = "Other";
		em3.persist(other);
		Country dup = new Country();
		dup.iso3 = "ARG";
		dup.name = "Argentina again";
		em3.persist(dup);
		try {
			em3.getTransaction().commit();
			check(false, "a duplicate fails");
		} catch (RollbackException e) {
			check(true, "a duplicate fails: " + e.getMessage());
		}
		check(client.execute("Orders.filter(p => p.customer == 'Other')").size() == 0, "the order of that transaction was not written");

		// 6. remove with cascade
		EntityManager em4 = emf.createEntityManager();
		Order toRemove = em4.find(Order.class, order.id);
		em4.getTransaction().begin();
		em4.remove(toRemove);
		em4.getTransaction().commit();
		check(client.execute("Details").size() == 0 && client.execute("Orders").size() == 0, "the order and its details, deleted");

		// LAZY: a collection read the first time it is used, with those of the other entities of the context (a batch)
		EntityManager seed = emf.createEntityManager();
		Country uruguay = new Country();
		uruguay.iso3 = "URY";
		uruguay.name = "Uruguay";
		uruguay.states.add(new State(10, "Montevideo", uruguay));
		seed.getTransaction().begin();
		seed.persist(uruguay);
		seed.getTransaction().commit();
		EntityManager lazy = emf.createEntityManager();
		List<Country> both = lazy.unwrap(GatewayEntityManager.class).query(Country.class, "Countries.sort(p => p.iso3)", Map.of());
		check(both.size() == 2 && !emf.getPersistenceUnitUtil().isLoaded(both.get(1), "states"), "LAZY: the states not read");
		check(both.get(0).states.size() == 1, "LAZY: read when used");
		check(emf.getPersistenceUnitUtil().isLoaded(both.get(1), "states") && "Montevideo".equals(both.get(1).states.get(0).name),
			"LAZY: the states of the other country of the context, read in the same query");
		EntityManager graphs = emf.createEntityManager();
		Country graphed = graphs.find(Country.class, "URY", Map.of("jakarta.persistence.fetchgraph", graphs.getEntityGraph("Country.withStates")));
		check(emf.getPersistenceUnitUtil().isLoaded(graphed, "states"), "an entity graph (@NamedEntityGraph) in find: the states read with the country");
		EntityManager graphs2 = emf.createEntityManager();
		jakarta.persistence.EntityGraph<Country> dynamic = graphs2.createEntityGraph(Country.class);
		dynamic.addAttributeNodes("states");
		List<Country> queried = graphs2.createQuery("SELECT c FROM Countries c WHERE c.iso3 = 'URY'", Country.class)
			.setHint("jakarta.persistence.loadgraph", dynamic).getResultList();
		check(emf.getPersistenceUnitUtil().isLoaded(queried.get(0), "states") && queried.get(0).states.size() == 1,
			"an entity graph (createEntityGraph) in a query: the states read with the country");
		EntityManager closed = emf.createEntityManager();
		Country notRead = closed.find(Country.class, "URY");
		closed.close();
		try {
			notRead.states.size();
			check(false, "LAZY: a collection not read of a closed EntityManager");
		} catch (jakarta.persistence.PersistenceException e) {
			check(e.getClass().getSimpleName().equals("LazyInitializationException"), "LAZY: a closed EntityManager: " + e.getClass().getSimpleName());
		}
		readOnly(emf);
		lazyToOne(emf.getProperties().get("lambdaorm.gateway.url"));
		seed.getTransaction().begin();
		seed.remove(seed.find(Country.class, "URY"));
		seed.getTransaction().commit();

		// clean
		em.getTransaction().begin();
		em.remove(em.find(Country.class, "ARG"));
		em.getTransaction().commit();
		check(client.execute("Countries").size() == 0, "the country and its states, deleted");
	}

	/** lambdaorm.gateway.readOnly: the changes of the entities of a query are not written, until a refresh */
	private static void readOnly(EntityManagerFactory emf) {
		EntityManager em = emf.createEntityManager();
		Country uruguay = em.createQuery("SELECT c FROM Countries c WHERE c.iso3 = 'URY'", Country.class)
			.setHint("lambdaorm.gateway.readOnly", true).getSingleResult();
		check(em.contains(uruguay) && uruguay.states.size() == 1, "readOnly: of the context, and its collection LAZY read when used");
		em.getTransaction().begin();
		uruguay.name = "Uruguay!";
		em.getTransaction().commit();
		String kept = emf.createEntityManager().find(Country.class, "URY").name;
		em.getTransaction().begin();
		try {
			em.merge(uruguay);
			check(false, "readOnly: a merge of an entity that is not written");
		} catch (RuntimeException e) {
			check("Uruguay".equals(kept) && e.getMessage().contains("refresh"), "readOnly: its changes are not written, and a merge says it: " + e.getMessage());
		}
		if (em.getTransaction().getRollbackOnly()) {
			em.getTransaction().rollback();
			em.getTransaction().begin();
			uruguay = em.createQuery("SELECT c FROM Countries c WHERE c.iso3 = 'URY'", Country.class)
				.setHint("lambdaorm.gateway.readOnly", "true").getSingleResult();
		}
		em.refresh(uruguay);
		uruguay.name = "Uruguay!";
		em.getTransaction().commit();
		check("Uruguay!".equals(emf.createEntityManager().find(Country.class, "URY").name), "readOnly: after a refresh, its changes are written");
		em.getTransaction().begin();
		uruguay.name = "Uruguay";
		em.getTransaction().commit();
		em.close();
	}

	/** lambdaorm.gateway.lazyToOne: the country of a state (LAZY) isn't read with it, and an update keeps its key */
	private static void lazyToOne(Object url) {
		try (EntityManagerFactory waits = jakarta.persistence.Persistence.createEntityManagerFactory("lab",
			Map.of("lambdaorm.gateway.url", url, "lambdaorm.gateway.lazyToOne", "true")); EntityManager em = waits.createEntityManager()) {
			State montevideo = em.find(State.class, 10L);
			check(montevideo.country == null && !waits.getPersistenceUnitUtil().isLoaded(montevideo, "country"), "lazyToOne: the country of a state not read");
			em.getTransaction().begin();
			montevideo.name = "Montevideo!";
			em.getTransaction().commit();
			em.clear();
			State fetched = em.createQuery("SELECT s FROM States s JOIN FETCH s.country WHERE s.id = 10", State.class).getSingleResult();
			check("Montevideo!".equals(fetched.name) && "Uruguay".equals(fetched.country.name),
				"lazyToOne: an update keeps the key of the country, and a JOIN FETCH reads it");
		}
	}
}
