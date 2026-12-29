package io.github.lambdaorm.gateway.jpa.core.application;

import io.github.lambdaorm.gateway.jpa.core.application.port.EntityMetadata;
import io.github.lambdaorm.gateway.jpa.core.application.port.Gateway;
import io.github.lambdaorm.gateway.jpa.core.domain.EntityDescriptor;
import io.github.lambdaorm.gateway.jpa.core.domain.EntityModel;
import io.github.lambdaorm.gateway.jpa.core.domain.PersistenceError;
import io.github.lambdaorm.gateway.jpa.core.domain.Scope;
import java.util.ArrayList;
import java.util.Collection;
import java.util.Collections;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.WeakHashMap;
import java.util.concurrent.locks.ReentrantLock;

/**
 * The sessions of a persistence unit: its entity classes, checked against the domain of the gateway when it is created,
 * and the ports it runs on. Its methods can be called from several threads (virtual ones too: no monitor is held while
 * waiting).
 */
public final class SessionFactory {
	private final Gateway gateway;
	private final EntityModel model;
	private final Scope scope;
	/** what the source of each entity can do, by its name (empty: the gateway doesn't say it) */
	private final Map<String, io.github.lambdaorm.gateway.jpa.core.domain.SourceCapabilities> capabilities;
	private final Set<Session> sessions = Collections.newSetFromMap(new WeakHashMap<>());
	private final ReentrantLock lock = new ReentrantLock();
	private volatile boolean open = true;
	/** 0: not said */
	private volatile int batchSize;
	private volatile boolean logValues;
	private volatile java.util.function.Function<PersistenceError, RuntimeException> translator = e -> e;
	/** the plans of the statements of JPQL, the last used ones (an LRU) */
	private final Map<String, QueryPlan> plans = new java.util.LinkedHashMap<>(64, 0.75f, true) {
		private static final long serialVersionUID = 1L;

		@Override
		protected boolean removeEldestEntry(Map.Entry<String, QueryPlan> eldest) {
			return size() > 500;
		}
	};
	/** the entities of the domain of each view sessions work in, read from the gateway the first time */
	private final java.util.concurrent.ConcurrentHashMap<String, java.util.Set<String>> views = new java.util.concurrent.ConcurrentHashMap<>();

	private SessionFactory(Gateway gateway, EntityModel model, Scope scope,
			Map<String, io.github.lambdaorm.gateway.jpa.core.domain.SourceCapabilities> capabilities) {
		this.gateway = gateway;
		this.model = model;
		this.scope = scope;
		this.capabilities = capabilities;
	}

	/**
	 * @param gateway the port to the gateway
	 * @param metadata the port to the metadata of the classes
	 * @param classes the entity classes
	 * @param scope the stage and view of its sessions
	 * @return the factory
	 * @throws PersistenceError of kind MODEL when the classes are not the domain of the gateway
	 */
	public static SessionFactory create(Gateway gateway, EntityMetadata metadata, Collection<Class<?>> classes, Scope scope) {
		return create(gateway, metadata, classes, scope, false);
	}

