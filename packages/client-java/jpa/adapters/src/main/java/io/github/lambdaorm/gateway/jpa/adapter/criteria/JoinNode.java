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

/**
 * A join of a relation: {@code JOIN generatedAlias0.lines generatedAlias1} (ON is not there: λORM joins by the
 * relation, L9 of the analysis).
 *
 * @param <Z> the class of its parent
 * @param <X> the class of its entities
 */
class JoinNode<Z, X> extends FromNode<Z, X> implements Join<Z, X> {
	final JoinType type;

	JoinNode(Metamodel metamodel, FromNode<?, Z> parent, String name, Attribute<?, ?> attribute, Class<? extends X> javaType, JoinType type) {
		super(metamodel, parent, name, attribute, javaType);
		this.type = type;
	}

	@Override
	public Join<Z, X> on(Expression<Boolean> restriction) {
		throw new UnsupportedOperationException("JOIN … ON is not supported: λORM joins by the relation (L9 of the analysis)");
	}

	@Override
	public Join<Z, X> on(Predicate... restrictions) {
		throw new UnsupportedOperationException("JOIN … ON is not supported: λORM joins by the relation (L9 of the analysis)");
	}

	@Override
	public Predicate getOn() {
		return null;
	}

	@Override
	@SuppressWarnings("unchecked")
	public Attribute<? super Z, ?> getAttribute() {
		return (Attribute<? super Z, ?>) attribute;
	}

	@Override
	@SuppressWarnings("unchecked")
	public From<?, Z> getParent() {
		return (From<?, Z>) parent;
	}

	@Override
	public JoinType getJoinType() {
		return type;
	}
}
