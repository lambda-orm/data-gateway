package e2e;

import io.github.lambdaorm.gateway.AdminClient;
import io.github.lambdaorm.gateway.GatewayClient;
import jakarta.persistence.EntityManagerFactory;
import jakarta.persistence.Persistence;
import java.util.Map;

/**
 * The end-to-end program of the provider of JPA against a gateway (docker-compose.yaml): it brings the database
 * to the schema of the lab (push, by the administration of the gateway), and runs its parts. Each check prints ok or
 * FAIL; the exit code is the number of those that failed.
 */
public final class Main {
	static int failed;

	private Main() {
	}

	static void check(boolean ok, String what) {
		System.out.println((ok ? "ok   " : "FAIL ") + what);
		if (!ok) failed++;
	}

	public static void main(String[] args) {
		String url = System.getenv().getOrDefault("DATA_GATEWAY_URL", "http://127.0.0.1:19491");
		String admin = System.getenv().getOrDefault("DATA_GATEWAY_ADMIN_URL", "http://127.0.0.1:19492");
		String key = System.getenv("LAB_API_KEY");
		AdminClient management = new AdminClient(admin);
		management.login(AdminClient.apiKey(key));
		management.command("lab", "push", Map.of("stage", "default"));
		management.command("gen", "push", Map.of("stage", "default"));
		management.logout();
		EntityManagerFactory emf = Persistence.createEntityManagerFactory("lab", Map.of("lambdaorm.gateway.url", url + "/lab"));
		GatewayClient client = emf.unwrap(GatewayClient.class);
		System.out.println("== the basics");
		Basics.run(emf, client);
		System.out.println("== the mapping");
		Mapping.run(emf, client);
		System.out.println("== the queries");
		Queries.run(emf, client);
		if (emf.isOpen()) emf.close();
		System.out.println("== interactive transactions");
		Transactions.run(url, client);
		System.out.println("== the generated schema");
		EntityManagerFactory gen = Persistence.createEntityManagerFactory("gen", Map.of("lambdaorm.gateway.url", url + "/gen"));
		Generated.run(gen);
		System.out.println("== associated by the mapping");
		EntityManagerFactory intro = Persistence.createEntityManagerFactory("intro", Map.of("lambdaorm.gateway.url", url + "/intro"));
		Generated.byMapping(intro, gen);
		intro.close();
		gen.close();
		System.out.println(failed == 0 ? "ALL OK" : failed + " FAILED");
		System.exit(failed == 0 ? 0 : 1);
	}
}
