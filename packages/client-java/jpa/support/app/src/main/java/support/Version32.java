package support;

import static support.Mapping.read;
import static support.Mapping.write;
import static support.Matrix.is;

import jakarta.persistence.*;
import jakarta.persistence.criteria.*;
import java.util.List;
import support.Model.*;

/** What Jakarta Persistence 3.2 adds */
final class Version32 {
	private Version32() {
	}

	private static Object one(String jpql) {
		return read(em -> em.createQuery(jpql).getSingleResult());
	}

	static void run(Matrix m) {
		m.area("New in Jakarta Persistence 3.2");
		m.feature("v32-entity-manager", "EntityManager and its factory");
		m.yes("getSingleResultOrNull", () -> Matrix.that(read(em -> em.createQuery("SELECT c FROM Customer c WHERE c.name = 'none'", Customer.class).getSingleResultOrNull()) == null, "null"));
		m.yes("runInTransaction, callInTransaction", () -> {
			Main.emf.runInTransaction(em -> em.persist(new Tag("green")));
			is(Main.emf.callInTransaction(em -> {
				Tag t = em.find(Tag.class, "green");
				em.remove(t);
				return t.code;
			}), "green");
		});
		m.yes("find with options and with a graph", () -> read(em -> {
			Long id = em.createQuery("SELECT c.id FROM Customer c WHERE c.name = 'ada'", Long.class).getSingleResult();
			is(em.find(Customer.class, id, LockModeType.OPTIMISTIC == null ? null : CacheRetrieveMode.BYPASS).name, "ada");
			@SuppressWarnings("unchecked")
			EntityGraph<Customer> g = (EntityGraph<Customer>) em.getEntityGraph("Customer.purchases");
			em.clear();
			is(em.find(g, id).name, "ada");
			return null;
		}));
		m.yes("getReference of an entity", () -> read(em -> {
			Customer c = em.createQuery("SELECT c FROM Customer c WHERE c.name = 'ada'", Customer.class).getSingleResult();
			em.clear();
			is(em.getReference(c).id, c.id);
			return null;
		}));
		m.yes("PersistenceConfiguration", () -> {
			PersistenceConfiguration c = new PersistenceConfiguration("coded").provider("io.github.lambdaorm.gateway.jpa.GatewayPersistenceProvider")
				.managedClass(Courier.class).property("lambdaorm.gateway.url", Main.url).property("lambdaorm.gateway.apiKey", System.getenv("SUPPORT_API_KEY"));
			try (EntityManagerFactory f = c.createEntityManagerFactory(); EntityManager em = f.createEntityManager()) {
				is(em.createQuery("SELECT k.name FROM Courier k WHERE k.name = 'fast'").getSingleResult(), "fast");
			}
		});
		m.feature("v32-schema-manager", "SchemaManager");
		m.no("validate, create, drop, truncate", "the schema is the one of the lambdaORM.yaml", () -> Main.emf.getSchemaManager().validate());
		m.feature("v32-jpql", "JPQL");
		m.yes("a query without SELECT", () -> is(read(em -> em.createQuery("FROM Customer c WHERE c.name = 'ada'", Customer.class).getSingleResult().score), 10));
		m.yes("|| of texts", () -> is(one("SELECT c.name || '!' FROM Customer c WHERE c.score = 10"), "ada!"));
		m.yes("LEFT, RIGHT, REPLACE", () -> is(one("SELECT LEFT(c.name, 1), RIGHT(c.name, 2), REPLACE(c.name, 'd', 't') FROM Customer c WHERE c.score = 10"), List.of("a", "da", "ata")));
		m.yes("ID(), VERSION()", () -> is(one("SELECT COUNT(c) FROM Customer c WHERE ID(c) > 0 AND VERSION(c) >= 0 AND c.score = 10"), 1));
		m.no("NULLS FIRST, NULLS LAST (ignored, without an error)", "expected [eve, ada, bob], got [ada, bob, eve]", () -> is(read(em -> em.createQuery("SELECT c.name FROM Customer c ORDER BY c.email NULLS FIRST").getResultList()), List.of("eve", "ada", "bob")));
		m.no("UNION, INTERSECT, EXCEPT", "no set operations", () -> read(em -> em.createQuery("SELECT c.name FROM Customer c UNION SELECT k.name FROM Courier k").getResultList()));
		m.feature("v32-criteria", "Criteria");
		m.yes("and(List), equalTo", () -> is(read(em -> {
			CriteriaBuilder cb = em.getCriteriaBuilder();
			CriteriaQuery<String> q = cb.createQuery(String.class);
			Root<Customer> c = q.from(Customer.class);
			return em.createQuery(q.select(c.get("name")).where(cb.and(List.of(c.get("name").equalTo("ada"), cb.gt(c.get("score"), 1))))).getResultList();
		}), List.of("ada")));
		m.no("union, intersect, except", "no set operations", () -> read(em -> {
			CriteriaBuilder cb = em.getCriteriaBuilder();
			CriteriaQuery<String> a = cb.createQuery(String.class);
			a.select(a.from(Customer.class).get("name"));
			CriteriaQuery<String> b = cb.createQuery(String.class);
			b.select(b.from(Courier.class).get("name"));
			return em.createQuery(cb.union(a, b)).getResultList();
		}));
	}
}
