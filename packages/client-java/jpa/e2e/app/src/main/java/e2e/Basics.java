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
		check(read.states == null || read.states.isEmpty(), "its states LAZY are not read: " + read.states);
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

		// clean
		em.getTransaction().begin();
		em.remove(em.find(Country.class, "ARG"));
		em.getTransaction().commit();
		check(client.execute("Countries").size() == 0, "the country and its states, deleted");
	}
}
