package io.github.lambdaorm.gateway.jpa.adapter;

import io.github.lambdaorm.gateway.jpa.core.domain.EntityModel;
import io.github.lambdaorm.gateway.jpa.core.domain.EntityType;
import io.github.lambdaorm.gateway.jpa.core.domain.Relation;
import jakarta.persistence.AttributeNode;
import jakarta.persistence.EntityGraph;
import jakarta.persistence.Subgraph;
import jakarta.persistence.metamodel.Attribute;
import jakarta.persistence.metamodel.MapAttribute;
import jakarta.persistence.metamodel.PluralAttribute;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * An entity graph (and a subgraph): the attributes to read with an entity (§5.3 of the analysis). Its relations are read
 * as those of a JOIN FETCH, in the same query; fetchgraph and loadgraph alike (the EAGER ones are read too: the
 * specification lets a provider read more). The methods of Graph of 3.2 are here (their types are in 3.1).
 *
 * @param <T> the class of its entity
 */
public final class GraphNode<T> implements EntityGraph<T>, Subgraph<T> {
	/** the hints of an entity graph */
	public static final Set<String> HINTS = Set.of("jakarta.persistence.fetchgraph", "jakarta.persistence.loadgraph", "javax.persistence.fetchgraph",
		"javax.persistence.loadgraph");

	private final String name;
	private final Class<T> type;
	private final Map<String, Node<?>> nodes = new LinkedHashMap<>();

	/**
	 * @param name its name, or null
	 * @param type the class of its entity
	 */
	public GraphNode(String name, Class<T> type) {
		this.name = name;
		this.type = type;
	}

	/** An attribute of the graph, and its subgraphs */
	static final class Node<Y> implements AttributeNode<Y> {
		final String name;
		final Map<Class<?>, GraphNode<?>> subgraphs = new LinkedHashMap<>();

		Node(String name) {
			this.name = name;
		}

		@Override
		public String getAttributeName() {
			return name;
		}

		@Override
		@SuppressWarnings({ "rawtypes", "unchecked" })
		public Map<Class, Subgraph> getSubgraphs() {
			return (Map) subgraphs;
		}

		@Override
		@SuppressWarnings("rawtypes")
		public Map<Class, Subgraph> getKeySubgraphs() {
			return Map.of();
		}
	}

	/**
	 * @param model the entity model
	 * @param hints the hints of a query or a find
	 * @return the relations of the entity graph of the hints (none without one)
	 */
	public static Set<Relation> fetch(EntityModel model, Map<String, Object> hints) {
		Set<Relation> relations = new LinkedHashSet<>();
		if (hints == null) return relations;
		for (String hint : HINTS) {
			if (hints.get(hint) instanceof GraphNode<?> g) g.relations(model, model.require(g.type), relations);
		}
		return relations;
	}

	/** The relations of the graph from an entity type, and those of its subgraphs */
	private void relations(EntityModel model, EntityType entity, Set<Relation> out) {
		for (Node<?> n : nodes.values()) {
			for (Relation r : entity.relations()) {
				if (!r.fieldName().equals(n.name)) continue;
				out.add(r);
				for (GraphNode<?> sub : n.subgraphs.values()) {
					if (r.target() != null) sub.relations(model, r.target(), out);
				}
			}
		}
	}

	/** @return a copy (mutable) */
	public GraphNode<T> copy() {
		return copy(name);
	}

	/**
	 * @param newName the name of the copy
	 * @return a copy (mutable) with that name
	 */
	public GraphNode<T> copy(String newName) {
		GraphNode<T> g = new GraphNode<>(newName, type);
		for (Node<?> n : nodes.values()) {
			Node<?> c = new Node<>(n.name);
			n.subgraphs.forEach((k, v) -> c.subgraphs.put(k, v.copy()));
			g.nodes.put(n.name, c);
		}
		return g;
	}

	@Override
	public String getName() {
		return name;
	}

	@Override
	public Class<T> getClassType() {
		return type;
	}

