package io.github.lambdaorm.gateway.jpa.adapter;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import io.github.lambdaorm.gateway.jpa.core.application.QueryPlan;
import io.github.lambdaorm.gateway.jpa.core.application.Session;
import io.github.lambdaorm.gateway.jpa.core.application.SessionFactory;
import io.github.lambdaorm.gateway.jpa.core.domain.PersistenceError;
import io.github.lambdaorm.gateway.jpa.core.domain.Scope;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.Test;

/** JPQL to λORM (§5.1, §5.2 of the analysis): a table of cases, and their runs on a gateway in memory */
class JpqlTest {
	final MappingTest.Memory gateway = new MappingTest.Memory(MappingTest.DOMAIN);
	final SessionFactory factory;

	JpqlTest() {
		List<Class<?>> classes = List.of(MappingTest.Customer.class, MappingTest.Address.class, MappingTest.SkuConverter.class, MappingTest.OrderLine.class,
			MappingTest.Shipment.class, MappingTest.Product.class, MappingTest.Category.class);
		factory = SessionFactory.create(gateway, new JakartaAnnotations(classes), classes, Scope.none());
	}

	/** filter | sort | map | having of a plan */
	String parts(String jpql) {
		QueryPlan p = factory.plan(jpql);
		return p.filter() + " | " + p.sort() + " | " + p.map() + " | " + p.having();
	}

	@Test
	void conditionsAndPaths() {
		assertEquals("(p.name == a0) | null | null | null", parts("SELECT c FROM Customers c WHERE c.name = :name"));
		assertEquals("(p.name == a0) | null | null | null", parts("FROM Customers c WHERE c.name = ?1"));
		assertEquals("((p.addressCity == l0) && !isNull(p.status)) | null | null | null",
			parts("SELECT c FROM Customers c WHERE c.address.city = 'Cordoba' AND c.status IS NOT NULL"));
		assertEquals("(like(upper(p.name), a0) || in(p.status, [l1, l2])) | desc(p.name) | null | null",
			parts("SELECT c FROM Customers c WHERE UPPER(c.name) LIKE :n OR c.status IN ('ACTIVE', 'BLOCKED') ORDER BY c.name DESC"));
		assertEquals("!between(p.version, a0, a1) | [p.addressCity, desc(p.name)] | null | null",
			parts("SELECT c FROM Customers c WHERE c.version NOT BETWEEN :a AND :b ORDER BY c.address.city, c.name DESC"));
		assertEquals("in(p.lineNo, a0) | null | null | null", parts("SELECT s FROM Shipments s WHERE s.lineNo IN :nums"));
		// ESCAPE: '\\' is the default (two arguments); another character goes to λORM (L7)
		assertEquals("like(p.name, a0) | null | null | null", parts("SELECT c FROM Customers c WHERE c.name LIKE :n ESCAPE '\\'"));
		assertEquals("!like(p.name, a0, l1) | null | null | null", parts("SELECT c FROM Customers c WHERE c.name NOT LIKE :n ESCAPE '!'"));
	}

	@Test
	void relationsAndJoins() {
		assertEquals("(p.line.product == a0) | null | null | null", parts("SELECT s FROM Shipments s WHERE s.line.product = :p"));
		assertEquals("(p.orderId == a0 && p.lineNo == a1) | null | null | null", parts("SELECT s FROM Shipments s WHERE s.line = :line"),
			"an entity is compared by its key");
		assertEquals("isNull(p.orderId) | null | null | null", parts("SELECT s FROM Shipments s WHERE s.line IS NULL"));
		assertEquals("(p.productCategories.category.name == a0) | null | null | null",
			parts("SELECT p FROM Products p JOIN p.categories c WHERE c.name = :n"), "a join of a many-to-many: its links and their entity");
		// a JOIN of an embedded value (Spring Data writes one for a derived query by one of its fields): its path
		assertEquals(parts("SELECT c FROM Customers c WHERE c.address.city = :c ORDER BY c.address.city"),
			parts("SELECT c FROM Customers c JOIN c.address a WHERE a.city = :c ORDER BY a.city"));
		QueryPlan fetch = factory.plan("SELECT p FROM Products p JOIN FETCH p.categories");
		assertEquals(1, fetch.fetched().size());
	}

