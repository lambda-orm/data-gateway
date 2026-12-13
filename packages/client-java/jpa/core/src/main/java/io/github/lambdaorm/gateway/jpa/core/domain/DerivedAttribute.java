package io.github.lambdaorm.gateway.jpa.core.domain;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ArrayNode;
import java.util.List;

/**
 * A part of the id that is the key of a relation to one ({@code @Id} on a {@code @ManyToOne} or a {@code @OneToOne}: a
 * derived identity): the property of the domain of that key, whose value is the one of the id of the other entity. The
 * relation writes it: setting it does nothing.
 */
public final class DerivedAttribute extends Attribute {
	private final Accessor relation;
	private final Class<?> targetType;
	private final String targetProperty;
	private EntityType target;
	private Attribute targetAttribute;

	/**
	 * @param name the property of the key of the relation
	 * @param relation the field of the relation
	 * @param targetType the class of the other entity
	 * @param targetProperty the property of the other entity the key takes
	 */
	DerivedAttribute(String name, Accessor relation, Class<?> targetType, String targetProperty) {
		super(name, List.of(relation), List.of(), ValueType.of(Object.class));
		this.relation = relation;
		this.targetType = targetType;
		this.targetProperty = targetProperty;
	}

	/** @return the class of the other entity */
	Class<?> targetType() {
		return targetType;
	}

	/** @return the field of the relation */
	public String relationField() {
		return relation.field().getName();
	}

	/**
	 * @param target the other entity, when the model has every class
	 * @return the problem, or null
	 */
	String target(EntityType target) {
		this.target = target;
		this.targetAttribute = target.attribute(targetProperty);
		if (targetAttribute == null) {
			for (Attribute a : target.ids()) {
				if (a.name().equals(targetProperty)) targetAttribute = a;
			}
		}
		return targetAttribute == null || !target.ids().contains(targetAttribute)
			? this + ": " + target.name() + "." + targetProperty + " is not a part of its id (a derived identity takes the id of the other entity)" : null;
	}

	/** @return the other entity */
	public EntityType target() {
		return target;
	}

	@Override
	public ValueType value() {
		return targetAttribute == null ? super.value() : targetAttribute.value();
	}

	@Override
	public Object get(Object entity) {
		Object other = relation.get(entity);
		return other == null || targetAttribute == null ? null : targetAttribute.get(other);
	}

	@Override
	public Object getFrom(Object holder, int from) {
		return from == 0 ? get(holder) : null;
	}

	@Override
	public JsonNode json(Object entity) {
		return value().toJson(get(entity));
	}

	@Override
	public void set(Object entity, JsonNode json) {
		// the relation gives it
	}

	@Override
	public void setValue(Object entity, Object v) {
		// the relation gives it
	}

	/**
	 * @param entity an entity
	 * @return the id of the other entity (the value of the field of the class of the id), or null
	 */
	Object idPart(Object entity) {
		Object other = relation.get(entity);
		return other == null ? null : target.idOf(other);
	}

	/**
	 * @param id an id of the other entity
	 * @return the value of this part of the key
	 */
	JsonNode keyPart(Object id) {
		ArrayNode key = target.keyOfId(id);
		return key.get(target.ids().indexOf(targetAttribute));
	}
}
