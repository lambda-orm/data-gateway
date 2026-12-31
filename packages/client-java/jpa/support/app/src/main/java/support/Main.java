package support;

import io.github.lambdaorm.gateway.AdminClient;
import io.github.lambdaorm.gateway.GatewayClient;
import jakarta.persistence.EntityManagerFactory;
import jakarta.persistence.Persistence;
import java.nio.file.Path;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.math.BigDecimal;
import java.util.HashMap;
import java.util.Map;

/** What the provider of JPA supports, by running it on a gateway (support.sh): each feature with its cases, to a JSON */
public final class Main {
	static String url;
	static EntityManagerFactory emf;
	static GatewayClient client;

	private Main() {
	}

	static EntityManagerFactory factory(String unit, String... properties) {
		Map<String, Object> all = new HashMap<>();
		all.put("lambdaorm.gateway.url", url);
		for (int i = 0; i < properties.length; i += 2) all.put(properties[i], properties[i + 1]);
		return Persistence.createEntityManagerFactory(unit, all);
	}

	public static void main(String[] args) throws Exception {
		String jpa = args[0];
		url = System.getenv().getOrDefault("DATA_GATEWAY_URL", "http://127.0.0.1:19493") + "/support";
		AdminClient management = new AdminClient(System.getenv().getOrDefault("DATA_GATEWAY_ADMIN_URL", "http://127.0.0.1:19494"));
		management.login(AdminClient.apiKey(System.getenv("SUPPORT_API_KEY")));
		management.command("support", "push", Map.of("stage", "default"));
		management.logout();
		emf = factory("support");
		client = emf.unwrap(GatewayClient.class);
		fixture();
		Matrix m = new Matrix();
		Mapping.run(m);
		Context.run(m);
		Jpql.run(m);
		Criteria.run(m);
		Others.run(m);
		// the API of 3.2 (Version32 is not compiled with 3.1)
		if ("3.2".equals(jpa)) Class.forName("support.Version32").getDeclaredMethod("run", Matrix.class).invoke(null, m);
		emf.close();
		m.write(Path.of(args[1]), jpa);
		System.out.println(m.failed == 0 ? "ALL OK: " + m.size() + " cases" : m.failed + " FAILED of " + m.size());
		System.exit(m.failed == 0 ? 0 : 1);
	}

	/** three customers and three purchases: what the queries read; the other cases write other entities */
	private static void fixture() {
		for (String e : new String[] { "PurchaseTags", "Purchase", "Customer", "Courier", "Tag" }) {
			try {
				client.execute(e + ".deleteAll()");
			} catch (RuntimeException ignored) {
				// the name of the entity of links is the generator's: the database is new in each run anyway
			}
		}
		var em = emf.createEntityManager();
		em.getTransaction().begin();
		Model.Courier fast = new Model.Courier();
		fast.name = "fast";
		Model.Tag red = new Model.Tag("red");
		Model.Tag blue = new Model.Tag("blue");
		em.persist(fast);
		em.persist(red);
		em.persist(blue);
		Model.Customer ada = customer("ada", "ada@shop.test", "100.00", 10, LocalDate.of(2020, 1, 15), Model.Level.GOLD, "Cordoba", "5000");
		Model.Purchase one = ada.buy("10.50", 1, LocalDateTime.of(2026, 3, 4, 10, 20, 30));
		one.courier = fast;
		one.tags.add(red);
		one.tags.add(blue);
		ada.buy("20.00", 2, LocalDateTime.of(2026, 4, 5, 11, 30, 0)).tags.add(red);
		Model.Customer bob = customer("bob", "bob@shop.test", "50.50", 20, LocalDate.of(2021, 6, 30), Model.Level.BASIC, "Rosario", "2000");
		bob.buy("30.00", 3, LocalDateTime.of(2026, 5, 6, 12, 40, 0)).courier = fast;
		Model.Customer eve = customer("eve", null, "0.00", 30, LocalDate.of(2022, 12, 1), Model.Level.BASIC, "Cordoba", "5001");
		em.persist(ada);
		em.persist(bob);
		em.persist(eve);
		em.getTransaction().commit();
		em.close();
	}

	static Model.Customer customer(String name, String email, String credit, int score, LocalDate since, Model.Level level, String city, String zip) {
		Model.Customer c = new Model.Customer();
		c.name = name;
		c.email = email;
		c.credit = new BigDecimal(credit);
		c.score = score;
		c.since = since;
		c.level = level;
		c.address = new Model.Address(city, zip);
		return c;
	}
}