	@Test
	void valuesAggregatesAndGroups() {
		assertEquals("null | null | {c0: count(p.id)} | null", parts("SELECT COUNT(c) FROM Customers c"));
		assertEquals("null | null | {c0: p.status, c1: count(p.id)} | (count(p.id) > l0)",
			parts("SELECT c.status, COUNT(c) FROM Customers c GROUP BY c.status HAVING COUNT(c) > 1"));
		assertEquals("null | desc(p.name) | {c0: p.name, c1: nvl(p.addressCity, l0)} | null",
			parts("SELECT c.name AS n, COALESCE(c.address.city, 'none') FROM Customers c ORDER BY n DESC"));
		// CASE, NULLIF, LOCATE, the numeric ones and CURRENT_TIME by the functions of λORM (L17)
		assertEquals("{c0: when((p.status == l4), l0, when((p.version > l3), l2, l1))}",
			factory.plan("SELECT CASE WHEN c.status = 'ACTIVE' THEN 'active' WHEN c.version > 1 THEN 'old' ELSE 'other' END FROM Customers c").map());
		assertEquals("{c0: when((p.status == l1), l0, null)}", factory.plan("SELECT CASE c.status WHEN 'ACTIVE' THEN 'active' END FROM Customers c").map());
		assertEquals("{c0: when((p.name == l0), null, p.name), c1: positionOf(l1, p.name, l2), c2: sqrt(p.version), c3: curTime()}",
			factory.plan("SELECT NULLIF(c.name, 'x'), LOCATE('a', c.name, 2), SQRT(c.version), CURRENT_TIME FROM Customers c").map());
		assertEquals("{c0: year(p.version)}", factory.plan("SELECT EXTRACT(YEAR FROM c.version) FROM Customers c").map());
		// FUNCTION: a function of the database the schema declares, by its name
		assertEquals("{c0: orderTotal(p.name, l0)}", factory.plan("SELECT FUNCTION('orderTotal', c.name, 2) FROM Customers c").map());
		// TRIM of a character, LEADING and TRAILING by ltrim and rtrim
		assertEquals("{c0: trim(p.name), c1: ltrim(p.name, l0), c2: rtrim(p.name), c3: trim(p.name, a1)}",
			factory.plan("SELECT TRIM(c.name), TRIM(LEADING 'x' FROM c.name), TRIM(TRAILING FROM c.name), TRIM(:t FROM c.name) FROM Customers c").map());
		// the parts of a time by hourOfTime…, the quarter and the ISO week, POWER by **
		assertEquals("{c0: minuteOfTime(curTime()), c1: quarter(p.version), c2: week(p.version), c3: (p.version ** l0)}",
			factory.plan("SELECT EXTRACT(MINUTE FROM CURRENT_TIME), EXTRACT(QUARTER FROM c.version), EXTRACT(WEEK FROM c.version), POWER(c.version, 2) FROM Customers c").map());
		// GROUP BY without aggregates: a DISTINCT, its HAVING a condition of the rows (λORM groups by a map with aggregates)
		QueryPlan grouped = factory.plan("SELECT c.name FROM Customers c GROUP BY c.name HAVING c.name = :n");
		assertEquals("(p.name == a0) | null | {c0: p.name} | null", parts("SELECT c.name FROM Customers c GROUP BY c.name HAVING c.name = :n"));
		assertTrue(grouped.distinct());
		QueryPlan dto = factory.plan("SELECT NEW java.util.AbstractMap.SimpleEntry(c.name, c.status) FROM Customers c");
		assertEquals("java.util.AbstractMap.SimpleEntry", dto.constructor());
	}

