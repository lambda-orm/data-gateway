package io.github.lambdaorm.gateway.jpa.adapter.criteria;

import jakarta.persistence.metamodel.Attribute;
import jakarta.persistence.metamodel.Bindable;
import jakarta.persistence.metamodel.ManagedType;
import jakarta.persistence.metamodel.MapAttribute;
import jakarta.persistence.metamodel.Metamodel;
import jakarta.persistence.metamodel.PluralAttribute;
import jakarta.persistence.metamodel.SingularAttribute;
import jakarta.persistence.criteria.Expression;
import jakarta.persistence.criteria.Path;
import java.util.Collection;
import java.util.Map;

/**
 * A path: an attribute of a root, a join or another path ({@code generatedAlias0.customer.name}); its class from the
 * Metamodel.
 *
 * @param <X> the class of its value
 */
class PathNode<X> extends Node<X> implements Path<X> {
	final Metamodel metamodel;
	final Node<?> parent;
	final String name;
	final Attribute<?, ?> attribute;

	PathNode(Metamodel metamodel, Node<?> parent, String name, Attribute<?, ?> attribute, Class<? extends X> type) {
		super(type);
		this.metamodel = metamodel;
		this.parent = parent;
		this.name = name;
		this.attribute = attribute;
	}

	@Override
	String jpql(Render r) {
		String base = parent instanceof FromNode<?, ?> f ? r.variable(f) : parent.jpql(r);
		return base + "." + name;
	}

	/** The attribute of a name of the class of this path */
	Attribute<?, ?> attribute(String attributeName) {
		ManagedType<?> type;
		try {
			type = metamodel.managedType(getJavaType());
		} catch (IllegalArgumentException e) {
			// a path of a basic value has no attributes (JPA: IllegalStateException)
			throw new IllegalStateException(this + " is a " + getJavaType().getSimpleName() + ": it has no attribute " + attributeName);
		}
		return type.getAttribute(attributeName);
	}

	@Override
	@SuppressWarnings({ "unchecked", "rawtypes" })
	public <Y> Path<Y> get(String attributeName) {
		Attribute<?, ?> a = attribute(attributeName);
		Class<?> type = a instanceof PluralAttribute<?, ?, ?> p ? p.getJavaType() : a.getJavaType();
		return new PathNode(metamodel, this, attributeName, a, type);
	}

	@Override
	public <Y> Path<Y> get(SingularAttribute<? super X, Y> attribute) {
		return get(attribute.getName());
	}

	@Override
	public <E, C extends Collection<E>> Expression<C> get(PluralAttribute<X, C, E> collection) {
		return get(collection.getName());
	}

	@Override
	public <K, V, M extends Map<K, V>> Expression<M> get(MapAttribute<X, K, V> map) {
		return get(map.getName());
	}

	@Override
	@SuppressWarnings("unchecked")
	public Bindable<X> getModel() {
		return attribute instanceof Bindable<?> b ? (Bindable<X>) b : null;
	}

	@Override
	public Path<?> getParentPath() {
		return parent instanceof Path<?> p ? p : null;
	}

	@Override
	public Expression<Class<? extends X>> type() {
		throw new UnsupportedOperationException("TYPE() of a path is not there yet");
	}
}
