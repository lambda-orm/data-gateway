package support;

import static support.Mapping.read;
import static support.Mapping.write;
import static support.Matrix.is;

import jakarta.persistence.EntityManager;
import jakarta.persistence.Tuple;
import jakarta.persistence.criteria.*;
import java.math.BigDecimal;
import java.math.BigInteger;
import java.util.List;
import java.util.function.BiFunction;
import support.Model.*;

/** The Criteria API, on the same fixture */
final class Criteria {
	private Criteria() {
	}

	/** the names of the customers a predicate gives */
	private static List<String> who(BiFunction<CriteriaBuilder, Root<Customer>, Predicate> where) {
		return read(em -> {
			CriteriaBuilder cb = em.getCriteriaBuilder();
			CriteriaQuery<String> q = cb.createQuery(String.class);
			Root<Customer> c = q.from(Customer.class);
			return em.createQuery(q.select(c.get("name")).where(where.apply(cb, c)).orderBy(cb.asc(c.get("name")))).getResultList();
		});
	}

	/** an expression of ada, and the class of what it gives */
	private static <T> void value(Class<T> type, BiFunction<CriteriaBuilder, Root<Customer>, Expression<T>> value, Object expected) {
		T got = read(em -> {
			CriteriaBuilder cb = em.getCriteriaBuilder();
			CriteriaQuery<T> q = cb.createQuery(type);
			Root<Customer> c = q.from(Customer.class);
			return em.createQuery(q.select(value.apply(cb, c)).where(cb.equal(c.get("name"), "ada"))).getSingleResult();
		});
		is(got, expected);
		Matrix.that(type.isInstance(got), "a " + got.getClass().getSimpleName() + ", not a " + type.getSimpleName());
	}

