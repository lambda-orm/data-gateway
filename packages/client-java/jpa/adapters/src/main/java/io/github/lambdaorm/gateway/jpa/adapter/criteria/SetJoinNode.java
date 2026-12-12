package io.github.lambdaorm.gateway.jpa.adapter.criteria;

import jakarta.persistence.criteria.CollectionJoin;
import jakarta.persistence.criteria.Expression;
import jakarta.persistence.criteria.From;
import jakarta.persistence.criteria.Join;
import jakarta.persistence.criteria.JoinType;
import jakarta.persistence.criteria.ListJoin;
import jakarta.persistence.criteria.Predicate;
import jakarta.persistence.criteria.SetJoin;
import jakarta.persistence.metamodel.Attribute;
import jakarta.persistence.metamodel.CollectionAttribute;
import jakarta.persistence.metamodel.ListAttribute;
import jakarta.persistence.metamodel.Metamodel;
import jakarta.persistence.metamodel.SetAttribute;

/** A join of a Set */
final class SetJoinNode<Z, E> extends JoinNode<Z, E> implements SetJoin<Z, E> {
	SetJoinNode(Metamodel metamodel, FromNode<?, Z> parent, String name, SetAttribute<? super Z, E> attribute, Class<E> type, JoinType jt) {
		super(metamodel, parent, name, attribute, type, jt);
	}

	@Override
	public SetJoin<Z, E> on(Expression<Boolean> restriction) {
		super.on(restriction);
		return this;
	}

	@Override
	public SetJoin<Z, E> on(Predicate... restrictions) {
		super.on(restrictions);
		return this;
	}

	@Override
	@SuppressWarnings("unchecked")
	public SetAttribute<? super Z, E> getModel() {
		return (SetAttribute<? super Z, E>) attribute;
	}
}
