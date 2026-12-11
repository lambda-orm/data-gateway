package io.github.lambdaorm.gateway.jpa;

import static io.github.lambdaorm.gateway.jpa.adapter.JakartaErrors.call;

import io.github.lambdaorm.gateway.GatewayClient;
import io.github.lambdaorm.gateway.jpa.adapter.Bootstrap;
import java.util.Arrays;
import java.util.Map;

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
	public static final String URL = Bootstrap.URL;
	/** an API key of the schema */
	public static final String API_KEY = Bootstrap.API_KEY;
	/** a bearer token */
	public static final String TOKEN = Bootstrap.TOKEN;
	/** the view of the schema (a view.role) the queries run with */
	public static final String VIEW = Bootstrap.VIEW;
	/** the stage of the schema the queries run on */
	public static final String STAGE = Bootstrap.STAGE;
	/** a {@link GatewayClient} already connected, instead of {@link #URL}: the factory doesn't close it */
	public static final String CLIENT = Bootstrap.CLIENT;

	private GatewayPersistence() {
	}

	/**
	 * @param properties {@link #URL} (or {@link #CLIENT}), and {@link #API_KEY}, {@link #TOKEN}, {@link #VIEW},
	 *     {@link #STAGE}
	 * @param classes the entity classes
	 * @return the factory, its entity classes checked against the domain of the gateway
	 */
	public static GatewayEntityManagerFactory createEntityManagerFactory(Map<String, ?> properties, Class<?>... classes) {
		return new GatewayEntityManagerFactory("gateway", call(() -> Bootstrap.create(properties, Arrays.asList(classes))));
	}

	/**
	 * @param client the connection: the factory doesn't close it
	 * @param classes the entity classes
	 * @return the factory, its entity classes checked against the domain of the gateway
	 */
	public static GatewayEntityManagerFactory createEntityManagerFactory(GatewayClient client, Class<?>... classes) {
		return createEntityManagerFactory(Map.of(CLIENT, client), classes);
	}
}
