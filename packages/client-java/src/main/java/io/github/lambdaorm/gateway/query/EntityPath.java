package io.github.lambdaorm.gateway.query;

import java.util.function.Function;

/**
 * The metamodel of an entity on a path of a query ({@code p}, {@code p.category}): its properties as typed
 * expressions and its relations. The one of each entity is generated (or written) as
 *
 * <pre>{@code
 * public final class QProduct extends EntityPath {
 *     public QProduct(String path) { super(path); }
 *     public final NumberExpr<Integer> id = number("id");
 *     public final StringExpr name = string("name");
 *     public QCategory category() { return one("category", QCategory::new); }
 *     public ListPath<QOrderDetail> details() { return many("details", QOrderDetail::new); }
 * }
 * }</pre>
 *
 * Relations are methods: an entity and its relations refer to each other.
 */
public abstract class EntityPath extends Expr {
	private final String path;

	protected EntityPath(String path) {
		super(path(path));
		this.path = path;
	}

	private String at(String name) {
		return path + "." + name;
	}

	protected final StringExpr string(String name) {
		return new StringExpr(at(name));
	}

	protected final <N extends Number> NumberExpr<N> number(String name) {
		return new NumberExpr<>(at(name));
	}

	protected final DateExpr date(String name) {
		return new DateExpr(at(name));
	}

	protected final Condition bool(String name) {
		return new Condition(at(name));
	}

	/** A property of a type with no operations of its own (json, vector, point…): compared with eq, ne, isNull. */
	protected final Expr other(String name) {
		return new Expr(path(at(name))) {
		};
	}

	protected final <E extends EntityPath> E one(String name, Function<String, E> meta) {
		return meta.apply(at(name));
	}

	protected final <E extends EntityPath> ListPath<E> many(String name, Function<String, E> meta) {
		return new ListPath<>(at(name), meta);
	}
}
