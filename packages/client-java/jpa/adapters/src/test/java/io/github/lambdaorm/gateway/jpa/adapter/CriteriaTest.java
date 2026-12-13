package io.github.lambdaorm.gateway.jpa.adapter;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import io.github.lambdaorm.gateway.jpa.adapter.criteria.Builder;
import io.github.lambdaorm.gateway.jpa.adapter.criteria.QueryNode;
import io.github.lambdaorm.gateway.jpa.adapter.criteria.WriteNode;
import io.github.lambdaorm.gateway.jpa.core.application.QueryPlan;
import io.github.lambdaorm.gateway.jpa.core.application.SessionFactory;
import io.github.lambdaorm.gateway.jpa.core.domain.Scope;
import jakarta.persistence.Tuple;
import jakarta.persistence.criteria.CriteriaBuilder;
import jakarta.persistence.criteria.CriteriaQuery;
import jakarta.persistence.criteria.CriteriaUpdate;
import jakarta.persistence.criteria.Join;
import jakarta.persistence.criteria.JoinType;
import jakarta.persistence.criteria.ParameterExpression;
import jakarta.persistence.criteria.Predicate;
import jakarta.persistence.criteria.Root;
import java.util.List;
import org.junit.jupiter.api.Test;

/** Criteria (P21 of the analysis): written as JPQL, planned as JPQL */
class CriteriaTest {
	final SessionFactory factory;
	final CriteriaBuilder cb;

	CriteriaTest() {
		List<Class<?>> classes = List.of(MappingTest.Customer.class, MappingTest.Address.class, MappingTest.SkuConverter.class, MappingTest.OrderLine.class,
			MappingTest.Shipment.class, MappingTest.Product.class, MappingTest.Category.class);
		factory = SessionFactory.create(new MappingTest.Memory(MappingTest.DOMAIN), new JakartaAnnotations(classes), classes, Scope.none());
		cb = new Builder(new GatewayMetamodel(factory.entityModel()));
	}

	/** The JPQL of a query, checked by the planner */
	String jpql(CriteriaQuery<?> q) {
		QueryNode.Written w = ((QueryNode<?>) q).jpql();
		factory.plan(w.text());
		return w.text();
	}

	@Test
	void aDerivedQueryOfSpringData() {
		// findByNameAndStatusOrderByNameDesc(name, status): parameters, as Spring Data writes them
		CriteriaQuery<MappingTest.Customer> q = cb.createQuery(MappingTest.Customer.class);
		Root<MappingTest.Customer> c = q.from(MappingTest.Customer.class);
		ParameterExpression<String> name = cb.parameter(String.class);
		ParameterExpression<MappingTest.Status> status = cb.parameter(MappingTest.Status.class);
		q.select(c).where(cb.and(cb.equal(c.get("name"), name), cb.equal(c.get("status"), status))).orderBy(cb.desc(c.get("name")));
		String text = jpql(q);
		assertTrue(text.matches(
			"SELECT generatedAlias0 FROM Customers generatedAlias0 WHERE \\(\\(generatedAlias0\\.name = :param\\d+\\) AND \\(generatedAlias0\\.status = :param\\d+\\)\\) ORDER BY generatedAlias0\\.name DESC"),
			text);
		assertEquals(2, q.getParameters().size());
	}

	@Test
	void valuesAreParametersEmbeddedPathsAndLike() {
		CriteriaQuery<MappingTest.Customer> q = cb.createQuery(MappingTest.Customer.class);
		Root<MappingTest.Customer> c = q.from(MappingTest.Customer.class);
		q.where(cb.like(cb.upper(c.get("name")), "%ADA%", '\\'), cb.equal(c.get("address").get("city"), "Cordoba"), c.get("status").in(List.of(
			MappingTest.Status.ACTIVE)));
		QueryNode.Written w = ((QueryNode<?>) q).jpql();
		factory.plan(w.text());
		assertEquals("SELECT generatedAlias0 FROM Customers generatedAlias0 WHERE ((UPPER(generatedAlias0.name) LIKE :cbp0 ESCAPE '\\') AND "
			+ "(generatedAlias0.address.city = :cbp1) AND (generatedAlias0.status IN :cbp2))", w.text());
		assertEquals("%ADA%", w.values().get("cbp0"));
		assertEquals("Cordoba", w.values().get("cbp1"));
	}