	@SuppressWarnings("unchecked")
	private <Y> Node<Y> node(String attribute) {
		if (!nodes.containsKey(attribute) && !hasAttribute(type, attribute)) {
			throw new IllegalArgumentException(type.getName() + " has no attribute " + attribute);
		}
		return (Node<Y>) nodes.computeIfAbsent(attribute, Node::new);
	}

	/** The class (or a superclass) has a field or a property of the name; any name when the class isn't known */
	private static boolean hasAttribute(Class<?> type, String attribute) {
		if (type == null || type == Object.class || attribute == null || attribute.isEmpty()) return true;
		String cap = Character.toUpperCase(attribute.charAt(0)) + attribute.substring(1);
		for (Class<?> c = type; c != null && c != Object.class; c = c.getSuperclass()) {
			for (java.lang.reflect.Field f : c.getDeclaredFields()) if (f.getName().equals(attribute)) return true;
			for (java.lang.reflect.Method m : c.getDeclaredMethods()) {
				if (m.getParameterCount() == 0 && (m.getName().equals("get" + cap) || m.getName().equals("is" + cap))) return true;
			}
		}
		return false;
	}

	@SuppressWarnings("unchecked")
	private <X> GraphNode<X> sub(String attribute, Class<?> subType) {
		Node<?> n = node(attribute);
		Class<?> key = subType == null ? Object.class : subType;
		return (GraphNode<X>) n.subgraphs.computeIfAbsent(key, k -> new GraphNode<>(null, (Class<Object>) k));
	}

	@Override
	public void addAttributeNodes(String... attributeName) {
		for (String a : attributeName) node(a);
	}

	@Override
	@SafeVarargs
	public final void addAttributeNodes(Attribute<T, ?>... attribute) {
		for (Attribute<T, ?> a : attribute) node(a.getName());
	}

	@Override
	public <X> Subgraph<X> addSubgraph(Attribute<T, X> attribute) {
		return sub(attribute.getName(), attribute.getJavaType());
	}

	@Override
	public <X> Subgraph<? extends X> addSubgraph(Attribute<T, X> attribute, Class<? extends X> subType) {
		return sub(attribute.getName(), subType);
	}

	@Override
	public <X> Subgraph<X> addSubgraph(String attributeName) {
		return sub(attributeName, null);
	}

	@Override
	public <X> Subgraph<X> addSubgraph(String attributeName, Class<X> subType) {
		return sub(attributeName, subType);
	}

	@Override
	public <X> Subgraph<X> addKeySubgraph(Attribute<T, X> attribute) {
		throw new UnsupportedOperationException("a subgraph of the keys of a Map is not supported");
	}

	@Override
	public <X> Subgraph<? extends X> addKeySubgraph(Attribute<T, X> attribute, Class<? extends X> subType) {
		throw new UnsupportedOperationException("a subgraph of the keys of a Map is not supported");
	}

	@Override
	public <X> Subgraph<X> addKeySubgraph(String attributeName) {
		throw new UnsupportedOperationException("a subgraph of the keys of a Map is not supported");
	}

	@Override
	public <X> Subgraph<X> addKeySubgraph(String attributeName, Class<X> subType) {
		throw new UnsupportedOperationException("a subgraph of the keys of a Map is not supported");
	}

	@Override
	@SuppressWarnings("unchecked")
	public <S> Subgraph<? extends S> addSubclassSubgraph(Class<? extends S> subType) {
		return (Subgraph<? extends S>) this;
	}

	@Override
	public List<AttributeNode<?>> getAttributeNodes() {
		return new ArrayList<>(nodes.values());
	}

	// ---- Graph (3.2)

	/**
	 * @param <Y> the class of the attribute
	 * @param attributeName an attribute
	 * @return its node
	 */
	public <Y> AttributeNode<Y> addAttributeNode(String attributeName) {
		return node(attributeName);
	}

	/**
	 * @param <Y> the class of the attribute
	 * @param attribute an attribute
	 * @return its node
	 */
	public <Y> AttributeNode<Y> addAttributeNode(Attribute<? super T, Y> attribute) {
		return node(attribute.getName());
	}

