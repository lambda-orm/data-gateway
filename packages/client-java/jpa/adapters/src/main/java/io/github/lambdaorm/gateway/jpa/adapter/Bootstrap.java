package io.github.lambdaorm.gateway.jpa.adapter;

import io.github.lambdaorm.gateway.GatewayClient;
import io.github.lambdaorm.gateway.GatewayOptions;
import io.github.lambdaorm.gateway.jpa.core.application.SessionFactory;
import io.github.lambdaorm.gateway.jpa.core.domain.PersistenceError;
import io.github.lambdaorm.gateway.jpa.core.domain.Scope;
import java.util.ArrayList;
import java.util.Collection;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * A persistence unit of the gateway, from its properties and its entity classes: the connection (the Java client), the
 * adapters of the ports of the core, and its SessionFactory. What the providers of each version of Jakarta Persistence
 * share.
 */
public final class Bootstrap {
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
	/** how many collections not read (LAZY) a read reads at once: 50 by default */
	public static final String BATCH_SIZE = "lambdaorm.gateway.batchSize";
	/** a relation to one LAZY isn't read with its entity: true or false (by default) */
	public static final String LAZY_TO_ONE = "lambdaorm.gateway.lazyToOne";
	/** the log of the queries (DEBUG of io.github.lambdaorm.gateway.jpa.query) shows their values: false by default */
	public static final String LOG_VALUES = "lambdaorm.gateway.logValues";
	/**
	 * how the classes are checked against the domain of the gateway: {@code strict} (by default: any difference is an
	 * error at the start) or {@code lenient} (a class whose entity is not in the domain is left out, and using it fails)
	 */
	public static final String VALIDATION = "lambdaorm.gateway.validation";
	/**
	 * the context of the trace of each request (W3C {@code traceparent}, G9): a {@code Supplier<String>}, or
	 * {@code opentelemetry} for the current span of OpenTelemetry
	 */
	public static final String TRACEPARENT = "lambdaorm.gateway.traceparent";
	/**
	 * how a transaction runs on the gateway: {@code script} (by default: its writes in one script at the commit),
	 * {@code interactive} (an interactive transaction of the gateway from its begin: flush writes, queries see what it
	 * wrote; gateway ≥ 9.6 with transactions.enabled and the action transaction) or {@code auto} (a script, until a flush or
	 * a query with changes pending opens an interactive one)
	 */
	public static final String TRANSACTIONS = "lambdaorm.gateway.transactions";
	/** a {@link GatewayClient} already connected, instead of {@link #URL}: the factory doesn't close it */
	public static final String CLIENT = "lambdaorm.gateway.client";

	private static final Pattern ENV = Pattern.compile("\\$\\{env\\.([A-Za-z_][A-Za-z0-9_]*)}");

	/**
	 * A persistence unit, created.
	 *
	 * @param sessions its sessions
	 * @param client its connection
	 * @param ownsClient the factory closes the connection
	 * @param properties its properties, without the credentials
	 */
	public record Unit(SessionFactory sessions, GatewayClient client, boolean ownsClient, Map<String, Object> properties, NamedQueryRegistry named) {
		/**
		 * @param metamodel the Metamodel to give: a new one of this class (the one of 3.1), or of its subclass (3.2)
		 * @return it, with the static metamodel of the classes filled
		 */
		public <M extends GatewayMetamodel> M metamodel(java.util.function.Function<io.github.lambdaorm.gateway.jpa.core.domain.EntityModel, M> metamodel) {
			M m = metamodel.apply(sessions.entityModel());
			m.populateStatic();
			return m;
		}

		/** Closes its sessions, and the connection when it is its own */
		public void close() {
			sessions.close();
			if (ownsClient) client.close();
		}

