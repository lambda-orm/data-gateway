package io.github.lambdaorm.gateway.jpa.core.domain.jpql;

import io.github.lambdaorm.gateway.jpa.core.domain.PersistenceError;
import io.github.lambdaorm.gateway.jpa.core.domain.jpql.Jpql.And;
import io.github.lambdaorm.gateway.jpa.core.domain.jpql.Jpql.Between;
import io.github.lambdaorm.gateway.jpa.core.domain.jpql.Jpql.Binary;
import io.github.lambdaorm.gateway.jpa.core.domain.jpql.Jpql.Call;
import io.github.lambdaorm.gateway.jpa.core.domain.jpql.Jpql.Compare;
import io.github.lambdaorm.gateway.jpa.core.domain.jpql.Jpql.Delete;
import io.github.lambdaorm.gateway.jpa.core.domain.jpql.Jpql.Empty;
import io.github.lambdaorm.gateway.jpa.core.domain.jpql.Jpql.Exists;
import io.github.lambdaorm.gateway.jpa.core.domain.jpql.Jpql.Expr;
import io.github.lambdaorm.gateway.jpa.core.domain.jpql.Jpql.From;
import io.github.lambdaorm.gateway.jpa.core.domain.jpql.Jpql.In;
import io.github.lambdaorm.gateway.jpa.core.domain.jpql.Jpql.InSubquery;
import io.github.lambdaorm.gateway.jpa.core.domain.jpql.Jpql.IsNull;
import io.github.lambdaorm.gateway.jpa.core.domain.jpql.Jpql.Item;
import io.github.lambdaorm.gateway.jpa.core.domain.jpql.Jpql.Join;
import io.github.lambdaorm.gateway.jpa.core.domain.jpql.Jpql.Like;
import io.github.lambdaorm.gateway.jpa.core.domain.jpql.Jpql.Literal;
import io.github.lambdaorm.gateway.jpa.core.domain.jpql.Jpql.MemberOf;
import io.github.lambdaorm.gateway.jpa.core.domain.jpql.Jpql.New;
import io.github.lambdaorm.gateway.jpa.core.domain.jpql.Jpql.Not;
import io.github.lambdaorm.gateway.jpa.core.domain.jpql.Jpql.Or;
import io.github.lambdaorm.gateway.jpa.core.domain.jpql.Jpql.Order;
import io.github.lambdaorm.gateway.jpa.core.domain.jpql.Jpql.Param;
import io.github.lambdaorm.gateway.jpa.core.domain.jpql.Jpql.Path;
import io.github.lambdaorm.gateway.jpa.core.domain.jpql.Jpql.Quantified;
import io.github.lambdaorm.gateway.jpa.core.domain.jpql.Jpql.Select;
import io.github.lambdaorm.gateway.jpa.core.domain.jpql.Jpql.Statement;
import io.github.lambdaorm.gateway.jpa.core.domain.jpql.Jpql.Subquery;
import io.github.lambdaorm.gateway.jpa.core.domain.jpql.Jpql.Unary;
import io.github.lambdaorm.gateway.jpa.core.domain.jpql.Jpql.Unsupported;
import io.github.lambdaorm.gateway.jpa.core.domain.jpql.Jpql.Update;
import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Set;

/**
 * A parser of JPQL written by hand (§5.1 of the analysis): its text to the tree of {@link Jpql}, by recursive descent
 * with the precedence of the specification (OR, AND, NOT, the predicates, + -, * /, the unary ones). What it reads but
 * λORM can't do yet (a subquery, CASE…) is a node {@link Unsupported}: the planner says why. A text that is not JPQL is
 * an error (ARGUMENT) with the position.
 */
public final class JpqlParser {
	private enum Kind {
		IDENT,
		STRING,
		NUMBER,
		PARAM,
		OP,
		END
	}

	private record Token(Kind kind, String text, int at) {
		boolean is(String word) {
			return kind == Kind.IDENT && text.equalsIgnoreCase(word);
		}

		boolean op(String symbol) {
			return kind == Kind.OP && text.equals(symbol);
		}
	}