	/**
	 * @param gateway the port to the gateway
	 * @param metadata the port to the metadata of the classes
	 * @param classes the entity classes
	 * @param scope the stage and view of its sessions
	 * @param lenient a class whose entity is not in the domain is left out, not an error: using it fails
	 * @return the factory
	 * @throws PersistenceError of kind MODEL when the classes are not the domain of the gateway
	 */
	public static SessionFactory create(Gateway gateway, EntityMetadata metadata, Collection<Class<?>> classes, Scope scope, boolean lenient) {
		List<EntityDescriptor> descriptors = new ArrayList<>();
		for (Class<?> type : classes) descriptors.add(metadata.describe(type));
		List<io.github.lambdaorm.gateway.jpa.core.domain.DomainEntity> domain = gateway.entities();
		// the entity names of JPA (@Entity(name)), which JPQL uses, before the association names them as the domain
		Map<Class<?>, String> jpaNames = new java.util.HashMap<>();
		for (EntityDescriptor d : descriptors) {
			if (d != null && d.name() != null) jpaNames.put(d.type(), d.name());
		}
		// a class that names its table, or whose entity is not in the domain: associated by the mapping (P1a)
		if (MappingResolver.needed(descriptors, domain)) {
			descriptors = MappingResolver.resolve(descriptors, domain, gateway.mappings(scope == null ? null : scope.stage()));
		}
		EntityModel model = EntityModel.of(descriptors, domain, lenient);
		for (io.github.lambdaorm.gateway.jpa.core.domain.EntityType t : model.entities()) t.jpaName(jpaNames.get(t.type()));
		System.Logger log = System.getLogger("io.github.lambdaorm.gateway.jpa");
		for (String warning : model.warnings()) log.log(System.Logger.Level.WARNING, warning);
		for (io.github.lambdaorm.gateway.jpa.core.domain.EntityType t : model.entities()) t.callbacks(metadata.callbacks(t.type()));
		Map<String, io.github.lambdaorm.gateway.jpa.core.domain.SourceCapabilities> capabilities = capabilities(gateway);
		for (String warning : capabilityWarnings(model, capabilities)) log.log(System.Logger.Level.WARNING, warning);
		for (String warning : permissionWarnings(gateway, model, scope == null ? null : scope.view())) log.log(System.Logger.Level.WARNING, warning);
		return new SessionFactory(gateway, model, scope == null ? Scope.none() : scope, capabilities);
	}

	/** What the sources can do; a gateway that doesn't say it (or fails to) leaves it empty: nothing is checked */
	private static Map<String, io.github.lambdaorm.gateway.jpa.core.domain.SourceCapabilities> capabilities(Gateway gateway) {
		try {
			return Map.copyOf(gateway.capabilities());
		} catch (RuntimeException e) {
			return Map.of();
		}
	}

	/**
	 * The entities of the model on a source without transactions: a commit that writes them in several statements is
	 * not atomic (a warning: an application may only read them, or write one row at a time).
	 *
	 * @param model the entities
	 * @param capabilities what the source of each one can do
	 * @return a warning for each such entity
	 */
	static List<String> capabilityWarnings(EntityModel model, Map<String, io.github.lambdaorm.gateway.jpa.core.domain.SourceCapabilities> capabilities) {
		List<String> warnings = new ArrayList<>();
		for (io.github.lambdaorm.gateway.jpa.core.domain.EntityType t : model.entities()) {
			io.github.lambdaorm.gateway.jpa.core.domain.SourceCapabilities c = capabilities.get(t.name());
			if (c != null && !c.transactions()) {
				warnings.add(t.name() + " is on " + c.where() + ", without transactions: a commit that writes it in several statements is not atomic");
			}
		}
		return warnings;
	}

	/**
	 * The checks against the permissions of the credential (P10, level 3), warnings and not errors (an application may
	 * use an entity only to read it): what gateway doesn't say (or fails to) is not checked.
	 */
	private static List<String> permissionWarnings(Gateway gateway, EntityModel model, String view) {
		Map<String, io.github.lambdaorm.gateway.jpa.core.domain.EntityAccess> access;
		List<io.github.lambdaorm.gateway.jpa.core.domain.DomainEntity> domain = null;
		try {
			access = gateway.access();
		} catch (RuntimeException e) {
			access = Map.of();
		}
		if (view != null) {
			try {
				domain = gateway.entities(view);
			} catch (RuntimeException e) {
				domain = null;
			}
		}
		return permissionWarnings(model, access, view, domain);
	}