	@Test
	void updatesAndDeletes() {
		assertEquals("Customers.update(p => {name: a0}).filter(p => (p.status == l1))",
			factory.plan("UPDATE Customers c SET c.name = :n WHERE c.status = 'BLOCKED'").statement());
		assertEquals("Customers.deleteAll()", factory.plan("DELETE FROM Customers c").statement());
		assertEquals("Shipments.delete().filter(p => (p.orderId == a0 && p.lineNo == a1))",
			factory.plan("DELETE FROM Shipments s WHERE s.line = :l").statement());
	}

	@Test
	void subqueries() {
		// by the subqueries of λORM (L1): correlated by the variables of the enclosing query
		assertEquals("exists(Products.filter(s1 => (s1.name == p.name)))",
			factory.plan("SELECT c FROM Customers c WHERE EXISTS (SELECT p FROM Products p WHERE p.name = c.name)").filter());
		assertEquals("in(p.id, Categories.filter(s1 => (s1.name == a0)).map(s1 => s1.id))",
			factory.plan("SELECT p FROM Products p WHERE p.id IN (SELECT c FROM Categories c WHERE c.name = :n)").filter());
		assertEquals("!in(p.id, Categories.map(s1 => s1.id))", factory.plan("SELECT p FROM Products p WHERE p.id NOT IN (SELECT c.id FROM Categories c)").filter());
		assertEquals("(p.id > all(Categories.map(s1 => s1.id)))", factory.plan("SELECT p FROM Products p WHERE p.id > ALL (SELECT c.id FROM Categories c)").filter());
		assertEquals("(p.id == some(Categories.map(s1 => max(s1.id))))",
			factory.plan("SELECT p FROM Products p WHERE p.id = ANY (SELECT MAX(c.id) FROM Categories c)").filter());
		assertEquals("(p.id == Categories.map(s1 => max(s1.id)))", factory.plan("SELECT p FROM Products p WHERE p.id = (SELECT MAX(c.id) FROM Categories c)").filter());
		// a collection: IS EMPTY, MEMBER OF, SIZE, by its entity of links
		String empty = factory.plan("SELECT p FROM Products p WHERE p.categories IS EMPTY").filter();
		assertTrue(empty.startsWith("!exists(") && empty.contains(".filter(s1 => s1.") && empty.endsWith(" == p.id))"), empty);
		assertEquals(empty.substring(1), factory.plan("SELECT p FROM Products p WHERE p.categories IS NOT EMPTY").filter());
		String member = factory.plan("SELECT p FROM Products p WHERE :c MEMBER OF p.categories").filter();
		assertTrue(member.startsWith("exists(") && member.contains(" == a0)"), member);
		String size = factory.plan("SELECT p FROM Products p WHERE SIZE(p.categories) > 1").filter();
		assertTrue(size.contains(".map(s1 => count(1)) > l0"), size);
		// an EXISTS of a join variable (a correlated join of Criteria, a FROM of its collection): its join
		String join = factory.plan("SELECT DISTINCT p FROM Products p JOIN p.categories c WHERE c.name = 'x'").filter();
		assertEquals(join, factory.plan("SELECT DISTINCT p FROM Products p JOIN p.categories c WHERE EXISTS "
			+ "(SELECT c2 FROM Categories c2 WHERE c2 = c AND c2.name = 'x')").filter());
		assertEquals(join, factory.plan("SELECT DISTINCT p FROM Products p WHERE EXISTS (SELECT x FROM p.categories x WHERE x.name = 'x')").filter());
		assertEquals("(p.line.product == l0)",
			factory.plan("SELECT s FROM Shipments s JOIN s.line l WHERE EXISTS (SELECT l2 FROM OrderLines l2 WHERE l2 = l AND l2.product = 'x')").filter());
		// under NOT: a subquery
		assertTrue(factory.plan("SELECT p FROM Products p JOIN p.categories c WHERE NOT EXISTS (SELECT c2 FROM Categories c2 WHERE c2 = c AND c2.name = 'x')")
			.filter().startsWith("!(exists(Categories.filter("));
	}

