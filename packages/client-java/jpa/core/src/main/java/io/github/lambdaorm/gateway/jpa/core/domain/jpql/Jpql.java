package io.github.lambdaorm.gateway.jpa.core.domain.jpql;

import java.util.List;

/**
 * The tree of a statement of JPQL (Jakarta Persistence 3.1 and 3.2, chapter 4), as {@link JpqlParser} reads it: the
 * same for a query of Criteria. Immutable.
 */
public final class Jpql {
	private Jpql() {
	}

	/** A statement: a select, an update or a delete */
	public sealed interface Statement permits Select, Update, Delete {
	}

	/**
	 * @param distinct SELECT DISTINCT
	 * @param items what it selects
	 * @param from the entity and its variable
	 * @param joins the joins
	 * @param where the condition, or null
	 * @param groupBy GROUP BY
	 * @param having the condition of HAVING, or null
	 * @param orderBy ORDER BY
	 */
	public record Select(boolean distinct, List<Item> items, From from, List<Join> joins, Expr where, List<Expr> groupBy, Expr having,
		List<Order> orderBy) implements Statement {
	}

	/**
	 * @param from the entity and its variable
	 * @param sets the assignments
	 * @param where the condition, or null
	 */
	public record Update(From from, List<Set> sets, Expr where) implements Statement {
	}

	/**
	 * @param from the entity and its variable
	 * @param where the condition, or null
	 */
	public record Delete(From from, Expr where) implements Statement {
	}

	/**
	 * @param entity the name of the entity (its {@code @Entity(name)})
	 * @param variable its variable
	 */
	public record From(String entity, String variable) {
	}

	/**
	 * @param left a LEFT (OUTER) JOIN
	 * @param fetch a JOIN FETCH
	 * @param path what it joins: a variable and a relation
	 * @param variable its variable, or null
	 */
	public record Join(boolean left, boolean fetch, Path path, String variable) {
	}

	/**
	 * @param expr what it selects
	 * @param alias AS alias, or null
	 */
	public record Item(Expr expr, String alias) {
	}

	/**
	 * @param expr the expression, or a result variable (a {@link Path} of one name)
	 * @param descending DESC
	 */
	public record Order(Expr expr, boolean descending) {
	}

	/**
	 * @param path the attribute
	 * @param value its new value
	 */
	public record Set(Path path, Expr value) {
	}

	/** An expression (a condition too) */
	public sealed interface Expr permits Path, Param, Literal, Binary, Unary, Call, Compare, Between, Like, In, IsNull, And, Or, Not, New, Subquery, Exists,
		Quantified, InSubquery, Empty, MemberOf, Unsupported {
	}

	/**
	 * A path: a variable and its fields ({@code o.customer.name}), or an identifier alone (a variable, a result variable,
	 * the name of a constant: {@code com.acme.Status.ACTIVE} is all fields of a first one).
	 *
	 * @param variable the first name
	 * @param fields the others
	 */
	public record Path(String variable, List<String> fields) implements Expr {
		@Override
		public String toString() {
			return fields.isEmpty() ? variable : variable + "." + String.join(".", fields);
		}
	}

	/**
	 * A parameter: {@code :name} or {@code ?1}.
	 *
	 * @param name its name, or its position as a text
	 * @param positional {@code ?n}
	 */
	public record Param(String name, boolean positional) implements Expr {
	}

	/**
	 * A literal: a String, a Long, a BigDecimal, a Double, a Boolean, or null.
	 *
	 * @param value the value
	 */
	public record Literal(Object value) implements Expr {
	}

	/**
	 * @param op {@code + - * /}
	 * @param left the left one
	 * @param right the right one
	 */
	public record Binary(String op, Expr left, Expr right) implements Expr {
	}

	/**
	 * @param op {@code -} or {@code +}
	 * @param expr the expression
	 */
	public record Unary(String op, Expr expr) implements Expr {
	}

	/**
	 * A function or an aggregate ({@code UPPER(x)}, {@code COUNT(DISTINCT o)}, {@code CURRENT_DATE}).
	 *
	 * @param name its name, in upper case
	 * @param args its arguments
	 * @param distinct DISTINCT, in an aggregate
	 */
	public record Call(String name, List<Expr> args, boolean distinct) implements Expr {
	}

	/**
	 * @param op {@code = <> < <= > >=}
	 * @param left the left one
	 * @param right the right one
	 */
	public record Compare(String op, Expr left, Expr right) implements Expr {
	}

	/**
	 * @param expr the expression
	 * @param low the low end
	 * @param high the high end
	 * @param not NOT BETWEEN
	 */
	public record Between(Expr expr, Expr low, Expr high, boolean not) implements Expr {
	}

	/**
	 * @param expr the expression
	 * @param pattern the pattern
	 * @param escape the escape character, or null
	 * @param not NOT LIKE
	 */
	public record Like(Expr expr, Expr pattern, Expr escape, boolean not) implements Expr {
	}

	/**
	 * @param expr the expression
	 * @param items the values (or one parameter with a collection)
	 * @param not NOT IN
	 */
	public record In(Expr expr, List<Expr> items, boolean not) implements Expr {
	}

	/**
	 * @param expr the expression
	 * @param not IS NOT NULL
	 */
	public record IsNull(Expr expr, boolean not) implements Expr {
	}

	/**
	 * @param left the left one
	 * @param right the right one
	 */
	public record And(Expr left, Expr right) implements Expr {
	}

	/**
	 * @param left the left one
	 * @param right the right one
	 */
	public record Or(Expr left, Expr right) implements Expr {
	}

	/** @param expr the condition */
	public record Not(Expr expr) implements Expr {
	}

	/**
	 * A constructor expression: {@code NEW com.acme.Summary(o.id, o.total)}.
	 *
	 * @param type the name of the class
	 * @param args its arguments
	 */
	public record New(String type, List<Expr> args) implements Expr {
	}

	/**
	 * A subquery: a SELECT inside an expression (L1 of λORM)
	 *
	 * @param select its SELECT
	 */
	public record Subquery(Select select) implements Expr {
	}

	/**
	 * EXISTS (SELECT …)
	 *
	 * @param query the subquery
	 */
	public record Exists(Subquery query) implements Expr {
	}

	/**
	 * ALL, ANY or SOME (SELECT …), the right side of a comparison
	 *
	 * @param quantifier ALL, ANY or SOME
	 * @param query the subquery
	 */
	public record Quantified(String quantifier, Subquery query) implements Expr {
	}

	/**
	 * x [NOT] IN (SELECT …)
	 *
	 * @param expr the value
	 * @param query the subquery
	 * @param not NOT IN
	 */
	public record InSubquery(Expr expr, Subquery query, boolean not) implements Expr {
	}

	/**
	 * a collection IS [NOT] EMPTY
	 *
	 * @param collection the path of the collection
	 * @param not IS NOT EMPTY
	 */
	public record Empty(Expr collection, boolean not) implements Expr {
	}

	/**
	 * x [NOT] MEMBER [OF] a collection
	 *
	 * @param value the value (an entity, a parameter)
	 * @param collection the path of the collection
	 * @param not NOT MEMBER
	 */
	public record MemberOf(Expr value, Expr collection, boolean not) implements Expr {
	}

	/**
	 * What the parser reads but λORM can't do yet: a construct of JPQL without a translation yet
	 *
	 * @param what what it is
	 * @param why what it needs
	 */
	public record Unsupported(String what, String why) implements Expr {
	}
}
