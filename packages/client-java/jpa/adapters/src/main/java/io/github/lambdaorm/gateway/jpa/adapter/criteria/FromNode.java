package io.github.lambdaorm.gateway.jpa.adapter.criteria;

import jakarta.persistence.criteria.CollectionJoin;
import jakarta.persistence.criteria.Fetch;
import jakarta.persistence.criteria.From;
import jakarta.persistence.criteria.Join;
import jakarta.persistence.criteria.JoinType;
import jakarta.persistence.criteria.ListJoin;
import jakarta.persistence.criteria.MapJoin;
import jakarta.persistence.criteria.SetJoin;
import jakarta.persistence.metamodel.Attribute;
import jakarta.persistence.metamodel.CollectionAttribute;
import jakarta.persistence.metamodel.ListAttribute;
import jakarta.persistence.metamodel.MapAttribute;
import jakarta.persistence.metamodel.Metamodel;
import jakarta.persistence.metamodel.PluralAttribute;
import jakarta.persistence.metamodel.SetAttribute;
import jakarta.persistence.metamodel.SingularAttribute;
import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;

/**
 * A root or a join: a variable of the query ({@code generatedAlias0}), its joins and its fetches.
 *
 * @param <Z> the class of its parent
 * @param <X> the class of its entities
 */
abstract class FromNode<Z, X> extends PathNode<X> implements From<Z, X> {
	final List<JoinNode<X, ?>> joins = new ArrayList<>();
	final List<FetchNode<X, ?>> fetches = new ArrayList<>();

	FromNode(Metamodel metamodel, Node<?> parent, String name, Attribute<?, ?> attribute, Class<? extends X> type) {
		super(metamodel, parent, name, attribute, type);
	}

	@Override
	String jpql(Render r) {
		return r.variable(this);
	}

	/** The JOIN and JOIN FETCH of it and of its joins, as JPQL */
	void joins(Render r, StringBuilder out) {
		for (FetchNode<X, ?> f : fetches) f.write(r, out);
		for (JoinNode<X, ?> j : joins) {
			out.append(j.type == JoinType.LEFT ? " LEFT JOIN " : " JOIN ").append(r.variable(this)).append('.').append(j.name).append(' ')
				.append(r.variable(j));
			if (j.on != null) out.append(" ON (").append(Node.jpql(j.on, r)).append(')');
			j.joins(r, out);
		}
	}

	@SuppressWarnings({ "unchecked", "rawtypes" })
	private <Y> JoinNode<X, Y> joinOf(String name, JoinType type) {
		Attribute<?, ?> a = attribute(name);
		if (type == JoinType.RIGHT) throw new UnsupportedOperationException("RIGHT JOIN is not supported");
		JoinNode join;
		if (a instanceof ListAttribute<?, ?> l) {
			join = new ListJoinNode(metamodel, this, name, l, l.getElementType().getJavaType(), type);
		} else if (a instanceof SetAttribute<?, ?> s) {
			join = new SetJoinNode(metamodel, this, name, s, s.getElementType().getJavaType(), type);
		} else if (a instanceof MapAttribute<?, ?, ?> m) {
			join = new MapJoinNode(metamodel, this, name, m, m.getElementType().getJavaType(), type);
		} else if (a instanceof PluralAttribute<?, ?, ?> c) {
			join = new CollectionJoinNode(metamodel, this, name, (CollectionAttribute) c, c.getElementType().getJavaType(), type);
		} else {
			join = new JoinNode(metamodel, this, name, a, a.getJavaType(), type);
		}
		joins.add(join);
		return join;
	}

	@Override
	@SuppressWarnings({ "unchecked", "rawtypes" })
	public Set<Join<X, ?>> getJoins() {
		return new LinkedHashSet(joins);
	}

	/** the root (or join) of the enclosing query this one stands for in a subquery ({@code correlate}), or null */
	private From<?, ?> correlationParent;

	void correlate(From<?, ?> parent) {
		this.correlationParent = parent;
	}

	@Override
	public boolean isCorrelated() {
		return correlationParent != null;
	}