	/**
	 * @param attributeName an attribute
	 * @return the graph has it
	 */
	public boolean hasAttributeNode(String attributeName) {
		return nodes.containsKey(attributeName);
	}

	/**
	 * @param attribute an attribute
	 * @return the graph has it
	 */
	public boolean hasAttributeNode(Attribute<? super T, ?> attribute) {
		return hasAttributeNode(attribute.getName());
	}

	/**
	 * @param <Y> the class of the attribute
	 * @param attributeName an attribute
	 * @return its node, or null
	 */
	@SuppressWarnings("unchecked")
	public <Y> AttributeNode<Y> getAttributeNode(String attributeName) {
		return (AttributeNode<Y>) nodes.get(attributeName);
	}

	/**
	 * @param <Y> the class of the attribute
	 * @param attribute an attribute
	 * @return its node, or null
	 */
	public <Y> AttributeNode<Y> getAttributeNode(Attribute<? super T, Y> attribute) {
		return getAttributeNode(attribute.getName());
	}

	/** @param attributeName an attribute to take out */
	public void removeAttributeNode(String attributeName) {
		nodes.remove(attributeName);
	}

	/** @param attribute an attribute to take out */
	public void removeAttributeNode(Attribute<? super T, ?> attribute) {
		removeAttributeNode(attribute.getName());
	}

	/** @param nodeType the kind of the attributes to take out (this graph has no kinds: none) */
	public void removeAttributeNodes(Attribute.PersistentAttributeType nodeType) {
		// the nodes don't keep their kind
	}

	/**
	 * @param <Y> the class
	 * @param attribute an attribute
	 * @param subType a subclass
	 * @return its subgraph
	 */
	public <Y> Subgraph<Y> addTreatedSubgraph(Attribute<? super T, ? super Y> attribute, Class<Y> subType) {
		return sub(attribute.getName(), subType);
	}

	/**
	 * @param <S> the class
	 * @param subType a subclass
	 * @return this graph
	 */
	@SuppressWarnings("unchecked")
	public <S extends T> Subgraph<S> addTreatedSubgraph(Class<S> subType) {
		return (Subgraph<S>) this;
	}

	/**
	 * @param <E> the class of the elements
	 * @param attribute a collection
	 * @return the subgraph of its elements
	 */
	public <E> Subgraph<E> addElementSubgraph(PluralAttribute<? super T, ?, E> attribute) {
		return sub(attribute.getName(), attribute.getElementType().getJavaType());
	}

	/**
	 * @param <E> the class of the elements
	 * @param attribute a collection
	 * @param type a subclass
	 * @return the subgraph of its elements
	 */
	public <E> Subgraph<E> addTreatedElementSubgraph(PluralAttribute<? super T, ?, ? super E> attribute, Class<E> type) {
		return sub(attribute.getName(), type);
	}

	/**
	 * @param <X> the class of the elements
	 * @param attributeName a collection
	 * @return the subgraph of its elements
	 */
	public <X> Subgraph<X> addElementSubgraph(String attributeName) {
		return sub(attributeName, null);
	}

	/**
	 * @param <X> the class of the elements
	 * @param attributeName a collection
	 * @param type their class
	 * @return the subgraph of its elements
	 */
	public <X> Subgraph<X> addElementSubgraph(String attributeName, Class<X> type) {
		return sub(attributeName, type);
	}

	/**
	 * @param <K> the class of the keys
	 * @param attribute a Map
	 * @return never
	 */
	public <K> Subgraph<K> addMapKeySubgraph(MapAttribute<? super T, K, ?> attribute) {
		throw new UnsupportedOperationException("a subgraph of the keys of a Map is not supported");
	}

	/**
	 * @param <K> the class of the keys
	 * @param attribute a Map
	 * @param type a subclass
	 * @return never
	 */
	public <K> Subgraph<K> addTreatedMapKeySubgraph(MapAttribute<? super T, ? super K, ?> attribute, Class<K> type) {
		throw new UnsupportedOperationException("a subgraph of the keys of a Map is not supported");
	}

}