	private static final Set<String> RESERVED = Set.of("SELECT", "FROM", "WHERE", "GROUP", "HAVING", "ORDER", "BY", "AND", "OR", "NOT", "AS", "JOIN",
		"LEFT", "INNER", "OUTER", "FETCH", "ON", "DISTINCT", "BETWEEN", "LIKE", "IN", "IS", "NULL", "ESCAPE", "ASC", "DESC", "UPDATE", "SET", "DELETE",
		"MEMBER", "OF", "EMPTY", "EXISTS", "ALL", "ANY", "SOME", "CASE", "WHEN", "THEN", "ELSE", "END", "NEW", "NULLS", "FIRST", "LAST", "UNION",
		"INTERSECT", "EXCEPT");

	private final String text;
	private final List<Token> tokens;
	private int i;

	private JpqlParser(String text) {
		this.text = text;
		this.tokens = lex(text);
	}

	/**
	 * @param text a statement of JPQL
	 * @return its tree
	 * @throws PersistenceError (ARGUMENT) when it is not JPQL
	 */
	public static Statement parse(String text) {
		JpqlParser p = new JpqlParser(text);
		Statement s = p.statement();
		if (p.peek().kind() != Kind.END) throw p.error("the end of the statement");
		return s;
	}

	// ---- the lexer

	private static List<Token> lex(String text) {
		List<Token> tokens = new ArrayList<>();
		int n = text.length();
		int k = 0;
		while (k < n) {
			char c = text.charAt(k);
			if (Character.isWhitespace(c)) {
				k++;
			} else if (c == '\'') {
				StringBuilder b = new StringBuilder();
				int start = k++;
				while (true) {
					if (k >= n) throw new PersistenceError(PersistenceError.Kind.ARGUMENT, "JPQL: a text without its end, at " + start + ": " + text);
					char d = text.charAt(k++);
					if (d == '\'') {
						if (k < n && text.charAt(k) == '\'') {
							b.append('\'');
							k++;
						} else {
							break;
						}
					} else {
						b.append(d);
					}
				}
				tokens.add(new Token(Kind.STRING, b.toString(), start));
			} else if (Character.isDigit(c) || c == '.' && k + 1 < n && Character.isDigit(text.charAt(k + 1))) {
				int start = k;
				while (k < n && (Character.isLetterOrDigit(text.charAt(k)) || text.charAt(k) == '.'
					|| (text.charAt(k) == '+' || text.charAt(k) == '-') && (text.charAt(k - 1) == 'e' || text.charAt(k - 1) == 'E'))) {
					k++;
				}
				tokens.add(new Token(Kind.NUMBER, text.substring(start, k), start));
			} else if (c == ':' || c == '?') {
				int start = k++;
				while (k < n && (Character.isLetterOrDigit(text.charAt(k)) || text.charAt(k) == '_')) k++;
				tokens.add(new Token(Kind.PARAM, text.substring(start, k), start));
			} else if (Character.isJavaIdentifierStart(c)) {
				int start = k;
				while (k < n && Character.isJavaIdentifierPart(text.charAt(k))) k++;
				tokens.add(new Token(Kind.IDENT, text.substring(start, k), start));
			} else {
				int start = k;
				String two = k + 1 < n ? text.substring(k, k + 2) : "";
				if (two.equals("<>") || two.equals("<=") || two.equals(">=") || two.equals("!=") || two.equals("||")) {
					tokens.add(new Token(Kind.OP, two, start));
					k += 2;
				} else if ("=<>+-*/(),.{}".indexOf(c) >= 0) {
					tokens.add(new Token(Kind.OP, String.valueOf(c), start));
					k++;
				} else {
					throw new PersistenceError(PersistenceError.Kind.ARGUMENT, "JPQL: '" + c + "' at " + k + ": " + text);
				}
			}
		}
		tokens.add(new Token(Kind.END, "", n));
		return tokens;
	}

	// ---- helpers

	private Token peek() {
		return tokens.get(i);
	}

	private Token peek(int ahead) {
		return tokens.get(Math.min(i + ahead, tokens.size() - 1));
	}