	@Override
	@SuppressWarnings("unchecked")
	public From<Z, X> getCorrelationParent() {
		if (correlationParent == null) throw new IllegalStateException("not correlated");
		return (From<Z, X>) correlationParent;
	}

	@Override
	public <Y> Join<X, Y> join(SingularAttribute<? super X, Y> attribute) {
		return joinOf(attribute.getName(), JoinType.INNER);
	}

	@Override
	public <Y> Join<X, Y> join(SingularAttribute<? super X, Y> attribute, JoinType jt) {
		return joinOf(attribute.getName(), jt);
	}

	@Override
	@SuppressWarnings("unchecked")
	public <Y> CollectionJoin<X, Y> join(CollectionAttribute<? super X, Y> collection) {
		return (CollectionJoin<X, Y>) (Object) joinOf(collection.getName(), JoinType.INNER);
	}

	@Override
	@SuppressWarnings("unchecked")
	public <Y> SetJoin<X, Y> join(SetAttribute<? super X, Y> set) {
		return (SetJoin<X, Y>) (Object) joinOf(set.getName(), JoinType.INNER);
	}

	@Override
	@SuppressWarnings("unchecked")
	public <Y> ListJoin<X, Y> join(ListAttribute<? super X, Y> list) {
		return (ListJoin<X, Y>) (Object) joinOf(list.getName(), JoinType.INNER);
	}

	@Override
	@SuppressWarnings("unchecked")
	public <K, V> MapJoin<X, K, V> join(MapAttribute<? super X, K, V> map) {
		return (MapJoin<X, K, V>) (Object) joinOf(map.getName(), JoinType.INNER);
	}

	@Override
	@SuppressWarnings("unchecked")
	public <Y> CollectionJoin<X, Y> join(CollectionAttribute<? super X, Y> collection, JoinType jt) {
		return (CollectionJoin<X, Y>) (Object) joinOf(collection.getName(), jt);
	}

	@Override
	@SuppressWarnings("unchecked")
	public <Y> SetJoin<X, Y> join(SetAttribute<? super X, Y> set, JoinType jt) {
		return (SetJoin<X, Y>) (Object) joinOf(set.getName(), jt);
	}

	@Override
	@SuppressWarnings("unchecked")
	public <Y> ListJoin<X, Y> join(ListAttribute<? super X, Y> list, JoinType jt) {
		return (ListJoin<X, Y>) (Object) joinOf(list.getName(), jt);
	}

	@Override
	@SuppressWarnings("unchecked")
	public <K, V> MapJoin<X, K, V> join(MapAttribute<? super X, K, V> map, JoinType jt) {
		return (MapJoin<X, K, V>) (Object) joinOf(map.getName(), jt);
	}

	@Override
	@SuppressWarnings("unchecked")
	public <A, Y> Join<A, Y> join(String attributeName) {
		return (Join<A, Y>) (Object) joinOf(attributeName, JoinType.INNER);
	}

	@Override
	@SuppressWarnings("unchecked")
	public <A, Y> CollectionJoin<A, Y> joinCollection(String attributeName) {
		return (CollectionJoin<A, Y>) (Object) joinOf(attributeName, JoinType.INNER);
	}

	@Override
	@SuppressWarnings("unchecked")
	public <A, Y> SetJoin<A, Y> joinSet(String attributeName) {
		return (SetJoin<A, Y>) (Object) joinOf(attributeName, JoinType.INNER);
	}

	@Override
	@SuppressWarnings("unchecked")
	public <A, Y> ListJoin<A, Y> joinList(String attributeName) {
		return (ListJoin<A, Y>) (Object) joinOf(attributeName, JoinType.INNER);
	}

	@Override
	@SuppressWarnings("unchecked")
	public <A, K, V> MapJoin<A, K, V> joinMap(String attributeName) {
		return (MapJoin<A, K, V>) (Object) joinOf(attributeName, JoinType.INNER);
	}

	@Override
	@SuppressWarnings("unchecked")
	public <A, Y> Join<A, Y> join(String attributeName, JoinType jt) {
		return (Join<A, Y>) (Object) joinOf(attributeName, jt);
	}

