package lab.shop.gateway;

import io.github.lambdaorm.gateway.AdminClient;
import java.util.Map;

/** The database brought to the schema of the shop (push), by the administration of the gateway: only on the gateway */
public final class SchemaPush {
	private SchemaPush() {
	}

	public static void push() {
		AdminClient management = new AdminClient(System.getenv().getOrDefault("DATA_GATEWAY_ADMIN_URL", "http://127.0.0.1:19592"));
		management.login(AdminClient.apiKey(System.getenv("SHOP_API_KEY")));
		try {
			management.command("shop", "push", Map.of("stage", "default"));
		} finally {
			management.logout();
		}
	}
}