	private Token next() {
		return tokens.get(i++);
	}

	private boolean accept(String word) {
		if (peek().is(word)) {
			i++;
			return true;
		}
		return false;
	}

	private boolean acceptOp(String symbol) {
		if (peek().op(symbol)) {
			i++;
			return true;
		}
		return false;
	}

	private void expect(String word) {
		if (!accept(word)) throw error(word);
	}

	private void expectOp(String symbol) {
		if (!acceptOp(symbol)) throw error("'" + symbol + "'");
	}

	private PersistenceError error(String expected) {
		Token t = peek();
		String found = t.kind() == Kind.END ? "the end" : "'" + t.text() + "'";
		return new PersistenceError(PersistenceError.Kind.ARGUMENT, "JPQL: " + expected + " expected, " + found + " at " + t.at() + ": " + text);
	}

	private String identifier() {
		Token t = peek();
		if (t.kind() != Kind.IDENT) throw error("a name");
		i++;
		return t.text();
	}

	/** A variable: an identifier that is not a reserved word */
	private String variable() {
		Token t = peek();
		if (t.kind() != Kind.IDENT || RESERVED.contains(t.text().toUpperCase(Locale.ROOT))) return null;
		i++;
		return t.text();
	}

	// ---- statements

	private Statement statement() {
		if (accept("SELECT")) return select(true);
		if (peek().is("FROM")) return select(false);
		if (accept("UPDATE")) return update();
		if (accept("DELETE")) return delete();
		throw error("SELECT, UPDATE or DELETE");
	}

	private Select select(boolean withSelect) {
		boolean distinct = false;
		List<Item> items = new ArrayList<>();
		if (withSelect) {
			distinct = accept("DISTINCT");
			do {
				items.add(item());
			} while (acceptOp(","));
		}
		expect("FROM");
		From from = from();
		List<Join> joins = new ArrayList<>();
		while (true) {
			if (acceptOp(",")) {
				// IN(c.orders) o: a collection member declaration, a JOIN of the collection
				if (accept("IN")) {
					expectOp("(");
					Expr p = path();
					expectOp(")");
					accept("AS");
					String variable = variable();
					if (!(p instanceof Path path) || path.fields().isEmpty() || variable == null) throw error("IN(a collection) and its variable");
					joins.add(new Join(false, false, path, variable));
					continue;
				}
				throw new PersistenceError(PersistenceError.Kind.ARGUMENT, "JPQL: a second entity in FROM (a cross join) is not supported: use a JOIN of a relation: " + text);
			}
			Join j = join();
			if (j == null) break;
			joins.add(j);
		}
		// 3.2: FROM Order o (the variable), without SELECT
		if (items.isEmpty()) items.add(new Item(new Path(from.variable(), List.of()), null));
		Expr where = accept("WHERE") ? condition() : null;
		// the ON of an inner join of a relation: a condition of the WHERE (λORM joins by the relation)
		for (Expr on : ons) where = where == null ? on : new And(on, where);
		ons.clear();
		List<Expr> groupBy = new ArrayList<>();
		if (accept("GROUP")) {
			expect("BY");
			do {
				groupBy.add(additive());
			} while (acceptOp(","));
		}
		Expr having = accept("HAVING") ? condition() : null;
		List<Order> orderBy = new ArrayList<>();
		if (accept("ORDER")) {
			expect("BY");
			do {
				Expr e = additive();
				boolean desc = false;
				if (accept("DESC")) {
					desc = true;
				} else {
					accept("ASC");
				}
				if (accept("NULLS")) {
					if (!accept("FIRST")) expect("LAST");
				}
				orderBy.add(new Order(e, desc));
			} while (acceptOp(","));
		}
		if (peek().is("UNION") || peek().is("INTERSECT") || peek().is("EXCEPT")) {
			throw new PersistenceError(PersistenceError.Kind.UNSUPPORTED, "JPQL: " + peek().text().toUpperCase(Locale.ROOT)
				+ " is not supported: λORM has no set operations (L2 of the analysis): " + text);
		}
		return new Select(distinct, List.copyOf(items), from, List.copyOf(joins), where, List.copyOf(groupBy), having, List.copyOf(orderBy));
	}

