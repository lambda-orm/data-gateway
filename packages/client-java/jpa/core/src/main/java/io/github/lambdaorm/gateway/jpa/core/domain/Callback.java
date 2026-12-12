package io.github.lambdaorm.gateway.jpa.core.domain;

/**
 * What runs on an entity at an event of its life ({@code @PrePersist}…, a method of a listener, a validation): the
 * adapter of metadata makes them, in the order of the specification. An exception it throws goes to the application
 * (and the transaction is marked for rollback).
 */
@FunctionalInterface
public interface Callback {
	/** The events of the life of an entity */
	enum Event {
		/** at persist, in the moment */
		PRE_PERSIST,
		/** after its insert, at the commit (its generated id there) */
		POST_PERSIST,
		/** at remove, in the moment */
		PRE_REMOVE,
		/** after its delete, at the commit */
		POST_REMOVE,
		/** before its update, at the commit (what it changes is written too) */
		PRE_UPDATE,
		/** after its update, at the commit */
		POST_UPDATE,
		/** when it enters the context from a row: find, a query, refresh */
		POST_LOAD
	}

	/**
	 * @param entity the entity
	 */
	void invoke(Object entity);
}