	static void run(Matrix m) {
		m.area("Criteria");
		m.feature("criteria-where", "Predicates");
		m.yes("equal, gt, and, or, not", () -> is(who((cb, c) -> cb.and(cb.gt(c.get("score"), 5), cb.or(cb.equal(c.get("name"), "ada"), cb.not(cb.lt(c.get("score"), 30))))), List.of("ada", "eve")));
		m.yes("like, in, between, isNull", () -> is(who((cb, c) -> cb.or(cb.like(c.get("name"), "a%"), cb.and(c.get("name").in("bob", "eve"), cb.isNull(c.get("email"))), cb.between(c.<Integer>get("score"), 1, 2))), List.of("ada", "eve")));
		m.feature("criteria-select", "SELECT, GROUP BY, ORDER BY");
		m.yes("tuple, groupBy, having, count", () -> is(read(em -> {
			CriteriaBuilder cb = em.getCriteriaBuilder();
			CriteriaQuery<Tuple> q = cb.createTupleQuery();
			Root<Customer> c = q.from(Customer.class);
			q.multiselect(c.get("level").alias("l"), cb.count(c).alias("n")).groupBy(c.get("level")).having(cb.gt(cb.count(c), 1));
			Tuple t = em.createQuery(q).getSingleResult();
			return t.get("l") + " " + t.get("n");
		}), "BASIC 2"));
		m.yes("construct", () -> is(read(em -> {
			CriteriaBuilder cb = em.getCriteriaBuilder();
			CriteriaQuery<Jpql.Row> q = cb.createQuery(Jpql.Row.class);
			Root<Customer> c = q.from(Customer.class);
			return em.createQuery(q.select(cb.construct(Jpql.Row.class, c.get("name"), c.get("score"))).where(cb.equal(c.get("score"), 10))).getSingleResult().toString();
		}), "Row[name=ada, score=10]"));
		m.feature("criteria-join", "Joins and fetches");
		m.yes("join of a list and of a relation", () -> is(read(em -> {
			CriteriaBuilder cb = em.getCriteriaBuilder();
			CriteriaQuery<Integer> q = cb.createQuery(Integer.class);
			Join<Object, Object> p = q.from(Customer.class).join("purchases");
			return em.createQuery(q.select(p.get("units")).where(cb.equal(p.join("courier").get("name"), "fast")).orderBy(cb.asc(p.get("units")))).getResultList();
		}), List.of(1, 3)));
		m.yes("fetch", () -> read(em -> {
			CriteriaQuery<Customer> q = em.getCriteriaBuilder().createQuery(Customer.class);
			Root<Customer> c = q.from(Customer.class);
			c.fetch("purchases");
			Customer x = em.createQuery(q.select(c).distinct(true).where(em.getCriteriaBuilder().equal(c.get("name"), "ada"))).getSingleResult();
			Matrix.that(Main.emf.getPersistenceUnitUtil().isLoaded(x, "purchases"), "loaded");
			return null;
		}));
		m.yes("value() of a join of a Map", () -> is(map((cb, j) -> j.value().get("title")), List.of("intro")));
		m.no("key() of a join of a Map", "KEY() of a join of a Map is not there yet", () -> map((cb, j) -> j.key()));
		m.no("RIGHT join", "RIGHT JOIN is not supported", () -> read(em -> em.getCriteriaBuilder().createQuery(Purchase.class).from(Purchase.class).join("courier", JoinType.RIGHT)));
		m.feature("criteria-subqueries", "Subqueries");
		m.yes("exists, in a query", () -> is(read(em -> {
			CriteriaBuilder cb = em.getCriteriaBuilder();
			CriteriaQuery<String> q = cb.createQuery(String.class);
			Root<Customer> c = q.from(Customer.class);
			Subquery<Long> s = q.subquery(Long.class);
			Root<Purchase> p = s.from(Purchase.class);
			s.select(p.get("id")).where(cb.equal(p.get("customer"), c));
			return em.createQuery(q.select(c.get("name")).where(cb.not(cb.exists(s)))).getResultList();
		}), List.of("eve")));
		m.no("in a CriteriaDelete or CriteriaUpdate", "subqueries are not there yet", () -> read(em -> {
			CriteriaDelete<Courier> d = em.getCriteriaBuilder().createCriteriaDelete(Courier.class);
			d.from(Courier.class);
			return d.subquery(Long.class);
		}));
		m.feature("criteria-numbers", "Types of the numbers");
		m.yes("sum, diff, prod, mod", () -> {
			value(Integer.class, (cb, c) -> cb.sum(c.<Integer>get("score"), 5), 15);
			value(Integer.class, (cb, c) -> cb.diff(c.<Integer>get("score"), 5), 5);
			value(Integer.class, (cb, c) -> cb.prod(c.<Integer>get("score"), 3), 30);
			value(Integer.class, (cb, c) -> cb.mod(c.<Integer>get("score"), 3), 1);
		});
		m.yes("sumAsLong", () -> value(Long.class, (cb, c) -> cb.sumAsLong(c.<Integer>get("score")), 10));
		m.yes("toLong, toDouble", () -> {
			value(Long.class, (cb, c) -> cb.toLong(c.<Integer>get("score")), 10);
			value(Double.class, (cb, c) -> cb.toDouble(c.<Integer>get("score")), 10);
		});
		m.yes("toFloat", () -> value(Float.class, (cb, c) -> cb.toFloat(c.<Integer>get("score")), 10));
		m.yes("toBigDecimal", () -> value(BigDecimal.class, (cb, c) -> cb.toBigDecimal(c.<Integer>get("score")), 10));
		m.yes("toBigInteger", () -> value(BigInteger.class, (cb, c) -> cb.toBigInteger(c.<Integer>get("score")), 10));
		m.feature("criteria-functions", "Functions");
		m.yes("upper, concat, substring, length, locate", () -> {
			value(String.class, (cb, c) -> cb.concat(cb.upper(c.get("name")), cb.substring(c.get("name"), 1, 2)), "ADAad");
			value(Integer.class, (cb, c) -> cb.length(c.get("name")), 3);
			value(Integer.class, (cb, c) -> cb.locate(c.get("name"), "d"), 2);
		});
		m.yes("selectCase", () -> value(String.class, (cb, c) -> cb.<String>selectCase().when(cb.gt(c.get("score"), 5), "high").otherwise("low"), "high"));
		m.yes("function: one of the database, declared in the schema", () -> value(Integer.class, (cb, c) -> cb.function("twice", Integer.class, c.get("score")), 20));
		m.feature("criteria-treat", "treat");
		m.no("treat of a root", "TREAT is not supported", () -> read(em -> {
			CriteriaBuilder cb = em.getCriteriaBuilder();
			CriteriaQuery<Payment> q = cb.createQuery(Payment.class);
			Root<Payment> p = q.from(Payment.class);
			return em.createQuery(q.select(p).where(cb.equal(cb.treat(p, CashPayment.class).get("changed"), 3))).getResultList();
		}));
		m.feature("criteria-bulk", "CriteriaUpdate and CriteriaDelete");
		m.yes("update, delete", () -> {
			Courier k = new Courier();
			k.name = "cbulk";
			write(em -> em.persist(k));
			write(em -> {
				CriteriaBuilder cb = em.getCriteriaBuilder();
				CriteriaUpdate<Courier> u = cb.createCriteriaUpdate(Courier.class);
				Root<Courier> r = u.from(Courier.class);
				is(em.createQuery(u.set(r.get("name"), "cbulk2").where(cb.equal(r.get("name"), "cbulk"))).executeUpdate(), 1);
				CriteriaDelete<Courier> d = cb.createCriteriaDelete(Courier.class);
				Root<Courier> x = d.from(Courier.class);
				is(em.createQuery(d.where(cb.equal(x.get("id"), k.id))).executeUpdate(), 1);
			});
		});
	}

	private static List<Object> map(BiFunction<CriteriaBuilder, MapJoin<Album, String, Track>, Expression<?>> value) {
		return read((EntityManager em) -> {
			CriteriaBuilder cb = em.getCriteriaBuilder();
			CriteriaQuery<Object> q = cb.createQuery();
			Root<Album> a = q.from(Album.class);
			MapJoin<Album, String, Track> j = a.joinMap("tracks");
			return em.createQuery(q.select(value.apply(cb, j)).where(cb.equal(a.get("name"), "live"))).getResultList();
		});
	}
}