	private From from() {
		String entity = identifier();
		// a subquery from a collection of a variable of the enclosing query: FROM c.orders o
		while (acceptOp(".")) entity = entity + "." + identifier();
		accept("AS");
		String variable = variable();
		// 3.2: an entity without a variable is "this"
		return new From(entity, variable == null ? "this" : variable);
	}

	/** the conditions of the ON of the inner joins of the query being read */
	private final List<Expr> ons = new ArrayList<>();

	private Join join() {
		int start = i;
		boolean left = false;
		if (accept("LEFT")) {
			left = true;
			accept("OUTER");
		} else {
			accept("INNER");
		}
		if (!accept("JOIN")) {
			i = start;
			return null;
		}
		boolean fetch = accept("FETCH");
		if (accept("TREAT")) throw new PersistenceError(PersistenceError.Kind.UNSUPPORTED, "JPQL: TREAT is not supported: " + text);
		Expr p = path();
		if (!(p instanceof Path path) || path.fields().isEmpty()) {
			throw new PersistenceError(PersistenceError.Kind.UNSUPPORTED, "JPQL: a JOIN of an entity (not of a relation) is not supported: " + text);
		}
		accept("AS");
		String variable = variable();
		if (accept("ON")) {
			if (left || fetch) {
				throw new PersistenceError(PersistenceError.Kind.UNSUPPORTED, "JPQL: LEFT JOIN … ON is not supported: λORM joins by the relation (L9 of the analysis): " + text);
			}
			ons.add(condition());
		}
		return new Join(left, fetch, path, variable);
	}

	private Item item() {
		if (accept("NEW")) {
			StringBuilder type = new StringBuilder(identifier());
			while (acceptOp(".")) type.append('.').append(identifier());
			expectOp("(");
			List<Expr> args = new ArrayList<>();
			do {
				args.add(additive());
			} while (acceptOp(","));
			expectOp(")");
			return new Item(new New(type.toString(), List.copyOf(args)), null);
		}
		// OBJECT(o): the variable o (the syntax of EJB QL, still JPQL)
		if (peek().is("OBJECT") && peek(1).op("(")) {
			next();
			next();
			Expr o = path();
			expectOp(")");
			return new Item(o, null);
		}
		Expr e = additive();
		String alias = null;
		if (accept("AS")) {
			alias = identifier();
		} else {
			alias = variable();
		}
		return new Item(e, alias);
	}

	private Update update() {
		From from = from();
		expect("SET");
		List<Jpql.Set> sets = new ArrayList<>();
		do {
			Expr p = path();
			if (!(p instanceof Path path)) throw error("an attribute");
			expectOp("=");
			sets.add(new Jpql.Set(path, additive()));
		} while (acceptOp(","));
		Expr where = accept("WHERE") ? condition() : null;
		return new Update(from, List.copyOf(sets), where);
	}

	private Delete delete() {
		expect("FROM");
		From from = from();
		Expr where = accept("WHERE") ? condition() : null;
		return new Delete(from, where);
	}

	// ---- conditions

	private Expr condition() {
		Expr e = and();
		while (accept("OR")) e = new Or(e, and());
		return e;
	}

	private Expr and() {
		Expr e = not();
		while (accept("AND")) e = new And(e, not());
		return e;
	}

	private Expr not() {
		if (accept("NOT")) return new Not(not());
		return predicate();
	}

