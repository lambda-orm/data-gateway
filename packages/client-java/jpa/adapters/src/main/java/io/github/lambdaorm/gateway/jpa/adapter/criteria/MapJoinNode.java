package io.github.lambdaorm.gateway.jpa.adapter.criteria;

import jakarta.persistence.criteria.Expression;
import jakarta.persistence.criteria.JoinType;
import jakarta.persistence.criteria.MapJoin;
import jakarta.persistence.criteria.Path;
import jakarta.persistence.criteria.Predicate;
import jakarta.persistence.metamodel.MapAttribute;
import jakarta.persistence.metamodel.Metamodel;
import java.util.Map;

/** A join of a Map of entities: the variable is its values ({@code VALUE(e)} is {@code e}) */
final class MapJoinNode<Z, K, V> extends JoinNode<Z, V> implements MapJoin<Z, K, V> {
	MapJoinNode(Metamodel metamodel, FromNode<?, Z> parent, String name, MapAttribute<? super Z, K, V> attribute, Class<V> type, JoinType jt) {
		super(metamodel, parent, name, attribute, type, jt);
	}

	@Override
	public MapJoin<Z, K, V> on(Expression<Boolean> restriction) {
		super.on(restriction);
		return this;
	}

	@Override
	public MapJoin<Z, K, V> on(Predicate... restrictions) {
		super.on(restrictions);
		return this;
	}

	@Override
	@SuppressWarnings("unchecked")
	public MapAttribute<? super Z, K, V> getModel() {
		return (MapAttribute<? super Z, K, V>) attribute;
	}

	@Override
	public Path<K> key() {
		throw new UnsupportedOperationException("KEY() of a join of a Map is not there yet");
	}

	@Override
	public Path<V> value() {
		return this;
	}

	@Override
	public Expression<Map.Entry<K, V>> entry() {
		throw new UnsupportedOperationException("ENTRY() of a join of a Map is not there yet");
	}
}
