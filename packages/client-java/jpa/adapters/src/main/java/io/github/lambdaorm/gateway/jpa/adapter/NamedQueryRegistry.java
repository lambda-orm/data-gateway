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
 * {@code addNamedQuery} adds. Its named entity graphs too ({@code @NamedEntityGraph}, {@code addNamedEntityGraph}).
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
	 * @param literals the values of the literals of a query of Criteria ({@code addNamedQuery})
	 */
	public record Named(String name, String query, Map<String, Object> hints, LockModeType lockMode, Class<?> resultClass,
		Map<String, Object> literals) {
		/**
		 * A named query without literals.
		 *
		 * @param name its name
		 * @param query its JPQL
		 * @param hints its hints
		 * @param lockMode its lock mode, or null
		 * @param resultClass its class of results (3.2), or null
		 */
		public Named(String name, String query, Map<String, Object> hints, LockModeType lockMode, Class<?> resultClass) {
			this(name, query, hints, lockMode, resultClass, Map.of());
		}
	}

	/**
	 * A named call of a procedure ({@code @NamedStoredProcedureQuery}, P14).
	 *
	 * @param name its name
	 * @param procedure the name of the procedure in the domain of λORM
	 * @param parameters its parameters, in order
	 * @param resultClass the class of the entities of its rows, or null
	 * @param hints its hints
	 * @param unsupported what of it is not supported (its use fails, not the unit), or null
	 */
	public record NamedProcedure(String name, String procedure, List<jakarta.persistence.StoredProcedureParameter> parameters, Class<?> resultClass,
		Map<String, Object> hints, String unsupported) {
	}

	private final Map<String, Named> byName = new ConcurrentHashMap<>();
	private final Map<String, NamedProcedure> procedures = new ConcurrentHashMap<>();
	private final Map<String, GraphNode<?>> graphs = new ConcurrentHashMap<>();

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
		for (Class<?> c : classes) graphs(c, problems);
		for (Class<?> c : classes) {
			List<jakarta.persistence.NamedStoredProcedureQuery> all = new ArrayList<>();
			if (c.isAnnotationPresent(jakarta.persistence.NamedStoredProcedureQuery.class)) all.add(c.getAnnotation(jakarta.persistence.NamedStoredProcedureQuery.class));
			if (c.isAnnotationPresent(jakarta.persistence.NamedStoredProcedureQueries.class)) {
				all.addAll(List.of(c.getAnnotation(jakarta.persistence.NamedStoredProcedureQueries.class).value()));
			}
			for (jakarta.persistence.NamedStoredProcedureQuery q : all) {
				if (procedures.containsKey(q.name())) {
					problems.add(c.getName() + ": @NamedStoredProcedureQuery " + q.name() + " twice");
					continue;
				}
				procedure(q);
			}
		}
		if (!problems.isEmpty()) throw new PersistenceError(PersistenceError.Kind.MODEL, "the named queries:\n  " + String.join("\n  ", problems));
	}

	/** Registers a named call of a procedure (its annotation, or one of the orm.xml) */
	private void procedure(jakarta.persistence.NamedStoredProcedureQuery q) {
		// resultSetMappings (@SqlResultSetMapping) are not supported: its use fails, not the unit
		String unsupported = q.resultSetMappings().length > 0 ? "@NamedStoredProcedureQuery " + q.name() + ": resultSetMappings are not supported (resultClasses are)" : null;
		Map<String, Object> hints = new LinkedHashMap<>();
		for (QueryHint h : q.hints()) hints.put(h.name(), h.value());
		Class<?> result = q.resultClasses().length > 0 ? q.resultClasses()[0] : null;
		procedures.put(q.name(), new NamedProcedure(q.name(), q.procedureName(), List.of(q.parameters()), result, Map.copyOf(hints), unsupported));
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
		named.literals().forEach(query::literal);
		if (named.lockMode() != null) query.setLockMode(named.lockMode());
		return query;
	}

	// ---- entity graphs

	@SuppressWarnings({ "unchecked", "rawtypes" })
	private void graphs(Class<?> c, List<String> problems) {
		List<jakarta.persistence.NamedEntityGraph> all = new ArrayList<>();
		if (c.isAnnotationPresent(jakarta.persistence.NamedEntityGraph.class)) all.add(c.getAnnotation(jakarta.persistence.NamedEntityGraph.class));
		if (c.isAnnotationPresent(jakarta.persistence.NamedEntityGraphs.class)) {
			all.addAll(List.of(c.getAnnotation(jakarta.persistence.NamedEntityGraphs.class).value()));
		}
		for (jakarta.persistence.NamedEntityGraph g : all) {
			jakarta.persistence.Entity entity = c.getAnnotation(jakarta.persistence.Entity.class);
			String name = !g.name().isEmpty() ? g.name() : entity != null && !entity.name().isEmpty() ? entity.name() : c.getSimpleName();
			GraphNode graph = new GraphNode(name, c);
			Map<String, jakarta.persistence.NamedSubgraph> subgraphs = new LinkedHashMap<>();
			for (jakarta.persistence.NamedSubgraph sg : g.subgraphs()) subgraphs.put(sg.name(), sg);
			try {
				nodes(graph, g.attributeNodes(), subgraphs, 0);
			} catch (IllegalArgumentException e) {
				problems.add(c.getName() + ": @NamedEntityGraph " + name + ": " + e.getMessage());
				continue;
			}
			graphs.put(name, graph);
		}
	}

	@SuppressWarnings({ "unchecked", "rawtypes" })
	private static void nodes(jakarta.persistence.Subgraph graph, jakarta.persistence.NamedAttributeNode[] nodes,
		Map<String, jakarta.persistence.NamedSubgraph> subgraphs, int depth) {
		if (depth > 10) throw new IllegalArgumentException("subgraphs in a cycle");
		for (jakarta.persistence.NamedAttributeNode n : nodes) {
			if (n.subgraph().isEmpty()) {
				graph.addAttributeNodes(n.value());
				continue;
			}
			jakarta.persistence.NamedSubgraph sg = subgraphs.get(n.subgraph());
			if (sg == null) throw new IllegalArgumentException("no @NamedSubgraph " + n.subgraph());
			jakarta.persistence.Subgraph sub = sg.type() == void.class ? graph.addSubgraph(n.value()) : graph.addSubgraph(n.value(), sg.type());
			nodes(sub, sg.attributeNodes(), subgraphs, depth + 1);
		}
	}

	/**
	 * @param name the name of an entity graph
	 * @return the named entity graph, or null
	 */
	public GraphNode<?> graph(String name) {
		return graphs.get(name);
	}

	/**
	 * @param type an entity class
	 * @return its named entity graphs (and those of its superclasses)
	 */
	public List<GraphNode<?>> graphs(Class<?> type) {
		List<GraphNode<?>> list = new ArrayList<>();
		for (GraphNode<?> g : graphs.values()) {
			if (g.getClassType().isAssignableFrom(type)) list.add(g);
		}
		return list;
	}

	/** @return every named entity graph */
	public java.util.Collection<GraphNode<?>> allGraphs() {
		return graphs.values();
	}

	/**
	 * @param name its name
	 * @param graph an entity graph to add (a copy of it)
	 */
	public void addGraph(String name, GraphNode<?> graph) {
		graphs.put(name, graph.copy(name));
	}

	/**
	 * @param name the name of a {@code @NamedStoredProcedureQuery}
	 * @return it, or null
	 */
	public NamedProcedure procedure(String name) {
		return procedures.get(name);
	}

	/**
	 * The named queries of the orm.xml of the unit (P12): planned now; one of the name of an annotated one takes its place.
	 *
	 * @param xml the orm.xml, or null
	 * @param sessions the factory of sessions: it plans them
	 * @return this
	 */
	NamedQueryRegistry xml(OrmXml xml, SessionFactory sessions) {
		if (xml == null) return this;
		List<String> problems = new ArrayList<>();
		for (OrmXml.Query q : xml.queries) {
			try {
				sessions.plan(q.query());
			} catch (PersistenceError e) {
				problems.add("orm.xml: named-query " + q.name() + ": " + e.getMessage());
				continue;
			}
			LockModeType lock = q.lockMode() == null || q.lockMode().isBlank() ? null : LockModeType.valueOf(q.lockMode().trim());
			byName.put(q.name(), new Named(q.name(), q.query(), Map.copyOf(q.hints()), lock == LockModeType.NONE ? null : lock, null));
		}
		// its named calls of procedures: one of the name of an annotated one takes its place
		for (jakarta.persistence.NamedStoredProcedureQuery q : xml.procedures) procedure(q);
		if (!problems.isEmpty()) throw new PersistenceError(PersistenceError.Kind.MODEL, "the named queries:\n  " + String.join("\n  ", problems));
		return this;
	}
}