	private Expr predicate() {
		if (accept("EXISTS")) {
			expectOp("(");
			return new Exists(subquery());
		}
		Expr left = additive();
		Token t = peek();
		if (t.kind() == Kind.OP && (t.text().equals("=") || t.text().equals("<>") || t.text().equals("!=") || t.text().equals("<") || t.text().equals("<=")
			|| t.text().equals(">") || t.text().equals(">="))) {
			i++;
			String op = t.text().equals("!=") ? "<>" : t.text();
			if (peek().is("ALL") || peek().is("ANY") || peek().is("SOME")) {
				String quantifier = next().text().toUpperCase(Locale.ROOT);
				expectOp("(");
				return new Compare(op, left, new Quantified(quantifier, subquery()));
			}
			return new Compare(op, left, additive());
		}
		boolean not = accept("NOT");
		if (accept("BETWEEN")) {
			Expr low = additive();
			expect("AND");
			return new Between(left, low, additive(), not);
		}
		if (accept("LIKE")) {
			Expr pattern = additive();
			Expr escape = accept("ESCAPE") ? additive() : null;
			return new Like(left, pattern, escape, not);
		}
		if (accept("IN")) {
			if (peek().kind() == Kind.PARAM) return new In(left, List.of(param(next())), not);
			expectOp("(");
			if (peek().is("SELECT")) return new InSubquery(left, subquery(), not);
			List<Expr> items = new ArrayList<>();
			do {
				items.add(additive());
			} while (acceptOp(","));
			expectOp(")");
			return new In(left, List.copyOf(items), not);
		}
		if (accept("MEMBER")) {
			accept("OF");
			return new MemberOf(left, additive(), not);
		}
		if (not) throw error("BETWEEN, LIKE, IN or MEMBER after NOT");
		if (accept("IS")) {
			boolean isNot = accept("NOT");
			if (accept("NULL")) return new IsNull(left, isNot);
			if (accept("EMPTY")) return new Empty(left, isNot);
			throw error("NULL or EMPTY");
		}
		return left;
	}

	/** A subquery, after its "(": SELECT … ) */
	private Subquery subquery() {
		expect("SELECT");
		Select select = select(true);
		expectOp(")");
		return new Subquery(select);
	}

	/** Skips a parenthesis and what it has: a subquery */
	private void skipParenthesis() {
		expectOp("(");
		skipUntilClose();
	}

	private void skipUntilClose() {
		int depth = 1;
		while (depth > 0) {
			Token t = next();
			if (t.kind() == Kind.END) throw error("')'");
			if (t.op("(")) depth++;
			if (t.op(")")) depth--;
		}
	}

	// ---- expressions

	private Expr additive() {
		Expr e = multiplicative();
		while (true) {
			if (acceptOp("+")) {
				e = fold("+", e, multiplicative());
			} else if (acceptOp("-")) {
				e = fold("-", e, multiplicative());
			} else if (acceptOp("||")) {
				// a || b (3.2): CONCAT
				e = new Call("CONCAT", List.of(e, multiplicative()), false);
			} else {
				return e;
			}
		}
	}

	/**
	 * An operation of two numbers: its value (a source can't tell the type of {@code 3 + 54 * 2} of parameters); else
	 * the operation
	 */
	private static Expr fold(String op, Expr left, Expr right) {
		if (left instanceof Literal a && right instanceof Literal b && a.value() instanceof Number x && b.value() instanceof Number y
			&& !(x instanceof Double) && !(y instanceof Double)) {
			if (x instanceof Long m && y instanceof Long n && op.equals("/")) {
				// integer division: its value when exact, else the source divides
				return n != 0 && m % n == 0 ? new Literal(m / n) : new Binary(op, left, right);
			}
			if (x instanceof Long m && y instanceof Long n) {
				return new Literal(switch (op) {
					case "+" -> m + n;
					case "-" -> m - n;
					default -> m * n;
				});
			}
			BigDecimal m = new BigDecimal(x.toString());
			BigDecimal n = new BigDecimal(y.toString());
			if (op.equals("/") && n.signum() == 0) return new Binary(op, left, right);
			return new Literal(switch (op) {
				case "+" -> m.add(n);
				case "-" -> m.subtract(n);
				case "*" -> m.multiply(n);
				default -> m.divide(n, java.math.MathContext.DECIMAL64);
			});
		}
		return new Binary(op, left, right);
	}

	private Expr multiplicative() {
		Expr e = unary();
		while (true) {
			if (acceptOp("*")) {
				e = fold("*", e, unary());
			} else if (acceptOp("/")) {
				e = fold("/", e, unary());
			} else {
				return e;
			}
		}
	}