	@Test
	void theOldSyntaxAndInnerJoins() {
		// OBJECT(o) and IN(collection) v of EJB QL
		assertEquals(factory.plan("SELECT s FROM Shipments s").filter(), factory.plan("SELECT OBJECT(s) FROM Shipments s").filter());
		assertEquals("(p.productCategories.category.name == a0)", factory.plan("SELECT p FROM Products p, IN(p.categories) c WHERE c.name = :n").filter());
		// an inner join whose variable the condition doesn't use: only the rows that have the relation
		assertEquals("!isNull(p.orderId) && !isNull(p.lineNo)", factory.plan("SELECT s FROM Shipments s JOIN s.line l").filter());
		assertTrue(factory.plan("SELECT p FROM Products p JOIN FETCH p.categories").filter().startsWith("exists(ProductCategories.filter("));
		assertEquals(null, factory.plan("SELECT s FROM Shipments s LEFT JOIN s.line l").filter());
		// the ON of an inner join: a condition of the WHERE; VALUE(c) of a Map: its variable
		assertEquals(factory.plan("SELECT p FROM Products p JOIN p.categories c WHERE c.name = :n AND p.id > 1").filter(),
			factory.plan("SELECT p FROM Products p JOIN p.categories c ON c.name = :n WHERE p.id > 1").filter());
		assertEquals(factory.plan("SELECT p FROM Products p JOIN p.categories c WHERE c = :c").filter(),
			factory.plan("SELECT p FROM Products p JOIN p.categories c WHERE VALUE(c) = :c").filter());
		assertTrue(assertThrows(PersistenceError.class, () -> factory.plan("SELECT s FROM Shipments s LEFT JOIN s.line l ON l.product = 'x'"))
			.getMessage().contains("L9"));
	}

	@Test
	void functionsOfThreeTwoAndWhatTheProviderWritesForTheSource() {
		// ID(), VERSION(): the path of the id, of the version; a || b: concat; variables are not case sensitive
		assertEquals(factory.plan("SELECT c.id FROM Customers c WHERE c.id = :i").map(), factory.plan("SELECT ID(C) FROM Customers c WHERE ID(c) = :i").map());
		assertEquals(factory.plan("SELECT c.version FROM Customers c").map(), factory.plan("SELECT VERSION(c) FROM Customers c").map());
		assertEquals(factory.plan("SELECT CONCAT(c.name, c.status) FROM Customers c").map(), factory.plan("SELECT c.name || c.status FROM Customers c").map());
		// the operations of numbers: their value (a source can't tell the type of parameters)
		assertEquals(factory.plan("SELECT c FROM Customers c WHERE c.version < 103").filter(),
			factory.plan("SELECT c FROM Customers c WHERE c.version < (3 + 54 * 2 + -8)").filter());
		// a JDBC escape of a date
		assertEquals("(p.name == l0)", factory.plan("SELECT c FROM Customers c WHERE c.name = {d '2000-02-14'}").filter());
		assertThrows(PersistenceError.class, () -> factory.plan("SELECT c FROM Customers c WHERE c.name = {ts 'x'}"));
		// an entity in ORDER BY: by its key
		assertEquals(factory.plan("SELECT s FROM Shipments s ORDER BY s.orderId, s.lineNo, s.seq").sort(), factory.plan("SELECT s FROM Shipments s ORDER BY s").sort());
	}

