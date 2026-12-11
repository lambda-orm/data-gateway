package io.github.lambdaorm.gateway.jpa.adapter.criteria;

import jakarta.persistence.criteria.Fetch;
import jakarta.persistence.criteria.JoinType;
import jakarta.persistence.metamodel.Attribute;
import jakarta.persistence.metamodel.Metamodel;

/**
 * A fetch of a relation: {@code JOIN FETCH generatedAlias0.lines generatedAlias2}, read with the entities. A join too
 * (Spring Data takes a fetch as a join).
 *
 * @param <Z> the class of its parent
 * @param <X> the class of its entities
 */
final class FetchNode<Z, X> extends JoinNode<Z, X> implements Fetch<Z, X> {
	FetchNode(Metamodel metamodel, FromNode<?, Z> parent, String name, Attribute<?, ?> attribute, Class<? extends X> javaType, JoinType type) {
		super(metamodel, parent, name, attribute, javaType, type);
	}

	void write(Render r, StringBuilder out) {
		out.append(type == JoinType.LEFT ? " LEFT JOIN FETCH " : " JOIN FETCH ").append(r.variable(parent)).append('.').append(name).append(' ')
			.append(r.variable(this));
		joins(r, out);
	}
}