		/**
		 * @param properties the properties of a session (an EntityManager)
		 * @return its stage and view: those of the properties, else those of the unit
		 */
		public Scope scope(Map<String, ?> properties) {
			Object stage = properties == null ? null : properties.get(STAGE);
			Object view = properties == null ? null : properties.get(VIEW);
			Scope scope = sessions.scope();
			return new Scope(stage != null ? stage.toString() : scope.stage(), view != null ? view.toString() : scope.view());
		}
	}

	private Bootstrap() {
	}

	/**
	 * @param given the properties of the unit: {@link #URL} (or {@link #CLIENT}), {@link #API_KEY}, {@link #TOKEN},
	 *     {@link #VIEW}, {@link #STAGE}; a text {@code ${env.NAME}} is the variable of the environment
	 * @param classes the entity classes
	 * @return the unit, its classes checked against the domain of the gateway
	 */
	public static Unit create(Map<String, ?> given, Collection<Class<?>> classes) {
		Map<String, Object> properties = new LinkedHashMap<>();
		given.forEach((key, value) -> properties.put(key, value instanceof String text ? expand(text) : value));
		// the schema generation of JPA, when the unit asks for it (P1c, G10): before the classes are checked
		GatewaySchemaGeneration.run(properties, classes);
		Object supplied = properties.get(CLIENT);
		GatewayClient client;
		boolean owns;
		if (supplied instanceof GatewayClient c) {
			client = c;
			owns = false;
		} else {
			Object url = properties.get(URL);
			if (url == null || url.toString().isBlank()) throw new PersistenceError(PersistenceError.Kind.MODEL, "the persistence unit has no " + URL);
			// the context has one object for each entity: the rows can share theirs
			GatewayOptions.Builder options = GatewayOptions.builder().sharedObjects();
			if (properties.get(API_KEY) != null) options.apiKey(properties.get(API_KEY).toString());
			if (properties.get(TOKEN) != null) options.token(properties.get(TOKEN).toString());
			try {
				options.traceparent(Traceparents.of(properties.get(TRACEPARENT)));
			} catch (IllegalArgumentException e) {
				throw new PersistenceError(PersistenceError.Kind.MODEL, e.getMessage());
			}
			client = GatewayClient.connect(url.toString(), options.build());
			owns = true;
		}
		try {
			Object stage = properties.get(STAGE);
			Object view = properties.get(VIEW);
			Scope scope = new Scope(stage == null ? null : stage.toString(), view == null ? null : view.toString());
			Object validation = properties.get(VALIDATION);
			boolean lenient = validation != null && "lenient".equalsIgnoreCase(validation.toString().trim());
			if (validation != null && !lenient && !"strict".equalsIgnoreCase(validation.toString().trim())) {
				throw new PersistenceError(PersistenceError.Kind.MODEL, VALIDATION + " is strict or lenient, not " + validation);
			}
			OrmXml xml = properties.get(ORM_XML) instanceof OrmXml x ? x : null;
			SessionFactory sessions = SessionFactory.create(new ClientGateway(client), new JakartaAnnotations(classes, properties).xml(xml), classes, scope,
				lenient);
			Object transactions = properties.get(TRANSACTIONS);
			if (transactions != null) {
				try {
					sessions.transactions(SessionFactory.TransactionMode.valueOf(transactions.toString().trim().toUpperCase(java.util.Locale.ROOT)));
				} catch (IllegalArgumentException e) {
					throw new PersistenceError(PersistenceError.Kind.MODEL, TRANSACTIONS + " is script, interactive or auto, not " + transactions);
				}
			}
			properties.remove(CLIENT);
			properties.remove(API_KEY);
			properties.remove(TOKEN);
			sessions.translator(JakartaErrors::of);
			Object batch = properties.get(BATCH_SIZE);
			if (batch != null) sessions.batchSize(Integer.parseInt(batch.toString()));
			sessions.lazyToOne(Boolean.parseBoolean(String.valueOf(properties.get(LAZY_TO_ONE)).trim()));
			sessions.logValues(Boolean.parseBoolean(String.valueOf(properties.get(LOG_VALUES))));
			return new Unit(sessions, client, owns, properties, new NamedQueryRegistry(classes, sessions).xml(xml, sessions));
		} catch (RuntimeException e) {
			if (owns) client.close();
			throw e;
		}
	}