	@Test
	void joinsFetchesCountsAndTuples() {
		CriteriaQuery<MappingTest.Product> q = cb.createQuery(MappingTest.Product.class);
		Root<MappingTest.Product> p = q.from(MappingTest.Product.class);
		Join<MappingTest.Product, MappingTest.Category> cat = p.join("categories");
		p.fetch("categories", JoinType.LEFT);
		q.select(p).distinct(true).where(cb.equal(cat.get("name"), "drinks"));
		assertEquals("SELECT DISTINCT generatedAlias0 FROM Products generatedAlias0 LEFT JOIN FETCH generatedAlias0.categories generatedAlias1 "
			+ "JOIN generatedAlias0.categories generatedAlias2 WHERE (generatedAlias2.name = :cbp0)", jpql(q));
		// the ON of a join
		CriteriaQuery<MappingTest.Product> on = cb.createQuery(MappingTest.Product.class);
		Root<MappingTest.Product> op = on.from(MappingTest.Product.class);
		Join<MappingTest.Product, MappingTest.Category> oc = op.join("categories");
		assertEquals(null, oc.getOn());
		oc.on(cb.equal(oc.get("name"), "drinks"));
		assertTrue(oc.getOn() != null);
		on.select(op);
		String withOn = jpql(on);
		assertEquals("SELECT generatedAlias0 FROM Products generatedAlias0 JOIN generatedAlias0.categories generatedAlias1 ON ((generatedAlias1.name = :cbp0))",
			withOn);
		factory.plan(((QueryNode<?>) on).jpql().text());

		CriteriaQuery<Long> count = cb.createQuery(Long.class);
		Root<MappingTest.Customer> c = count.from(MappingTest.Customer.class);
		count.select(cb.count(c)).where(cb.isNotNull(c.get("status")));
		assertEquals("SELECT COUNT(generatedAlias0) FROM Customers generatedAlias0 WHERE (generatedAlias0.status IS NOT NULL)", jpql(count));
		QueryPlan plan = factory.plan(((QueryNode<?>) count).jpql().text());
		assertEquals(QueryPlan.Kind.SCALARS, plan.kind());

		CriteriaQuery<Tuple> t = cb.createTupleQuery();
		Root<MappingTest.Customer> tc = t.from(MappingTest.Customer.class);
		t.multiselect(tc.get("status").alias("s"), cb.count(tc).alias("n")).groupBy(tc.get("status")).having(cb.gt(cb.count(tc), 1));
		assertEquals("SELECT generatedAlias0.status AS s, COUNT(generatedAlias0) AS n FROM Customers generatedAlias0 GROUP BY generatedAlias0.status "
			+ "HAVING (COUNT(generatedAlias0) > :cbp0)", jpql(t));
	}

	@Test
	void emptyAndOrAndAnEntityAsAValue() {
		CriteriaQuery<MappingTest.Shipment> q = cb.createQuery(MappingTest.Shipment.class);
		Root<MappingTest.Shipment> s = q.from(MappingTest.Shipment.class);
		Predicate none = cb.disjunction();
		q.where(cb.or(none, cb.equal(s.get("line"), new MappingTest.OrderLine())), cb.conjunction());
		assertEquals("SELECT generatedAlias0 FROM Shipments generatedAlias0 WHERE (((1 = 0) OR (generatedAlias0.line = :cbp0)) AND (1 = 1))", jpql(q));
	}

	@Test
	void updatesAndDeletes() {
		CriteriaUpdate<MappingTest.Customer> u = cb.createCriteriaUpdate(MappingTest.Customer.class);
		Root<MappingTest.Customer> c = u.from(MappingTest.Customer.class);
		u.set(c.get("name"), "Ada").where(cb.equal(c.get("status"), MappingTest.Status.BLOCKED));
		String text = ((WriteNode<?>) u).jpql().text();
		assertEquals("UPDATE Customers generatedAlias0 SET generatedAlias0.name = :cbp0 WHERE (generatedAlias0.status = :cbp1)", text);
		assertEquals(QueryPlan.Kind.UPDATE, factory.plan(text).kind());
	}

	@Test
	void subqueries() {
		CriteriaQuery<MappingTest.Customer> q = cb.createQuery(MappingTest.Customer.class);
		Root<MappingTest.Customer> c = q.from(MappingTest.Customer.class);
		jakarta.persistence.criteria.Subquery<MappingTest.Product> sub = q.subquery(MappingTest.Product.class);
		Root<MappingTest.Product> p = sub.from(MappingTest.Product.class);
		sub.select(p).where(cb.equal(p.get("name"), c.get("name")));
		q.where(cb.exists(sub));
		assertEquals("exists(Products.filter(s1 => (s1.name == p.name)))", factory.plan(jpql(q)).filter());

		CriteriaQuery<MappingTest.Product> q2 = cb.createQuery(MappingTest.Product.class);
		Root<MappingTest.Product> pr = q2.from(MappingTest.Product.class);
		jakarta.persistence.criteria.Subquery<Long> ids = q2.subquery(Long.class);
		Root<MappingTest.Category> cat = ids.from(MappingTest.Category.class);
		ids.select(cat.get("id"));
		q2.where(cb.in(pr.get("id")).value(ids), cb.greaterThan(pr.get("id"), cb.all(ids)));
		assertEquals("(in(p.id, Categories.map(s1 => s1.id)) && (p.id > all(Categories.map(s2 => s2.id))))", factory.plan(jpql(q2)).filter());

		// correlate: a root of the subquery equal to the one of the enclosing query
		CriteriaQuery<MappingTest.Product> q3 = cb.createQuery(MappingTest.Product.class);
		Root<MappingTest.Product> outer = q3.from(MappingTest.Product.class);
		jakarta.persistence.criteria.Subquery<String> names = q3.subquery(String.class);
		Root<MappingTest.Product> same = names.correlate(outer);
		names.select(same.get("name")).where(cb.like(same.get("name"), "t%"));
		q3.where(cb.exists(names));
		assertEquals("exists(Products.filter(s1 => (s1.id == p.id && like(s1.name, a0))))", factory.plan(jpql(q3)).filter());
		assertTrue(same.isCorrelated());
	}

	@Test
	void aFunctionOfTheDatabaseTheSchemaDeclares() {
		CriteriaQuery<MappingTest.Customer> q = cb.createQuery(MappingTest.Customer.class);
		Root<MappingTest.Customer> c = q.from(MappingTest.Customer.class);
		q.where(cb.equal(cb.function("ltree_depth", Integer.class, c.get("version")), 2));
		assertEquals("(ltree_depth(p.version) == a0)", factory.plan(jpql(q)).filter());
	}
}
