package io.github.lambdaorm.gateway.jpa;

import io.github.lambdaorm.gateway.GatewayClient;
import io.github.lambdaorm.gateway.GatewayOptions;
import jakarta.persistence.PersistenceException;
import java.util.Arrays;
import java.util.Collection;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * The properties of a persistence unit of the gateway, and an EntityManagerFactory without {@code persistence.xml}:
 *
 * <pre>{@code
 * EntityManagerFactory emf = GatewayPersistence.createEntityManagerFactory(
 *     Map.of(GatewayPersistence.URL, "http://localhost:9291/lab", GatewayPersistence.API_KEY, "${env.LAB_API_KEY}"),
 *     Country.class, State.class);
 * }</pre>
 *
 * A value {@code ${env.NAME}} is the variable of the environment NAME: a credential is not written in the file.
 */
public final class GatewayPersistence {
	/** the connection of the gateway: {@code http://host:port/schema} (or ws://, a MCP url…, as the Java client takes it) */
	public static final String URL = "lambdaorm.gateway.url";
	/** an API key of the schema */
	public static final String API_KEY = "lambdaorm.gateway.apiKey";
	/** a bearer token */
	public static final String TOKEN = "lambdaorm.gateway.token";
	/** the view of the schema (a view.role) the queries run with */
	public static final String VIEW = "lambdaorm.gateway.view";
	/** the stage of the schema the queries run on */
	public static final String STAGE = "lambdaorm.gateway.stage";
	/** a {@link GatewayClient} already connected, instead of {@link #URL}: the factory doesn't close it */
	public static final String CLIENT = "lambdaorm.gateway.client";

	private static final Pattern ENV = Pattern.compile("\\$\\{env\\.([A-Za-z_][A-Za-z0-9_]*)}");

	private GatewayPersistence() {
	}

	/**
	 * An EntityManagerFactory on the gateway, without persistence.xml.
	 *
	 * @param properties {@link #URL} (or {@link #CLIENT}), and {@link #API_KEY}, {@link #TOKEN}, {@link #VIEW},
	 *     {@link #STAGE}
	 * @param classes the entity classes
	 * @return the factory, its entity classes checked against the domain of the gateway
	 */
	public static GatewayEntityManagerFactory createEntityManagerFactory(Map<String, ?> properties, Class<?>... classes) {
		return create(properties, Arrays.asList(classes));
	}

	/**
	 * An EntityManagerFactory on a connection to the gateway.
	 *
	 * @param client the connection: the factory doesn't close it
	 * @param classes the entity classes
	 * @return the factory, its entity classes checked against the domain of the gateway
	 */
	public static GatewayEntityManagerFactory createEntityManagerFactory(GatewayClient client, Class<?>... classes) {
		return create(Map.of(CLIENT, client), Arrays.asList(classes));
	}

	static GatewayEntityManagerFactory create(Map<String, ?> given, Collection<Class<?>> classes) {
		Map<String, Object> properties = new LinkedHashMap<>();
		given.forEach((key, value) -> properties.put(key, value instanceof String text ? expand(text) : value));
		Object supplied = properties.get(CLIENT);
		GatewayClient client;
		boolean owns;
		if (supplied instanceof GatewayClient c) {
			client = c;
			owns = false;
		} else {
			Object url = properties.get(URL);
			if (url == null || url.toString().isBlank()) throw new PersistenceException("the persistence unit has no " + URL);
			GatewayOptions.Builder options = GatewayOptions.builder();
			if (properties.get(API_KEY) != null) options.apiKey(properties.get(API_KEY).toString());
			if (properties.get(TOKEN) != null) options.token(properties.get(TOKEN).toString());
			client = GatewayClient.connect(url.toString(), options.build());
			owns = true;
		}
		try {
			Model model = Model.of(classes, client.schema().entities());
			properties.remove(CLIENT);
			properties.remove(API_KEY);
			properties.remove(TOKEN);
			return new GatewayEntityManagerFactory(client, owns, model, properties);
		} catch (RuntimeException e) {
			if (owns) client.close();
			if (e instanceof PersistenceException) throw e;
			throw new PersistenceException("the domain of the gateway can't be read: " + e.getMessage(), e);
		}
	}

	/** {@code ${env.NAME}} in a text: the variable of the environment */
	static String expand(String text) {
		Matcher m = ENV.matcher(text);
		StringBuilder out = new StringBuilder();
		while (m.find()) {
			String value = System.getenv(m.group(1));
			if (value == null) throw new PersistenceException("the variable of the environment " + m.group(1) + " is not set");
			m.appendReplacement(out, Matcher.quoteReplacement(value));
		}
		m.appendTail(out);
		return out.toString();
	}
}