	private Expr unary() {
		if (acceptOp("-")) {
			Expr e = unary();
			// a negative number: its literal
			if (e instanceof Literal l && l.value() instanceof Long n) return new Literal(-n);
			if (e instanceof Literal l && l.value() instanceof Double n) return new Literal(-n);
			if (e instanceof Literal l && l.value() instanceof BigDecimal n) return new Literal(n.negate());
			return new Unary("-", e);
		}
		if (acceptOp("+")) return unary();
		return primary();
	}

	private Expr primary() {
		Token t = peek();
		switch (t.kind()) {
			case STRING -> {
				i++;
				return new Literal(t.text());
			}
			case NUMBER -> {
				i++;
				return new Literal(number(t));
			}
			case PARAM -> {
				i++;
				return param(t);
			}
			case OP -> {
				if (t.op("{")) {
					// a JDBC escape: {d '2000-02-14'}, {t '10:00:00'}, {ts '2000-02-14 10:00:00'}
					i++;
					String kind = identifier().toLowerCase(Locale.ROOT);
					Token value = next();
					expectOp("}");
					if (value.kind() != Kind.STRING) throw error("a text in {" + kind + " …}");
					try {
						return new Literal(switch (kind) {
							case "d" -> java.sql.Date.valueOf(value.text());
							case "t" -> java.sql.Time.valueOf(value.text());
							case "ts" -> java.sql.Timestamp.valueOf(value.text());
							default -> throw error("{d …}, {t …} or {ts …}");
						});
					} catch (IllegalArgumentException e) {
						throw new PersistenceError(PersistenceError.Kind.ARGUMENT, "JPQL: {" + kind + " '" + value.text() + "'} is not a date: " + text);
					}
				}
				if (t.op("(")) {
					i++;
					if (peek().is("SELECT")) return subquery();
					Expr e = condition();
					expectOp(")");
					return e;
				}
				throw error("an expression");
			}
			case END -> throw error("an expression");
			default -> {
				// an identifier
			}
		}
		String word = t.text().toUpperCase(Locale.ROOT);
		switch (word) {
			case "TRUE" -> {
				i++;
				return new Literal(Boolean.TRUE);
			}
			case "FALSE" -> {
				i++;
				return new Literal(Boolean.FALSE);
			}
			case "NULL" -> {
				i++;
				return new Literal(null);
			}
			case "CURRENT_DATE", "CURRENT_TIME", "CURRENT_TIMESTAMP" -> {
				i++;
				return new Call(word, List.of(), false);
			}
			case "LOCAL" -> {
				// 3.2: LOCAL DATE, LOCAL TIME, LOCAL DATETIME
				i++;
				return new Call("LOCAL_" + identifier().toUpperCase(Locale.ROOT), List.of(), false);
			}
			case "CASE" -> {
				// CASE WHEN c THEN v … ELSE e END, or CASE x WHEN a THEN v … ELSE e END (each WHEN, x = a): a call CASE_WHEN
				// of its conditions and values in turn, the ELSE last (null without one); the planner writes iif of λORM
				i++;
				Expr operand = peek().is("WHEN") ? null : additive();
				List<Expr> args = new ArrayList<>();
				while (accept("WHEN")) {
					Expr when = operand == null ? condition() : new Compare("=", operand, additive());
					expect("THEN");
					args.add(when);
					args.add(additive());
				}
				if (args.isEmpty()) throw error("CASE without WHEN");
				args.add(accept("ELSE") ? additive() : new Literal(null));
				expect("END");
				return new Call("CASE_WHEN", args, false);
			}
			default -> {
				// a function or a path
			}
		}
		if (peek(1).op("(")) return call();
		return path();
	}