	/**
	 * @param model the entities
	 * @param access what the credential may do with each entity ({@code *}: every one); empty: not checked
	 * @param view the view of the unit, or null
	 * @param domain the entities of its domain, with the properties it shows; null: not checked
	 * @return a warning for an entity the credential can't write (or read), and for a mapped property the view hides
	 */
	static List<String> permissionWarnings(EntityModel model, Map<String, io.github.lambdaorm.gateway.jpa.core.domain.EntityAccess> access, String view,
			List<io.github.lambdaorm.gateway.jpa.core.domain.DomainEntity> domain) {
		List<String> warnings = new ArrayList<>();
		Map<String, io.github.lambdaorm.gateway.jpa.core.domain.DomainEntity> shown = new java.util.HashMap<>();
		if (domain != null) for (io.github.lambdaorm.gateway.jpa.core.domain.DomainEntity e : domain) shown.put(e.name(), e);
		for (io.github.lambdaorm.gateway.jpa.core.domain.EntityType t : model.entities()) {
			if (!access.isEmpty()) {
				io.github.lambdaorm.gateway.jpa.core.domain.EntityAccess a = access.getOrDefault(t.name(), access.get("*"));
				if (a == null || !a.read() && !a.write()) {
					warnings.add(t.name() + ": the credential of the connection can't read nor write it");
				} else if (!a.write()) {
					warnings.add(t.name() + " is read-only for the credential of the connection: a persist, merge or remove of it fails at the commit");
				}
			}
			if (domain != null) {
				io.github.lambdaorm.gateway.jpa.core.domain.DomainEntity e = shown.get(t.name());
				if (e == null) {
					warnings.add(t.name() + " is not in the view " + view + ": using it there fails");
					continue;
				}
				for (io.github.lambdaorm.gateway.jpa.core.domain.Attribute attribute : t.attributes()) {
					if (!e.properties().containsKey(attribute.name())) {
						warnings.add(t.name() + "." + attribute.name() + " is hidden by the view " + view + ": it is read as null and never written");
					}
				}
			}
		}
		return warnings;
	}

	/**
	 * @param entity an entity of λORM
	 * @return what its source can do, or null when the gateway doesn't say it
	 */
	io.github.lambdaorm.gateway.jpa.core.domain.SourceCapabilities capabilities(String entity) {
		return capabilities.get(entity);
	}

	EntityModel model() {
		return model;
	}

	Gateway gateway() {
		return gateway;
	}

	/**
	 * @param view a view (a {@code view.role}), or null: the one of the connection
	 * @return which entities of λORM its domain has (every one for null)
	 */
	java.util.function.Predicate<String> view(String view) {
		if (view == null || view.equals(scope.view())) return entity -> true;
		java.util.Set<String> entities = views.computeIfAbsent(view, v -> {
			java.util.Set<String> names = new java.util.HashSet<>();
			for (io.github.lambdaorm.gateway.jpa.core.domain.DomainEntity e : gateway.entities(v)) names.add(e.name());
			return names;
		});
		return entities::contains;
	}

	/**
	 * @param jpql a statement of JPQL
	 * @return its plan: made once, kept (the last 500)
	 * @throws PersistenceError ARGUMENT when it is not valid, UNSUPPORTED when λORM can't do it yet
	 */
	public QueryPlan plan(String jpql) {
		lock.lock();
		try {
			QueryPlan plan = plans.get(jpql);
			if (plan != null) return plan;
		} finally {
			lock.unlock();
		}
		QueryPlan plan = JpqlPlanner.plan(model, jpql);
		lock.lock();
		try {
			plans.put(jpql, plan);
		} finally {
			lock.unlock();
		}
		return plan;
	}

	/** @return the log of the queries shows their values (lambdaorm.gateway.logValues; masked by default) */
	public boolean logValues() {
		return logValues;
	}

	/** @param logValues the log of the queries shows their values */
	public void logValues(boolean logValues) {
		this.logValues = logValues;
	}

	/** How a transaction of a session runs on the gateway (lambdaorm.gateway.transactions) */
	public enum TransactionMode {
		/** its writes in one script at the commit, without opening anything in the gateway */
		SCRIPT,
		/** an interactive transaction of the gateway (G1) from its begin: flush writes, queries see what it wrote */
		INTERACTIVE,
		/**
		 * as SCRIPT, until the semantics needs more: a flush, a query with changes pending, or a persist of an entity whose
		 * id the source generates (IDENTITY: the id is there after persist, as on JDBC) opens an interactive one (by
		 * default; on a gateway without interactive transactions, SCRIPT)
		 */
		AUTO
	}

	private volatile TransactionMode transactions = TransactionMode.AUTO;

	/** @return how the transactions of its sessions run on the gateway */
	public TransactionMode transactions() {
		return transactions;
	}

	/** @param mode how the transactions of its sessions run on the gateway */
	public void transactions(TransactionMode mode) {
		this.transactions = mode == null ? TransactionMode.AUTO : mode;
	}

