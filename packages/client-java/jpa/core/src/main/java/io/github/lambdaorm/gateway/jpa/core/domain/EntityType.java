package io.github.lambdaorm.gateway.jpa.core.domain;

import java.lang.reflect.Constructor;
import java.lang.reflect.InvocationTargetException;
import java.util.ArrayList;
import java.util.List;

/** An entity class and the entity of the domain of λORM it is: its id, its basic fields and its relations */
public final class EntityType {
	private final Class<?> type;
	private final String name;
	private final Attribute id;
	private final boolean identity;
	private final List<Attribute> attributes = new ArrayList<>();
	private final List<Relation> relations = new ArrayList<>();
	private final List<String> properties;
	private final Constructor<?> constructor;

	EntityType(Class<?> type, String name, Attribute id, boolean identity, Constructor<?> constructor, List<String> properties) {
		this.type = type;
		this.name = name;
		this.id = id;
		this.identity = identity;
		this.constructor = constructor;
		this.properties = List.copyOf(properties);
	}

	/** @return the class */
	public Class<?> type() {
		return type;
	}

	/** @return the name of the entity in the domain */
	public String name() {
		return name;
	}

	/** @return the id */
	public Attribute id() {
		return id;
	}

	/** @return the source generates the id (autoIncrement): it comes back from the insert */
	public boolean identity() {
		return identity;
	}

	/** @return the basic fields, the id included */
	public List<Attribute> attributes() {
		return attributes;
	}

	/** @return the relations */
	public List<Relation> relations() {
		return relations;
	}

	/** @return the properties of the entity in the domain: what a row of it has */
	public List<String> properties() {
		return properties;
	}

	/** @return a new instance, by the constructor without arguments */
	public Object newInstance() {
		try {
			return constructor.newInstance();
		} catch (InstantiationException | IllegalAccessException | InvocationTargetException e) {
			throw new PersistenceError(PersistenceError.Kind.STATE, "the entity " + type.getName() + " can't be created: " + e.getMessage());
		}
	}

	/**
	 * @param entity an entity
	 * @return its id
	 */
	public Object idOf(Object entity) {
		return id.get(entity);
	}

	/**
	 * @param name a property
	 * @return its basic field, or null
	 */
	public Attribute attribute(String name) {
		for (Attribute a : attributes) {
			if (a.name().equals(name)) return a;
		}
		return null;
	}

	/**
	 * @param name a relation
	 * @return its relation field, or null
	 */
	public Relation relation(String name) {
		for (Relation r : relations) {
			if (r.name().equals(name)) return r;
		}
		return null;
	}

	@Override
	public String toString() {
		return type.getSimpleName() + " (" + name + ")";
	}
}