	@Override
	@SuppressWarnings("unchecked")
	public <A, Y> CollectionJoin<A, Y> joinCollection(String attributeName, JoinType jt) {
		return (CollectionJoin<A, Y>) (Object) joinOf(attributeName, jt);
	}

	@Override
	@SuppressWarnings("unchecked")
	public <A, Y> SetJoin<A, Y> joinSet(String attributeName, JoinType jt) {
		return (SetJoin<A, Y>) (Object) joinOf(attributeName, jt);
	}

	@Override
	@SuppressWarnings("unchecked")
	public <A, Y> ListJoin<A, Y> joinList(String attributeName, JoinType jt) {
		return (ListJoin<A, Y>) (Object) joinOf(attributeName, jt);
	}

	@Override
	@SuppressWarnings("unchecked")
	public <A, K, V> MapJoin<A, K, V> joinMap(String attributeName, JoinType jt) {
		return (MapJoin<A, K, V>) (Object) joinOf(attributeName, jt);
	}

	/**
	 * @param <Y> the class of the entity
	 * @param entity an entity class (3.2: a join of an entity)
	 * @return never
	 */
	public <Y> Join<X, Y> join(Class<Y> entity) {
		throw new UnsupportedOperationException("a join of an entity (not of a relation) is not supported");
	}

	/**
	 * @param <Y> the class of the entity
	 * @param entity an entity class (3.2)
	 * @param jt the join type
	 * @return never
	 */
	public <Y> Join<X, Y> join(Class<Y> entity, JoinType jt) {
		return join(entity);
	}

	/**
	 * @param <Y> the class of the entity
	 * @param entity an entity type (3.2: a join of an entity)
	 * @return never
	 */
	public <Y> Join<X, Y> join(jakarta.persistence.metamodel.EntityType<Y> entity) {
		return join(entity.getJavaType());
	}

	/**
	 * @param <Y> the class of the entity
	 * @param entity an entity type (3.2)
	 * @param jt the join type
	 * @return never
	 */
	public <Y> Join<X, Y> join(jakarta.persistence.metamodel.EntityType<Y> entity, JoinType jt) {
		return join(entity.getJavaType());
	}

	// ---- FetchParent

	@Override
	@SuppressWarnings({ "unchecked", "rawtypes" })
	public Set<Fetch<X, ?>> getFetches() {
		return new LinkedHashSet(fetches);
	}

	@SuppressWarnings({ "unchecked", "rawtypes" })
	<A, Y> Fetch<A, Y> fetchOf(String name, JoinType jt) {
		return fetchOf(attribute(name), jt);
	}

	/** A fetch of an attribute of the metamodel: the one given (its query checks it is of the class) */
	@SuppressWarnings({ "unchecked", "rawtypes" })
	<A, Y> Fetch<A, Y> fetchOf(Attribute<?, ?> a, JoinType jt) {
		String name = a.getName();
		Class<?> type = a instanceof PluralAttribute<?, ?, ?> p ? p.getElementType().getJavaType() : a.getJavaType();
		FetchNode f = new FetchNode(metamodel, this, name, a, type, jt);
		fetches.add(f);
		return f;
	}

	@Override
	public <Y> Fetch<X, Y> fetch(SingularAttribute<? super X, Y> attribute) {
		return fetchOf(attribute, JoinType.INNER);
	}

	@Override
	public <Y> Fetch<X, Y> fetch(SingularAttribute<? super X, Y> attribute, JoinType jt) {
		return fetchOf(attribute, jt);
	}

	@Override
	public <Y> Fetch<X, Y> fetch(PluralAttribute<? super X, ?, Y> attribute) {
		return fetchOf(attribute, JoinType.INNER);
	}

	@Override
	public <Y> Fetch<X, Y> fetch(PluralAttribute<? super X, ?, Y> attribute, JoinType jt) {
		return fetchOf(attribute, jt);
	}

	@Override
	public <A, Y> Fetch<A, Y> fetch(String attributeName) {
		return fetchOf(attributeName, JoinType.INNER);
	}

	@Override
	public <A, Y> Fetch<A, Y> fetch(String attributeName, JoinType jt) {
		return fetchOf(attributeName, jt);
	}
}
