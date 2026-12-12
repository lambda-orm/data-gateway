package e2e;

import static e2e.Main.check;

import io.github.lambdaorm.gateway.GatewayClient;
import io.github.lambdaorm.gateway.GatewayException;
import jakarta.persistence.EntityManager;
import jakarta.persistence.EntityManagerFactory;
import jakarta.persistence.Persistence;
import java.util.Map;

/** The transactions of JPA in an interactive transaction of the gateway (G1, gateway ≥ 9.6, transactions.enabled) */
final class Transactions {
	private Transactions() {
	}

	static void run(String url, GatewayClient client) {
		try {
			client.begin(null).rollback();
		} catch (GatewayException e) {
			System.out.println("skipped: a gateway without interactive transactions (" + e.getMessage() + ")");
			return;
		}
		EntityManagerFactory auto = Persistence.createEntityManagerFactory("lab",
			Map.of("lambdaorm.gateway.url", url + "/lab", "lambdaorm.gateway.transactions", "auto"));
		EntityManager em = auto.createEntityManager();
		em.getTransaction().begin();
		Country c = new Country();
		c.iso3 = "TXA";
		c.name = "Auto";
		em.persist(c);
		// FlushModeType.AUTO: the query sees the country not committed yet
		long seen = em.createQuery("SELECT COUNT(c) FROM Countries c WHERE c.iso3 = 'TXA'", Long.class).getSingleResult();
		check(seen == 1, "transactions auto: a query sees what the transaction wrote");
		check(client.execute("Countries.filter(p => p.iso3 == 'TXA')").isEmpty(), "transactions auto: outside, not yet");
		c.name = "Auto!";
		em.flush();
		em.refresh(c);
		check("Auto!".equals(c.name), "transactions auto: refresh after a flush reads what it wrote");
		em.getTransaction().rollback();
		check(client.execute("Countries.filter(p => p.iso3 == 'TXA')").isEmpty(), "transactions auto: a rollback undoes what the flush wrote");
		em.close();

		EntityManagerFactory interactive = Persistence.createEntityManagerFactory("lab",
			Map.of("lambdaorm.gateway.url", url + "/lab", "lambdaorm.gateway.transactions", "interactive"));
		em = interactive.createEntityManager();
		em.getTransaction().begin();
		Country i = new Country();
		i.iso3 = "TXI";
		i.name = "Interactive";
		em.persist(i);
		em.flush();
		i.name = "Interactive!";
		em.getTransaction().commit();
		check(client.execute("Countries.filter(p => p.iso3 == 'TXI').map(p => p.name)").path(0).path("name").asText().equals("Interactive!"),
			"transactions interactive: the flush and the commit wrote");
		// a pessimistic lock (P6, L6): another transaction that doesn't wait can't take the row
		EntityManager other = interactive.createEntityManager();
		other.setProperty("jakarta.persistence.lock.timeout", 0);
		em.getTransaction().begin();
		Country locked = em.find(Country.class, "TXI", jakarta.persistence.LockModeType.PESSIMISTIC_WRITE);
		check(locked != null, "pessimistic lock: find with PESSIMISTIC_WRITE");
		other.getTransaction().begin();
		Country theirs = other.find(Country.class, "TXI");
		try {
			other.lock(theirs, jakarta.persistence.LockModeType.PESSIMISTIC_WRITE);
			check(false, "pessimistic lock: another transaction waits for it");
		} catch (jakarta.persistence.LockTimeoutException | jakarta.persistence.PessimisticLockException e) {
			check(true, "pessimistic lock: another transaction with NOWAIT can't take it (" + e.getClass().getSimpleName() + ")");
		}
		other.getTransaction().rollback();
		other.close();
		em.remove(locked);
		em.getTransaction().commit();
		em.close();
		auto.close();
		interactive.close();
	}
}
