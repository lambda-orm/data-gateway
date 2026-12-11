package io.github.lambdaorm.gateway.jpa.adapter;

import io.github.lambdaorm.gateway.jpa.core.application.SessionFactory;
import io.github.lambdaorm.gateway.jpa.core.domain.PersistenceError;
import jakarta.persistence.LockModeType;
import jakarta.persistence.NamedQueries;
import jakarta.persistence.NamedQuery;
import jakarta.persistence.QueryHint;
import java.util.ArrayList;
import java.util.Collection;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

/**
 * The named queries of a unit (§5.5 of the analysis): the {@code @NamedQuery} of its classes, each planned when the
 * factory is created (a query that is not valid fails there, not in its first run; two with a name, too), and those
 * {@code addNamedQuery} adds.
 */
public final class NamedQueryRegistry {
	/**
	 * A named query.
	 *
	 * @param name its name
	 * @param query its JPQL
	 * @param hints its hints
	 * @param lockMode its lock mode, or null
	 * @param resultClass its class of results (3.2), or null
	 */
	public record Named(String name, String query, Map<String, Object> hints, LockModeType lockMode, Class<?> resultClass) {
	}

	private final Map<String, Named> byName = new ConcurrentHashMap<>();

	/**
	 * @param classes the classes of the unit
	 * @param sessions the factory of sessions: it plans them
	 * @throws PersistenceError (MODEL) with every problem found
	 */
	public NamedQueryRegistry(Collection<Class<?>> classes, SessionFactory sessions) {
		List<String> problems = new ArrayList<>();
		for (Class<?> c : classes) {
			List<NamedQuery> all = new ArrayList<>();
			if (c.isAnnotationPresent(NamedQuery.class)) all.add(c.getAnnotation(NamedQuery.class));
			if (c.isAnnotationPresent(NamedQueries.class)) all.addAll(List.of(c.getAnnotation(NamedQueries.class).value()));
			for (NamedQuery q : all) {
				if (byName.containsKey(q.name())) {
					problems.add(c.getName() + ": @NamedQuery " + q.name() + " twice");
					continue;
				}
				try {
					sessions.plan(q.query());
				} catch (PersistenceError e) {
					problems.add(c.getName() + ": @NamedQuery " + q.name() + ": " + e.getMessage());
					continue;
				}
				Map<String, Object> hints = new LinkedHashMap<>();
				for (QueryHint h : q.hints()) hints.put(h.name(), h.value());
				byName.put(q.name(), new Named(q.name(), q.query(), Map.copyOf(hints), q.lockMode() == LockModeType.NONE ? null : q.lockMode(), resultClass(q)));
			}
		}
		if (!problems.isEmpty()) throw new PersistenceError(PersistenceError.Kind.MODEL, "the named queries:\n  " + String.join("\n  ", problems));
	}

	/** The resultClass of a @NamedQuery of 3.2 (not in 3.1) */
	private static Class<?> resultClass(NamedQuery q) {
		try {
			Object c = NamedQuery.class.getMethod("resultClass").invoke(q);
			return c instanceof Class<?> type && type != void.class && type != Object.class ? type : null;
		} catch (ReflectiveOperationException e) {
			return null;
		}
	}

	/**
	 * @param name its name
	 * @return the named query
	 * @throws IllegalArgumentException when the unit has none of that name
	 */
	public Named get(String name) {
		Named n = byName.get(name);
		if (n == null) throw new IllegalArgumentException("the persistence unit has no named query " + name + " (it has " + byName.keySet() + ")");
		return n;
	}

	/** @return every named query */
	public Collection<Named> all() {
		return byName.values();
	}

	/**
	 * @param named a named query to add (or to replace)
	 */
	public void add(Named named) {
		byName.put(named.name(), named);
	}

	/**
	 * A query of a named one, with its hints and its lock mode.
	 *
	 * @param <X> the class of its results
	 * @param query a query of its JPQL
	 * @param named the named query
	 * @return the query
	 */
	public static <X> GatewayQuery<X> apply(GatewayQuery<X> query, Named named) {
		named.hints().forEach(query::setHint);
		if (named.lockMode() != null) query.setLockMode(named.lockMode());
		return query;
	}
}