	private Expr call() {
		String name = identifier().toUpperCase(Locale.ROOT);
		expectOp("(");
		List<Expr> args = new ArrayList<>();
		boolean distinct = false;
		if (name.equals("TRIM")) {
			// TRIM([[LEADING | TRAILING | BOTH] [char] FROM] s): TRIM, LTRIM or RTRIM, of the character or of spaces
			String function = accept("LEADING") ? "LTRIM" : accept("TRAILING") ? "RTRIM" : "TRIM";
			accept("BOTH");
			Expr character = null;
			if (!peek().is("FROM") && peek(1).is("FROM")) character = condition();
			accept("FROM");
			Expr of = condition();
			expectOp(")");
			return new Call(function, character == null ? List.of(of) : List.of(of, character), false);
		}
		if (name.equals("EXTRACT") && peek(1).is("FROM")) {
			// EXTRACT(YEAR FROM d): the function of its field (YEAR, QUARTER, MONTH, WEEK, DAY, HOUR, MINUTE, SECOND; 3.2)
			String field = next().text().toUpperCase(Locale.ROOT);
			expect("FROM");
			Expr of = condition();
			expectOp(")");
			if (!List.of("YEAR", "QUARTER", "MONTH", "WEEK", "DAY", "HOUR", "MINUTE", "SECOND").contains(field)) {
				return new Unsupported("EXTRACT(" + field + ")", "not supported by the provider yet (YEAR, QUARTER, MONTH, WEEK, DAY, HOUR, MINUTE and SECOND are)");
			}
			return new Call(field, List.of(of), false);
		}
		if (name.equals("VALUE") && peek(1).op(")")) {
			// VALUE(e) of a join of a Map of entities: its variable
			String variable = identifier();
			expectOp(")");
			return new Path(variable, List.of());
		}
		if (name.equals("TYPE") && peek(1).op(")")) {
			// TYPE(e): the class of the entity, compared with entity names (its discriminator)
			Expr of = path();
			expectOp(")");
			return new Call("TYPE", List.of(of), false);
		}
		if (name.equals("TREAT") && peek(1).is("AS")) {
			// TREAT(e AS Sub).field: the field of the subclass, a property of the entity of the hierarchy (its rows of
			// other classes have it null)
			Expr of = path();
			expect("AS");
			identifier();
			expectOp(")");
			if (!(of instanceof Path p)) throw error("TREAT of a variable");
			List<String> fields = new ArrayList<>(p.fields());
			while (acceptOp(".")) fields.add(identifier());
			return new Path(p.variable(), List.copyOf(fields));
		}
		if (name.equals("CAST") || name.equals("EXTRACT") || name.equals("TREAT") || name.equals("TYPE") || name.equals("KEY") || name.equals("VALUE")
			|| name.equals("ENTRY") || name.equals("INDEX")) {
			skipUntilClose();
			return new Unsupported(name, "not supported by the provider yet");
		}
		if (!peek().op(")")) {
			distinct = accept("DISTINCT");
			do {
				args.add(name.equals("COUNT") && peek().op("*") ? countAll() : condition());
			} while (acceptOp(","));
		}
		expectOp(")");
		return new Call(name, List.copyOf(args), distinct);
	}

	private Expr countAll() {
		next();
		return new Literal(1L);
	}

	private Expr path() {
		String first = identifier();
		List<String> fields = new ArrayList<>();
		while (acceptOp(".")) fields.add(identifier());
		return new Path(first, List.copyOf(fields));
	}

	private static Param param(Token t) {
		String name = t.text().substring(1);
		boolean positional = t.text().charAt(0) == '?';
		if (name.isEmpty()) throw new PersistenceError(PersistenceError.Kind.ARGUMENT, "JPQL: a parameter without a name or a position at " + t.at());
		return new Param(name, positional);
	}

	private static Object number(Token t) {
		String s = t.text();
		char last = Character.toUpperCase(s.charAt(s.length() - 1));
		try {
			if (last == 'L') return Long.valueOf(s.substring(0, s.length() - 1));
			if (last == 'D' || last == 'F') return Double.valueOf(s.substring(0, s.length() - 1));
			if (s.contains(".") || s.contains("e") || s.contains("E")) return new BigDecimal(s);
			return Long.valueOf(s);
		} catch (NumberFormatException e) {
			throw new PersistenceError(PersistenceError.Kind.ARGUMENT, "JPQL: " + s + " is not a number, at " + t.at());
		}
	}
}