	/**
	 * AUTO on a gateway that has no interactive transactions (disabled, older than 9.6, or the credential without the
	 * action transaction): its sessions go on as SCRIPT, with a warning
	 *
	 * @param why the error of the gateway
	 */
	void interactiveUnavailable(String why) {
		if (transactions != TransactionMode.AUTO) return;
		transactions = TransactionMode.SCRIPT;
		System.getLogger("io.github.lambdaorm.gateway.jpa").log(System.Logger.Level.WARNING, "lambdaorm.gateway.transactions=auto: the gateway opens no interactive "
			+ "transaction (" + why + "): the transactions are scripts (an IDENTITY id is there at the commit; a query doesn't see what the transaction "
			+ "wrote)");
	}

	/**
	 * @param lazy a relation to one LAZY isn't read with its entity (lambdaorm.gateway.lazyToOne; false by default): it is
	 *     null until a JOIN FETCH, an entity graph or {@code load} reads it
	 */
	public void lazyToOne(boolean lazy) {
		model.lazyToOne(lazy);
	}

	/** @return how many collections not read a read reads at once (lambdaorm.gateway.batchSize) */
	public int batchSize() {
		return batchSize == 0 ? 50 : batchSize;
	}

	/**
	 * @param again the relation was already read so: the application goes over a list
	 * @return how many to read at once: those said; if not, 50 the first time and then 1 000 (the most values Oracle takes in a
	 *     list), since a request more takes longer than its rows
	 */
	int batchSize(boolean again) {
		return batchSize == 0 && again ? 1000 : batchSize();
	}

	/** @param batchSize how many collections not read a read reads at once (1: one at a time) */
	public void batchSize(int batchSize) {
		this.batchSize = Math.max(1, batchSize);
	}

	/**
	 * @param translator the errors of the core as the application expects them (the exceptions of JPA): those the
	 *     collections not read throw, outside of a call of the adapter
	 */
	public void translator(java.util.function.Function<PersistenceError, RuntimeException> translator) {
		this.translator = translator;
	}

	RuntimeException translate(PersistenceError e) {
		return translator.apply(e);
	}

	/** @return the entity model */
	public EntityModel entityModel() {
		return model;
	}

	/** @return the stage and view of its sessions */
	public Scope scope() {
		return scope;
	}

	/** @return a new session, on its scope */
	public Session open() {
		return open(scope);
	}

	/**
	 * @param scope the stage and view of the session
	 * @return a new session
	 */
	public Session open(Scope scope) {
		if (!open) throw new PersistenceError(PersistenceError.Kind.STATE, "the factory is closed");
		Session session = new Session(this, scope);
		lock.lock();
		try {
			sessions.add(session);
		} finally {
			lock.unlock();
		}
		return session;
	}

	void closed(Session session) {
		lock.lock();
		try {
			sessions.remove(session);
		} finally {
			lock.unlock();
		}
	}

	/**
	 * @param entity an entity
	 * @param relation a relation, or null for the entity
	 * @return a session of the factory manages the entity and has read the relation
	 */
	public boolean isLoaded(Object entity, String relation) {
		lock.lock();
		try {
			for (Session s : sessions) {
				if (s.isOpen() && s.manages(entity)) return s.isLoaded(entity, relation);
			}
			return false;
		} finally {
			lock.unlock();
		}
	}

	/**
	 * Reads a relation not read yet of an entity of an open session of the factory (3.2 PersistenceUnitUtil.load).
	 *
	 * @param entity the entity
	 * @param relation the name of its field
	 * @throws PersistenceError (LAZY) when no open session manages the entity
	 */
	public void load(Object entity, String relation) {
		Session owner = null;
		lock.lock();
		try {
			for (Session s : sessions) {
				if (s.isOpen() && s.manages(entity)) owner = s;
			}
		} finally {
			lock.unlock();
		}
		if (owner == null) throw new PersistenceError(PersistenceError.Kind.LAZY, "no open EntityManager manages the entity: " + io.github.lambdaorm.gateway.jpa.core.domain.Reference.text(entity));
		owner.load(entity, relation);
	}

	/** @return it is open */
	public boolean isOpen() {
		return open;
	}

	/** Closes it: no more sessions */
	public void close() {
		if (!open) throw new PersistenceError(PersistenceError.Kind.STATE, "the factory is closed");
		open = false;
	}
}
