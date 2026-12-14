package tpch;

import jakarta.persistence.EntityManager;
import jakarta.persistence.EntityManagerFactory;
import jakarta.persistence.Persistence;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.atomic.AtomicLong;
import java.util.function.Consumer;
import java.util.function.Supplier;
import org.hibernate.SessionFactory;
import org.hibernate.stat.Statistics;

/**
 * T4: the same operations of JPA with the provider of the Data Gateway (through the Rust gateway of the lab) and with
 * Hibernate (straight to Postgres), on the same classes and the same database of TPC-H. Each operation runs in a new
 * EntityManager, after a warm up, several times: the median time, and the round trips of the last time (requests to
 * the gateway; statements Hibernate prepared). Written as a table of Markdown.
 *
 * <pre>
 * java tpch.Main [--sf 1] [--orders 500] [--writes 200] [--runs 5] [--only find,query] [--transport http|ws]
 * </pre>
 */
public final class Main {
	/** the keys of the orders the writes create, beyond those of TPC-H (6 000 000 × SF at most) */
	static final long NEW = 9_000_000_000L;

	/** One of the providers: its factory and how its round trips are counted */
	record Provider(String name, EntityManagerFactory factory, Supplier<Long> trips, Runnable reset) {
	}

	/** An operation: what it does in a new EntityManager */
	record Operation(String name, String what, Consumer<EntityManager> run) {
	}

	record Measure(double ms, long trips) {
	}

	public static void main(String[] args) {
		Map<String, String> options = options(args);
		String sf = options.getOrDefault("sf", System.getenv().getOrDefault("TPCH_SF", "1"));
		int orders = Integer.parseInt(options.getOrDefault("orders", "500"));
		int writes = Integer.parseInt(options.getOrDefault("writes", "200"));
		int runs = Integer.parseInt(options.getOrDefault("runs", "5"));
		List<String> only = options.containsKey("only") ? Arrays.asList(options.get("only").split(",")) : null;

		AtomicLong requests = new AtomicLong();
		String transport = options.getOrDefault("transport", "http");
		Map<String, Object> gatewayProps = new HashMap<>();
		gatewayProps.put("lambdaorm.gateway.url", transport.equals("ws") ? "ws://127.0.0.1:19997/tpch" : "http://127.0.0.1:19994/tpch");
		// the key of the user jpa of data-gateway.config.yaml
		gatewayProps.put("lambdaorm.gateway.apiKey", "tpch-jpa-key");
		// the context of the trace is asked once per request: the round trips to the gateway
		gatewayProps.put("lambdaorm.gateway.traceparent", (Supplier<String>) () -> {
			requests.incrementAndGet();
			return null;
		});
		EntityManagerFactory gateway = Persistence.createEntityManagerFactory("gateway", gatewayProps);
		EntityManagerFactory hibernate = Persistence.createEntityManagerFactory("hibernate",
				Map.of("jakarta.persistence.jdbc.url", "jdbc:postgresql://127.0.0.1:55440/tpch_sf" + sf));
		Statistics statistics = hibernate.unwrap(SessionFactory.class).getStatistics();
		List<Provider> providers = List.of(new Provider("gateway", gateway, requests::get, () -> requests.set(0)),
				new Provider("hibernate", hibernate, statistics::getPrepareStatementCount, statistics::clear));

		List<Long> keys;
		EntityManager first = hibernate.createEntityManager();
		try {
			cleanUp(first);
			keys = first.createQuery("SELECT o.orderKey FROM Order o ORDER BY o.orderKey", Long.class).setMaxResults(orders).getResultList();
		} finally {
			first.close();
		}
		long last = keys.get(keys.size() - 1);

		List<Operation> operations = List.of(
				new Operation("find", keys.size() + " × find of an order by its id", em -> {
					for (Long k : keys) em.find(Order.class, k);
				}),
				new Operation("query", "JPQL: the " + keys.size() + " orders of a range of keys", em -> range(em, last)),
				new Operation("toOne", "the same, and the customer of each (LAZY)", em -> {
					for (Order o : range(em, last)) o.customer.getName().length();
				}),
				new Operation("toMany", "the same, and the lines of each (LAZY)", em -> {
					for (Order o : range(em, last)) o.lineItems.size();
				}),
				new Operation("joinFetch", "JPQL with JOIN FETCH of the lines", em -> em
						.createQuery("SELECT DISTINCT o FROM Order o JOIN FETCH o.lineItems WHERE o.orderKey <= :last", Order.class)
						.setParameter("last", last).getResultList().forEach(o -> o.lineItems.size())),
				new Operation("insert", writes + " orders with 4 lines each, one transaction", em -> insert(em, writes)),
				new Operation("update", "the comment of those " + writes + " orders (dirty checking)", em -> update(em)),
				new Operation("delete", "those orders and their lines", em -> delete(em)));

		Map<String, Map<String, Measure>> results = new LinkedHashMap<>();
		try {
			for (Provider p : providers) {
				// the warm up: every operation once (the plans, the connections, the JIT)
				for (Operation o : operations) if (only == null || only.contains(o.name())) measure(p, o);
				for (Operation o : operations) {
					if (only != null && !only.contains(o.name())) continue;
					List<Double> times = new ArrayList<>();
					long trips = 0;
					for (int i = 0; i < runs; i++) {
						Measure m = writesOf(o) ? measureWrites(p, operations, o) : measure(p, o);
						times.add(m.ms());
						trips = m.trips();
					}
					times.sort(Double::compare);
					results.computeIfAbsent(o.name(), k -> new LinkedHashMap<>()).put(p.name(), new Measure(times.get(times.size() / 2), trips));
				}
			}
		} finally {
			EntityManager em = hibernate.createEntityManager();
			try {
				cleanUp(em);
			} finally {
				em.close();
			}
		}

		System.out.println("TPC-H SF=" + sf + ", the gateway by " + transport + ", " + keys.size() + " orders, " + writes + " writes, the median of " + runs + " runs (after a warm up)");
		System.out.println();
		System.out.println("| Operation | What | Gateway ms | Gateway trips | Hibernate ms | Hibernate statements |");
		System.out.println("| --- | --- | ---: | ---: | ---: | ---: |");
		for (Operation o : operations) {
			Map<String, Measure> r = results.get(o.name());
			if (r == null) continue;
			Measure g = r.get("gateway");
			Measure h = r.get("hibernate");
			System.out.printf("| %s | %s | %.1f | %d | %.1f | %d |%n", o.name(), o.what(), g.ms(), g.trips(), h.ms(), h.trips());
		}
		gateway.close();
		hibernate.close();
	}

