package io.github.lambdaorm.gateway.jpa.core.domain;

/** What an operation on an entity does to the entities of a relation too */
public enum Cascade {
	PERSIST,
	MERGE,
	REMOVE,
	REFRESH,
	DETACH
}
