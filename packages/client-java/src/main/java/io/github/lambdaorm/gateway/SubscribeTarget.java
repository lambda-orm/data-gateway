package io.github.lambdaorm.gateway;

/** What a subscription follows: an entity, a query (with its data) or a named query (with its data). */
public final class SubscribeTarget {
	enum Kind {
		ENTITY, QUERY, NAME
	}

	private final Kind kind;
	private final String name;
	private final Object data;

	private SubscribeTarget(Kind kind, String name, Object data) {
		this.kind = kind;
		this.name = name;
		this.data = data;
	}

	/**
	 * @param entity the entity
	 * @return its writes
	 */
	public static SubscribeTarget entity(String entity) {
		return new SubscribeTarget(Kind.ENTITY, entity, null);
	}

	/**
	 * @param query the expression of λORM
	 * @param data its variables, or null
	 * @return its result, now and when it changes
	 */
	public static SubscribeTarget query(String query, Object data) {
		return new SubscribeTarget(Kind.QUERY, query, data);
	}

	/**
	 * @param name a query of the projects of the application ({@code [<namespace>.]<query>})
	 * @param data its parameters, or null
	 * @return its result, now and when it changes
	 */
	public static SubscribeTarget named(String name, Object data) {
		return new SubscribeTarget(Kind.NAME, name, data);
	}

	Kind kind() {
		return kind;
	}

	String name() {
		return name;
	}

	Object data() {
		return data;
	}
}
