package lab.shop;

import lab.shop.lab.LabRunner;
import org.springframework.boot.SpringApplication;
import org.springframework.context.ConfigurableApplicationContext;

/**
 * The lab: the shop on the provider of -Dlab.provider (gateway, the default, or hibernate; its Spring profile), its
 * scenarios run against it (LabRunner), their results in results/&lt;run&gt;.json (-Dlab.run, by default the
 * provider). On the gateway, the database is brought to the schema first (push); its transactions are those of
 * LAB_TRANSACTIONS (auto, the default of the provider, script or interactive).
 */
public final class Main {
	private Main() {
	}

	public static void main(String[] args) throws Exception {
		String provider = System.getProperty("lab.provider", "gateway");
		if ("gateway".equals(provider)) Class.forName("lab.shop.gateway.SchemaPush").getMethod("push").invoke(null);
		SpringApplication app = new SpringApplication(ShopApplication.class);
		app.setAdditionalProfiles(provider);
		int code;
		try (ConfigurableApplicationContext context = app.run(args)) {
			code = context.getBean(LabRunner.class).runAll(System.getProperty("lab.run", provider));
		}
		System.exit(code);
	}
}
