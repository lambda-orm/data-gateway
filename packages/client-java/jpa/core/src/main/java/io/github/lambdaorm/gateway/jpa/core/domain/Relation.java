package io.github.lambdaorm.gateway.jpa.core.domain;

import java.util.ArrayList;
import java.util.Collection;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;

/**
 * A relation field of an entity class and the relation of the domain of λORM it is: {@code A[from] == B[to]}, one
 * property each or several (a composite key). One to
 * one entity ({@code @ManyToOne}, {@code @OneToOne}) keeps the key of B in {@code from}; a list ({@code @OneToMany},
 * the {@code manyToOne} of λORM) is the entities of B whose {@code to} is the {@code from} of A.
 */
public final class Relation {
	private final Accessor access;
	private final String name;
	private final boolean many;
	private final Class<?> targetType;
	private EntityType target;
	private Relation inverse;
	private final List<String> from;
	private final List<String> to;
	private final boolean eager;
	private final Set<Cascade> cascade;
	private final boolean orphanRemoval;

	Relation(Accessor access, String name, boolean many, Class<?> targetType, List<String> from, List<String> to, boolean eager, Set<Cascade> cascade,
		boolean orphanRemoval) {
		this.access = access;
		this.name = name;
		this.many = many;
		this.targetType = targetType;
		this.from = List.copyOf(from);
		this.to = List.copyOf(to);
		this.eager = eager;
		this.cascade = Set.copyOf(cascade);
		this.orphanRemoval = orphanRemoval;
	}

	/** @return its name in the domain */
	public String name() {
		return name;
	}

	/** @return a list of entities, or one */
	public boolean many() {
		return many;
	}

	Class<?> targetType() {
		return targetType;
	}

	void target(EntityType target) {
		this.target = target;
	}

	void inverse(Relation inverse) {
		this.inverse = inverse;
	}

	/**
	 * @return for a list: the relation to one of its entities back to this one (the same keys, the other way), or null;
	 *     it points to the owner of the list when the list is read
	 */
	public Relation inverse() {
		return inverse;
	}

	/** @return the entity of the other side */
	public EntityType target() {
		return target;
	}

	/** @return the properties of this entity (several: a composite key) */
	public List<String> from() {
		return from;
	}

	/** @return the properties of the other entity, in the order of {@code from} */
	public List<String> to() {
		return to;
	}

	/** @return read with the entity */
	public boolean eager() {
		return eager;
	}

	/** @return an entity taken out of it is deleted */
	public boolean orphanRemoval() {
		return orphanRemoval;
	}

	/**
	 * @param operation an operation
	 * @return it cascades the operation
	 */
	public boolean cascades(Cascade operation) {
		return cascade.contains(operation);
	}

	/**
	 * @param entity an entity
	 * @return the value of the field
	 */
	public Object get(Object entity) {
		return access.get(entity);
	}

	/**
	 * @param entity an entity
	 * @param value the value of the field
	 */
	public void set(Object entity, Object value) {
		access.set(entity, value);
	}

	/**
	 * @param entity an entity
	 * @return the entities of the relation: none, one, or those of its collection
	 */
	public List<Object> targets(Object entity) {
		Object value = get(entity);
		List<Object> targets = new ArrayList<>();
		if (value == null) return targets;
		if (many) {
			targets.addAll((Collection<?>) value);
		} else {
			targets.add(value);
		}
		return targets;
	}

	/**
	 * @param items entities
	 * @return a collection of the type of the field (a Set, or a List)
	 */
	public Collection<Object> collection(List<Object> items) {
		if (Set.class.isAssignableFrom(access.field().getType())) return new LinkedHashSet<>(items);
		return new ArrayList<>(items);
	}

	@Override
	public String toString() {
		return access.field().getDeclaringClass().getSimpleName() + "." + access.field().getName();
	}
}