	@Test
	void whatLambdaOrmCantDoYetSaysWhy() {
		assertEquals("Orders.filter(p => p.id == id && p.a == p1 && p.b == \":no\").map(p => {n: p.n})",
			GatewayQuery.variables("Orders.filter(p => p.id == :id && p.a == ?1 && p.b == \":no\").map(p => {n: p.n})"));
		assertEquals("{c0: count(distinct(p.status))}", factory.plan("SELECT COUNT(DISTINCT c.status) FROM Customers c").map());
		// a LEFT JOIN where it gives the rows of an inner join (Spring Data writes them): a condition that rejects nulls
		// joined by AND; out of there, L9
		assertEquals("(p.line.product == l0)", factory.plan("SELECT s FROM Shipments s LEFT JOIN s.line l WHERE l.product = 'x'").filter());
		assertTrue(assertThrows(PersistenceError.class, () -> factory.plan("SELECT s FROM Shipments s LEFT JOIN s.line l ORDER BY l.product"))
			.getMessage().contains("L9"));
		assertTrue(assertThrows(PersistenceError.class, () -> factory.plan("SELECT s FROM Shipments s LEFT JOIN s.line l WHERE l.product = 'x' OR s.seq = 1"))
			.getMessage().contains("L9"));
		// with join: left in the relation of the schema, λORM joins it with LEFT JOIN: its path
		List<Class<?>> classes = List.of(MappingTest.Customer.class, MappingTest.Address.class, MappingTest.SkuConverter.class, MappingTest.OrderLine.class,
			MappingTest.Shipment.class, MappingTest.Product.class, MappingTest.Category.class);
		String leftDomain = MappingTest.DOMAIN.replace("\"entity\":\"OrderLines\",\"to\":[\"orderId\",\"lineNo\"]}", "\"entity\":\"OrderLines\",\"to\":[\"orderId\",\"lineNo\"],\"join\":\"left\"}");
		SessionFactory left = SessionFactory.create(new MappingTest.Memory(leftDomain), new JakartaAnnotations(classes), classes, Scope.none());
		assertEquals("p.line.product", left.plan("SELECT s FROM Shipments s LEFT JOIN s.line l ORDER BY l.product").sort());
		assertEquals(PersistenceError.Kind.ARGUMENT, assertThrows(PersistenceError.class, () -> factory.plan("SELECT c FROM Nothing c")).kind());
		assertEquals(PersistenceError.Kind.ARGUMENT, assertThrows(PersistenceError.class, () -> factory.plan("SELECT c FROM Customers c WHERE c.nothing = 1")).kind());
		assertEquals(PersistenceError.Kind.ARGUMENT, assertThrows(PersistenceError.class, () -> factory.plan("SELECT FROM WHERE")).kind());
	}

	@Test
	void aRunConvertsTheParametersAndReadsTheEntities() {
		UUID id = UUID.randomUUID();
		gateway.answers.add("[{\"id\":\"" + id + "\",\"name\":\"Ada\",\"status\":\"ACTIVE\",\"sku\":\"SKU-1\"}]");
		Session s = factory.open();
		QueryPlan plan = factory.plan("SELECT c FROM Customers c WHERE c.sku = :sku AND c.status = :st ORDER BY c.name");
		List<Object> found = s.select(plan, Map.of("sku", new MappingTest.Sku("1"), "st", MappingTest.Status.ACTIVE), 20, 10);
		assertEquals("Customers.filter(p => ((p.sku == a0) && (p.status == a1))).sort(p => p.name).page(3, 10)", gateway.asked.get(0));
		assertEquals("SKU-1", gateway.data.get(0).get("a0").asText(), "the parameter by the converter of the attribute");
		assertEquals("ACTIVE", gateway.data.get(0).get("a1").asText());
		assertEquals(id, ((MappingTest.Customer) found.get(0)).id);
		assertEquals(found.get(0), s.find(MappingTest.Customer.class, id), "managed");
	}

	@Test
	void aRunOfValuesAndAnOffsetThatIsNotAPage() {
		gateway.answers.add("[{\"c0\":\"a\",\"c1\":3},{\"c0\":\"b\",\"c1\":4},{\"c0\":\"c\",\"c1\":5}]");
		Session s = factory.open();
		List<Object> rows = s.select(factory.plan("SELECT c.name, COUNT(c) FROM Customers c GROUP BY c.name"), Map.of(), 1, 2);
		assertEquals("Customers.map(p => {c0: p.name, c1: count(p.id)}).page(1, 3)", gateway.asked.get(0));
		assertEquals(2, rows.size());
		Object[] first = (Object[]) rows.get(0);
		assertEquals("b", first[0]);
		assertEquals(4L, first[1]);
	}
}
