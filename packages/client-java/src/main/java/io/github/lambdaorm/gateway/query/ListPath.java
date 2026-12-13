package io.github.lambdaorm.gateway.query;

import java.util.function.Function;

/**
 * A relation to many ({@code p.details}) in an include: {@code p.details().filter(d -> …).include(d -> d.product())}.
 *
 * @param <E> the metamodel of the entity it brings
 */
public final class ListPath<E extends EntityPath> extends Expr {
	private ListPath(Function<Renderer, String> text) {
		super(text);
	}

	ListPath(String path, Function<String, E> meta) {
		this(path(path));
		this.meta = meta;
	}

	private Function<String, E> meta;

	private ListPath<E> clause(String name, Function<E, ? extends Expr> body) {
		Function<String, E> m = meta;
		ListPath<E> out = new ListPath<>(r -> render(r) + "." + name + "(" + r.lambda(m, body) + ")");
		out.meta = m;
		return out;
	}

	/** @return the rows it brings that meet a condition */
	public ListPath<E> filter(Function<E, Condition> condition) {
		return clause("filter", condition);
	}

	/** @return what each row it brings answers */
	public ListPath<E> map(Function<E, Projection> projection) {
		return clause("map", projection);
	}

	/** @return the rows it brings, in an order: {@code d -> d.name}, {@code d -> d.name.desc()} */
	public ListPath<E> sort(Function<E, ? extends Expr> order) {
		return clause("sort", order);
	}

	/** @return the rows it brings with their relations */
	public ListPath<E> include(Function<E, ? extends Expr> relations) {
		return clause("include", relations);
	}
}