	static boolean writesOf(Operation o) {
		return o.name().equals("insert") || o.name().equals("update") || o.name().equals("delete");
	}

	/** A write measured with the database as it was: the insert before an update or a delete, the delete after */
	static Measure measureWrites(Provider p, List<Operation> operations, Operation o) {
		Operation insert = operations.stream().filter(x -> x.name().equals("insert")).findFirst().orElseThrow();
		Operation delete = operations.stream().filter(x -> x.name().equals("delete")).findFirst().orElseThrow();
		if (!o.name().equals("insert")) measure(p, insert);
		Measure m = measure(p, o);
		if (!o.name().equals("delete")) measure(p, delete);
		return m;
	}

	static Measure measure(Provider p, Operation o) {
		EntityManager em = p.factory().createEntityManager();
		try {
			p.reset().run();
			long start = System.nanoTime();
			o.run().accept(em);
			double ms = (System.nanoTime() - start) / 1e6;
			return new Measure(ms, p.trips().get());
		} catch (RuntimeException e) {
			throw new IllegalStateException(p.name() + ", " + o.name() + ": " + e.getMessage(), e);
		} finally {
			if (em.getTransaction().isActive()) em.getTransaction().rollback();
			em.close();
		}
	}

	static List<Order> range(EntityManager em, long last) {
		return em.createQuery("SELECT o FROM Order o WHERE o.orderKey <= :last", Order.class).setParameter("last", last).getResultList();
	}

	static void insert(EntityManager em, int writes) {
		Customer customer = em.find(Customer.class, 1);
		em.getTransaction().begin();
		for (int i = 1; i <= writes; i++) {
			Order o = new Order();
			o.orderKey = NEW + i;
			o.customer = customer;
			o.orderStatus = "O";
			o.totalPrice = new BigDecimal("100.00");
			o.orderDate = LocalDate.of(1998, 1, 1);
			o.orderPriority = "1-URGENT";
			o.clerk = "Clerk#000000001";
			o.shipPriority = 0;
			o.comment = "T4";
			em.persist(o);
			for (int n = 1; n <= 4; n++) {
				LineItem l = new LineItem();
				l.orderKey = o.orderKey;
				l.lineNumber = n;
				l.partKey = 1;
				l.suppKey = 2;
				l.quantity = new BigDecimal("1.00");
				l.extendedPrice = new BigDecimal("25.00");
				l.discount = BigDecimal.ZERO;
				l.tax = BigDecimal.ZERO;
				l.returnFlag = "N";
				l.lineStatus = "O";
				l.shipDate = LocalDate.of(1998, 1, 2);
				l.commitDate = LocalDate.of(1998, 1, 3);
				l.receiptDate = LocalDate.of(1998, 1, 4);
				l.shipInstruct = "NONE";
				l.shipMode = "MAIL";
				l.comment = "T4";
				em.persist(l);
			}
		}
		em.getTransaction().commit();
	}

	static void update(EntityManager em) {
		em.getTransaction().begin();
		for (Order o : em.createQuery("SELECT o FROM Order o WHERE o.orderKey > :new", Order.class).setParameter("new", NEW).getResultList()) {
			o.comment = "T4 updated";
		}
		em.getTransaction().commit();
	}

	static void delete(EntityManager em) {
		em.getTransaction().begin();
		for (LineItem l : em.createQuery("SELECT l FROM LineItem l WHERE l.orderKey > :new", LineItem.class).setParameter("new", NEW).getResultList()) {
			em.remove(l);
		}
		em.flush();
		for (Order o : em.createQuery("SELECT o FROM Order o WHERE o.orderKey > :new", Order.class).setParameter("new", NEW).getResultList()) {
			em.remove(o);
		}
		em.getTransaction().commit();
	}

	/** What a run that failed may have left (by Hibernate: SQL is not sent through the gateway) */
	static void cleanUp(EntityManager em) {
		em.getTransaction().begin();
		em.createNativeQuery("DELETE FROM lineitem WHERE l_orderkey > " + NEW).executeUpdate();
		em.createNativeQuery("DELETE FROM orders WHERE o_orderkey > " + NEW).executeUpdate();
		em.getTransaction().commit();
	}

	static Map<String, String> options(String[] args) {
		Map<String, String> out = new HashMap<>();
		for (int i = 0; i + 1 < args.length; i += 2) {
			if (args[i].startsWith("--")) out.put(args[i].substring(2), args[i + 1]);
		}
		return out;
	}
}
