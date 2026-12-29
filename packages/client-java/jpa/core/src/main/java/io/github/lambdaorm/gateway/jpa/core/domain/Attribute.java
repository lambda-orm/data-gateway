package io.github.lambdaorm.gateway.jpa.core.domain;

import com.fasterxml.jackson.databind.JsonNode;
import java.util.List;

/**
 * A property of the domain of λORM and where its value is in an entity class: a basic field, or a field inside one or
 * more embedded values ({@code @Embedded}, {@code @EmbeddedId}): a path of fields from the entity.
 */
public class Attribute {
	private final String name;
	private final List<Accessor> path;
	private final List<Embeddable> holders;
	private final ValueType value;

	/**
	 * @param name the property
	 * @param path the fields from the entity to the value: one, or those of the embedded values and the last one
	 * @param holders the class of the value of each field of the path but the last (an embeddable)
	 * @param value how the value of the last field is the value of the property
	 */
	public Attribute(String name, List<Accessor> path, List<Embeddable> holders, ValueType value) {
		if (path.isEmpty() || holders.size() != path.size() - 1) throw new IllegalArgumentException("a path of " + path.size() + " fields and " + holders.size() + " holders");
		// as the names of the rows: finding one is comparing references
		this.name = name.intern();
		this.path = List.copyOf(path);
		this.holders = List.copyOf(holders);
		this.value = value;
	}

	/**
	 * @param name the property
	 * @param field the field
	 * @param value how its value is the value of the property
	 * @return a basic field
	 */
	public static Attribute of(String name, Accessor field, ValueType value) {
		return new Attribute(name, List.of(field), List.of(), value);
	}

	/** @return the property */
	public String name() {
		return name;
	}

	/** @return the field of the value (the last of the path) */
	public JavaMember field() {
		return path.get(path.size() - 1).field();
	}

	/** @return the names of the fields of its path: {@code name}, {@code address.city} */
	public String fieldPath() {
		return String.join(".", path.stream().map(a -> a.field().getName()).toList());
	}

	/** @return the field of the entity it starts in */
	public Accessor root() {
		return path.get(0);
	}

	/** @return the path is longer than one field: it is inside an embedded value */
	public boolean embedded() {
		return path.size() > 1;
	}

	/** @return how the value is the value of the property */
	public ValueType value() {
		return value;
	}

	/**
	 * @param entity an entity
	 * @return the value of the field; null when an embedded value on the way is null
	 */
	public Object get(Object entity) {
		return getFrom(entity, 0);
	}

	/**
	 * @param holder the value of the field {@code from - 1} of the path (the entity for 0)
	 * @param from the first field of the path to follow
	 * @return the value
	 */
	public Object getFrom(Object holder, int from) {
		Object v = holder;
		for (int i = from; i < path.size() && v != null; i++) v = path.get(i).get(v);
		return v;
	}

	/**
	 * @param entity an entity
	 * @return the value of the property, as JSON
	 */
	public JsonNode json(Object entity) {
		return value.toJson(get(entity));
	}

	/**
	 * @param entity an entity
	 * @param json the value of the property, as JSON
	 */
	public void set(Object entity, JsonNode json) {
		setValue(entity, value.fromJson(json));
	}

	/**
	 * Writes the value of the field; the embedded values on the way that are null are created (a null value leaves them null).
	 *
	 * @param entity an entity
	 * @param v the value of the field
	 */
	public void setValue(Object entity, Object v) {
		setIn(entity, 0, v);
	}

	/**
	 * Writes the value of the field in a value of an embeddable (the one of an {@code @ElementCollection}), its path
	 * from that value.
	 *
	 * @param root the embeddable of the value
	 * @param holder the value
	 * @param v the value of the field
	 * @return the value: the same, or a new record
	 */
	public Object with(Embeddable root, Object holder, Object v) {
		return setIn(holder, 0, v, root);
	}

	private Object setIn(Object holder, int i, Object v) {
		return setIn(holder, i, v, null);
	}

	/** The holder of the field {@code i} with the value: the same, or a new record (root: the embeddable of the first holder) */
	private Object setIn(Object holder, int i, Object v, Embeddable root) {
		Accessor step = path.get(i);
		// a null in a primitive field is its zero
		Object next = v == null && i == path.size() - 1 ? Values.zero(step.field().getType()) : v;
		if (i < path.size() - 1) {
			Object child = step.get(holder);
			if (child == null) {
				if (v == null) return holder;
				child = holders.get(i).empty();
			}
			next = setIn(child, i + 1, v, null);
		}
		if (i == 0) {
			if (root != null) return root.with(holder, step, next);
			step.set(holder, next);
			return holder;
		}
		return holders.get(i - 1).with(holder, step, next);
	}

	@Override
	public String toString() {
		JavaMember f = root().field();
		return f.getDeclaringClass().getSimpleName() + "." + f.getName() + (embedded() ? "…" + field().getName() : "") + " (" + name + ")";
	}
}
