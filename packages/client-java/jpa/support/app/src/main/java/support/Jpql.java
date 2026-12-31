package support;

import static support.Mapping.read;
import static support.Mapping.write;
import static support.Matrix.is;

import jakarta.persistence.Query;
import jakarta.persistence.Tuple;
import java.util.List;
import support.Model.*;

/** JPQL on the fixture of Main: ada (10, two purchases), bob (20, one), eve (30, without email nor purchases) */
final class Jpql {
	/** the names of the customers a condition gives */
	private static final String WHO = "SELECT c.name FROM Customer c WHERE ";

	private Jpql() {
	}

	static List<?> all(String jpql, Object... parameters) {
		return read(em -> {
			Query q = em.createQuery(jpql);
			for (int i = 0; i < parameters.length; i += 2) q.setParameter((String) parameters[i], parameters[i + 1]);
			return q.getResultList();
		});
	}

	private static void yes(Matrix m, String name, String jpql, Object expected, Object... parameters) {
		m.yes(name, () -> is(all(jpql, parameters), expected));
	}

	private static void no(Matrix m, String name, String error, String jpql) {
		m.no(name, error, () -> all(jpql));
	}

	static void run(Matrix m) {
		m.area("JPQL");
		m.feature("jpql-select", "SELECT");
		yes(m, "one value", "SELECT c.name FROM Customer c ORDER BY c.name", List.of("ada", "bob", "eve"));
		yes(m, "several values", "SELECT c.name, c.score FROM Customer c WHERE c.score < 25 ORDER BY c.name", List.of(List.of("ada", 10), List.of("bob", 20)));
		m.yes("entities", () -> is(read(em -> em.createQuery("SELECT c FROM Customer c WHERE c.score = 20", Customer.class).getSingleResult().name), "bob"));
		yes(m, "DISTINCT", "SELECT DISTINCT c.level FROM Customer c ORDER BY c.level", List.of("BASIC", "GOLD"));
		m.yes("NEW", () -> is(read(em -> em.createQuery("SELECT NEW support.Jpql$Row(c.name, c.score) FROM Customer c WHERE c.score = 10", Row.class).getSingleResult().toString()), "Row[name=ada, score=10]"));
		m.yes("Tuple", () -> is(read(em -> em.createQuery("SELECT c.name AS n FROM Customer c WHERE c.score = 10", Tuple.class).getSingleResult().get("n")), "ada"));
		yes(m, "a value of a relation", "SELECT p.customer.name FROM Purchase p WHERE p.units = 3", List.of("bob"));
		m.no("the entities of a JOIN", "selecting the entities of a JOIN", () -> is(read(em -> em.createQuery("SELECT k FROM Purchase p JOIN p.courier k WHERE p.units = 1", Courier.class).getSingleResult().name), "fast"));
		m.feature("jpql-where", "WHERE");
		yes(m, "= <> < <= > >=", WHO + "c.score >= 10 AND c.score < 30 AND c.score > 5 AND c.score <= 20 AND c.name <> 'bob'", List.of("ada"));
		yes(m, "AND, OR, NOT", WHO + "NOT (c.score = 10 OR c.score = 20)", List.of("eve"));
		yes(m, "BETWEEN", WHO + "c.score BETWEEN 15 AND 25", List.of("bob"));
		yes(m, "LIKE, with ESCAPE", WHO + "c.name LIKE 'a%' OR c.name LIKE '\\_%' ESCAPE '\\'", List.of("ada"));
		yes(m, "IN, a list and a parameter", WHO + "c.name IN ('ada', 'bob') AND c.name IN :names", List.of("ada"), "names", List.of("ada", "eve"));
		yes(m, "IS NULL, IS NOT NULL", WHO + "c.email IS NULL AND c.name IS NOT NULL", List.of("eve"));
		yes(m, "an enum", WHO + "c.level = support.Model$Level.GOLD", List.of("ada"));
		yes(m, "an enum as a parameter", WHO + "c.level = :l", List.of("ada"), "l", Level.GOLD);
		yes(m, "an embedded value", WHO + "c.address.city = 'Rosario'", List.of("bob"));
		yes(m, "+ - * /", WHO + "c.score * 2 + 1 = 41 AND c.score / 2 - 1 = 9", List.of("bob"));
		m.feature("jpql-join", "JOIN");
		yes(m, "JOIN of a relation and of a list", "SELECT p.units FROM Customer c JOIN c.purchases p JOIN p.courier k WHERE k.name = 'fast' ORDER BY p.units", List.of(1, 3));
		yes(m, "JOIN of a many-to-many", "SELECT p.units FROM Purchase p JOIN p.tags t WHERE t.code = 'red' ORDER BY p.units", List.of(1, 2));
		m.yes("JOIN FETCH", () -> read(em -> {
			Customer c = em.createQuery("SELECT DISTINCT c FROM Customer c JOIN FETCH c.purchases WHERE c.name = 'ada'", Customer.class).getSingleResult();
			Matrix.that(Main.emf.getPersistenceUnitUtil().isLoaded(c, "purchases"), "loaded");
			return null;
		}));
		yes(m, "INNER JOIN … ON", "SELECT p.units FROM Customer c JOIN c.purchases p ON p.units > 1 ORDER BY p.units", List.of(2, 3));
		no(m, "LEFT JOIN that keeps the rows without the relation, unless the schema has join: left in it", "declare join: left", "SELECT p.units, k.name FROM Purchase p LEFT JOIN p.courier k ORDER BY p.units");
		no(m, "LEFT JOIN … ON", "LEFT JOIN … ON is not supported", "SELECT p.units FROM Purchase p LEFT JOIN p.courier k ON k.name = 'fast'");
		no(m, "JOIN of an entity (not of a relation)", "a JOIN of an entity", "SELECT p.units FROM Purchase p JOIN Customer c ON c.id = p.customer.id");
		no(m, "two entities in FROM", "a second entity in FROM", "SELECT p.units FROM Purchase p, Customer c WHERE c.id = p.customer.id");
		m.feature("jpql-group", "GROUP BY, HAVING and aggregates");
		yes(m, "COUNT, SUM, MIN, MAX", "SELECT COUNT(c), SUM(c.score), MIN(c.score), MAX(c.score) FROM Customer c", List.of(List.of(3, 60, 10, 30)));
		yes(m, "AVG", "SELECT AVG(c.score) FROM Customer c", List.of(20));
		yes(m, "COUNT(DISTINCT …)", "SELECT COUNT(DISTINCT c.address.city) FROM Customer c", List.of(2));
		yes(m, "GROUP BY and HAVING", "SELECT c.address.city, COUNT(c) FROM Customer c GROUP BY c.address.city HAVING COUNT(c) > 1", List.of(List.of("Cordoba", 2)));
		m.feature("jpql-order", "ORDER BY and pages");
		yes(m, "ASC, DESC, several", "SELECT c.name FROM Customer c ORDER BY c.level DESC, c.name DESC", List.of("ada", "eve", "bob"));
		m.yes("setFirstResult, setMaxResults", () -> is(read(em -> em.createQuery("SELECT c.name FROM Customer c ORDER BY c.name").setFirstResult(1).setMaxResults(1).getResultList()), List.of("bob")));
		m.yes("getResultStream", () -> is(read(em -> em.createQuery("SELECT c FROM Customer c", Customer.class).getResultStream().count()), 3));
		m.feature("jpql-subqueries", "Subqueries");
		yes(m, "EXISTS, NOT EXISTS", WHO + "NOT EXISTS (SELECT p FROM Purchase p WHERE p.customer = c) AND EXISTS (SELECT x FROM Customer x WHERE x.score = 10)", List.of("eve"));
		yes(m, "IN (SELECT …)", WHO + "c.id IN (SELECT p.customer.id FROM Purchase p WHERE p.units = 3)", List.of("bob"));
		yes(m, "ALL, ANY", WHO + "c.score >= ALL (SELECT x.score FROM Customer x) AND c.score > ANY (SELECT x.score FROM Customer x)", List.of("eve"));
		yes(m, "as a value", WHO + "c.score > (SELECT AVG(x.score) FROM Customer x)", List.of("eve"));
		yes(m, "IS EMPTY", WHO + "c.purchases IS EMPTY", List.of("eve"));
		yes(m, "SIZE", WHO + "SIZE(c.purchases) = 2", List.of("ada"));
		yes(m, "MEMBER OF", "SELECT p.units FROM Purchase p, IN(p.tags) t WHERE t.code = 'blue'", List.of(1));
		m.feature("jpql-text", "Functions of text");
		yes(m, "UPPER, LOWER, CONCAT", "SELECT UPPER(c.name), LOWER(c.name), CONCAT(c.name, '-', c.address.zip) FROM Customer c WHERE c.score = 10", List.of(List.of("ADA", "ada", "ada-5000")));
		yes(m, "LENGTH, SUBSTRING", "SELECT LENGTH(c.address.city), SUBSTRING(c.address.city, 1, 3) FROM Customer c WHERE c.score = 10", List.of(List.of(7, "Cor")));
		yes(m, "TRIM", "SELECT TRIM(CONCAT('  ', c.name, ' ')), TRIM(LEADING 'a' FROM c.name) FROM Customer c WHERE c.score = 10", List.of(List.of("ada", "da")));
		yes(m, "LOCATE", "SELECT LOCATE('d', c.name) FROM Customer c WHERE c.score = 10", List.of(2));
		no(m, "LOCATE from a position", "operator does not exist: integer + text", "SELECT LOCATE('a', c.name, 2) FROM Customer c WHERE c.score = 10");
		m.feature("jpql-math", "Functions of numbers");
		yes(m, "ABS, MOD, SQRT", "SELECT ABS(0 - c.score), MOD(c.score, 3), SQRT(c.credit) FROM Customer c WHERE c.score = 10", List.of(List.of(10, 1, 10)));
		yes(m, "CEILING, FLOOR, ROUND", "SELECT CEILING(c.credit), FLOOR(c.credit), ROUND(c.credit, 0) FROM Customer c WHERE c.score = 20", List.of(List.of(51, 50, 51)));
		yes(m, "EXP, LN, POWER, SIGN", "SELECT EXP(0), LN(1), POWER(c.score, 2), SIGN(c.score) FROM Customer c WHERE c.score = 10", List.of(List.of(1, 0, 100, 1)));
		m.feature("jpql-dates", "Functions of dates");
		m.yes("CURRENT_DATE, CURRENT_TIMESTAMP as values", () -> is(all("SELECT CURRENT_DATE FROM Customer c WHERE c.score = 10").size() + all("SELECT CURRENT_TIMESTAMP FROM Customer c WHERE c.score = 10").size(), 2));
		no(m, "a date compared with CURRENT_DATE", "operator does not exist: date < text", WHO + "c.since < CURRENT_DATE AND c.score = 10");
		no(m, "a date and time compared with CURRENT_TIMESTAMP", "operator does not exist: timestamp without time zone > text", "SELECT p.units FROM Purchase p WHERE p.placed > CURRENT_TIMESTAMP");
		yes(m, "EXTRACT of a date", "SELECT EXTRACT(YEAR FROM p.placed), EXTRACT(MONTH FROM p.placed), EXTRACT(DAY FROM p.placed) FROM Purchase p WHERE p.units = 1", List.of(List.of(2026, 3, 4)));
		yes(m, "EXTRACT of a date and time", "SELECT EXTRACT(HOUR FROM p.placed), EXTRACT(MINUTE FROM p.placed) FROM Purchase p WHERE p.units = 1", List.of(List.of(10, 20)));
		no(m, "EXTRACT of a time", "cannot cast type time", "SELECT EXTRACT(HOUR FROM p.hour), EXTRACT(MINUTE FROM p.hour) FROM Purchase p WHERE p.units = 1");
		m.feature("jpql-case", "CASE, COALESCE, NULLIF");
		yes(m, "CASE", "SELECT CASE WHEN c.score > 15 THEN 'high' ELSE 'low' END FROM Customer c ORDER BY c.name", List.of("low", "high", "high"));
		yes(m, "COALESCE, NULLIF", "SELECT COALESCE(c.email, 'none'), NULLIF(c.name, 'eve') FROM Customer c WHERE c.score = 30", List.of(java.util.Arrays.asList("none", null).toString()));
		m.feature("jpql-types", "TYPE and TREAT");
		m.yes("TYPE", () -> {
			CashPayment p = new CashPayment();
			p.amount = 77;
			p.changed = 3;
			write(em -> em.persist(p));
			is(read(em -> em.createQuery("SELECT p.amount FROM Payment p WHERE TYPE(p) = CashPayment AND p.amount = 77").getResultList()), List.of(77));
		});
		yes(m, "TREAT in WHERE", "SELECT p.amount FROM Payment p WHERE TREAT(p AS CashPayment).changed = 3", List.of(77));
		m.feature("jpql-cast", "CAST");
		no(m, "CAST", "CAST: not supported", "SELECT CAST(c.score AS STRING) FROM Customer c");
		m.feature("jpql-function", "FUNCTION(…): a function of the database, declared in the schema");
		yes(m, "FUNCTION", "SELECT FUNCTION('twice', c.score) FROM Customer c WHERE c.score = 10", List.of(20));
		m.feature("jpql-bulk", "UPDATE and DELETE in bulk");
		m.yes("UPDATE, DELETE", () -> {
			Courier k = new Courier();
			k.name = "bulk";
			write(em -> em.persist(k));
			write(em -> is(em.createQuery("UPDATE Courier k SET k.name = 'bulk2' WHERE k.name = 'bulk'").executeUpdate(), 1));
			write(em -> is(em.createQuery("DELETE FROM Courier k WHERE k.name = 'bulk2'").executeUpdate(), 1));
		});
		m.yes("with a subquery", () -> write(em -> is(em.createQuery("DELETE FROM Courier k WHERE k.name = 'nobody' AND NOT EXISTS (SELECT p FROM Purchase p WHERE p.courier = k)").executeUpdate(), 0)));
		m.feature("named-queries", "@NamedQuery");
		m.yes("createNamedQuery", () -> is(read(em -> em.createNamedQuery("Customer.byCity", Customer.class).setParameter("city", "Cordoba").getResultList().stream().map(c -> c.name).toList()), List.of("ada", "eve")));
	}

	public record Row(String name, int score) {
	}
}
