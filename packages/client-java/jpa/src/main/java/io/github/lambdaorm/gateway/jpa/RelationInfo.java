package io.github.lambdaorm.gateway.jpa;

import jakarta.persistence.CascadeType;
import java.lang.reflect.Field;
import java.util.ArrayList;
import java.util.Collection;
import java.util.EnumSet;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;

/**
 * A relation field of an entity class and the relation of the domain of λORM it is. In λORM, the relation {@code name}
 * of an entity A to an entity B links {@code A[from] == B[to]}: a single one ({@code @ManyToOne}, {@code @OneToOne})
 * keeps the key of B in {@code from}; a list ({@code @OneToMany}, the {@code manyToOne} of λORM) is the rows of B whose
 * {@code to} is the {@code from} of A.
 */
final class RelationInfo {
	final Field field;
	final String name;
	/** a list of entities (the manyToOne of λORM), or a single one */
	final boolean many;
	final Class<?> targetType;
	EntityInfo target;
	final String from;
	final String to;
	final boolean eager;
	final Set<CascadeType> cascade;
	final boolean orphanRemoval;

	RelationInfo(Field field, boolean many, Class<?> targetType, String from, String to, boolean eager, CascadeType[] cascade,
		boolean orphanRemoval) {
		this.field = field;
		this.name = Model.nameOf(field);
		this.many = many;
		this.targetType = targetType;
		this.from = from;
		this.to = to;
		this.eager = eager;
		this.cascade = cascade.length == 0 ? EnumSet.noneOf(CascadeType.class) : EnumSet.of(cascade[0], cascade);
		this.orphanRemoval = orphanRemoval;
	}

	boolean cascades(CascadeType type) {
		return cascade.contains(CascadeType.ALL) || cascade.contains(type);
	}

	Object get(Object entity) {
		return Values.get(field, entity);
	}

	/** The entities of the relation of an entity: none, one, or those of its collection */
	List<Object> targets(Object entity) {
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

	/** A collection of the type of the field, with the entities */
	Collection<Object> collection(List<Object> items) {
		if (Set.class.isAssignableFrom(field.getType())) return new LinkedHashSet<>(items);
		return new ArrayList<>(items);
	}

	@Override
	public String toString() {
		return field.getDeclaringClass().getSimpleName() + "." + name;
	}
}