	/**
	 * A persistence unit of the META-INF/persistence.xml of the class path, when it is of this provider.
	 *
	 * @param name its name
	 * @param overrides the properties given to createEntityManagerFactory, or null
	 * @param provider the class name of the provider that asks
	 * @return the unit, or null when it is not there or is of another provider
	 */
	public static Unit fromPersistenceXml(String name, Map<?, ?> overrides, String provider) {
		ClassLoader loader = Thread.currentThread().getContextClassLoader();
		if (loader == null) loader = Bootstrap.class.getClassLoader();
		PersistenceXml.Unit unit = PersistenceXml.find(name, loader);
		if (unit == null) return null;
		Map<String, Object> properties = new LinkedHashMap<>(unit.properties());
		putAll(properties, overrides);
		Object declared = properties.getOrDefault("jakarta.persistence.provider", unit.provider());
		if (declared != null && !declared.toString().isBlank()) {
			if (!provider.equals(declared.toString())) return null;
		} else if (!properties.containsKey(URL) && !properties.containsKey(CLIENT)) {
			return null;
		}
		// its orm.xml (P12): over the annotations; the classes it declares are of the unit too
		List<String> names = new ArrayList<>(unit.classes());
		ormXml(properties, OrmXml.root(unit.file()), unit.mappingFiles(), loader, names);
		return create(properties, load(names, loader));
	}

	/** the property with the orm.xml of a unit, read (internal) */
	static final String ORM_XML = "lambdaorm.gateway.ormXml";

	/**
	 * Reads the orm.xml of a unit into its properties, and adds the classes it declares.
	 *
	 * @param properties the properties of the unit
	 * @param root the root of the unit, or null
	 * @param mappingFiles its mapping files
	 * @param loader its class loader
	 * @param classes its classes, to which those the XML declares are added
	 */
	public static void ormXml(Map<String, Object> properties, java.net.URL root, List<String> mappingFiles, ClassLoader loader, List<String> classes) {
		List<java.net.URL> files = OrmXml.files(root, mappingFiles == null ? List.of() : mappingFiles, loader);
		if (files.isEmpty()) return;
		OrmXml xml = OrmXml.read(files);
		for (String c : xml.classNames()) {
			if (!classes.contains(c)) classes.add(c);
		}
		properties.put(ORM_XML, xml);
	}

	/**
	 * @param properties where to put them
	 * @param map properties with keys of any type, or null
	 */
	public static void putAll(Map<String, Object> properties, Map<?, ?> map) {
		if (map == null) return;
		map.forEach((key, value) -> properties.put(String.valueOf(key), value));
	}

	/**
	 * @param names class names
	 * @param loader their class loader
	 * @return the classes
	 */
	public static List<Class<?>> load(Collection<String> names, ClassLoader loader) {
		List<Class<?>> classes = new ArrayList<>();
		for (String name : names) {
			try {
				classes.add(Class.forName(name, true, loader));
			} catch (ClassNotFoundException e) {
				throw new PersistenceError(PersistenceError.Kind.MODEL, "the class " + name + " of the persistence unit is not there", 0, e);
			}
		}
		return classes;
	}

	/** {@code ${env.NAME}} in a text: the variable of the environment */
	static String expand(String text) {
		Matcher m = ENV.matcher(text);
		StringBuilder out = new StringBuilder();
		while (m.find()) {
			String value = System.getenv(m.group(1));
			if (value == null) throw new PersistenceError(PersistenceError.Kind.MODEL, "the variable of the environment " + m.group(1) + " is not set");
			m.appendReplacement(out, Matcher.quoteReplacement(value));
		}
		m.appendTail(out);
		return out.toString();
	}
}
