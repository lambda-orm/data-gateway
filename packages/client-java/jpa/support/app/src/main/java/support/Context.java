package support;

import static support.Mapping.read;
import static support.Mapping.write;
import static support.Matrix.is;
import static support.Matrix.that;

import jakarta.persistence.*;
import java.time.LocalDate;
import java.util.List;
import java.util.Map;
import support.Model.*;

/** The EntityManager, the transactions, the locks, the callbacks */
final class Context {
	private Context() {
	}

	private static Customer add(String name) {
		Customer c = Main.customer(name, null, "1.00", 1000, LocalDate.of(2025, 1, 1), Level.BASIC, "Nowhere", "0");
		write(em -> em.persist(c));
		return c;
	}

	private static void drop(Customer c) {
		write(em -> em.remove(em.find(Customer.class, c.id)));
	}

	private static String name(Customer c) {
		return read(em -> em.find(Customer.class, c.id).name);
	}

	/** the error a commit has to give */
	private static void fails(Class<? extends Throwable> error, Matrix.Body body) throws Exception {
		try {
			body.run();
		} catch (Throwable e) {
			for (Throwable t = e; t != null; t = t.getCause()) if (error.isInstance(t)) return;
			throw new AssertionError("another error: " + Matrix.chain(e));
		}
		throw new AssertionError("no error");
	}

	static void run(Matrix m) {
		m.area("EntityManager and transactions");
		m.feature("entity-manager", "EntityManager");
		m.yes("persist, find, remove", () -> {
			Customer c = add("tmp1");
			is(name(c), "tmp1");
			drop(c);
			that(read(em -> em.find(Customer.class, c.id)) == null, "removed");
		});
		m.yes("dirty checking: a change is written at the commit", () -> {
			Customer c = add("tmp2");
			write(em -> em.find(Customer.class, c.id).name = "tmp2b");
			is(name(c), "tmp2b");
			drop(c);
		});
		m.yes("merge", () -> {
			Customer c = add("tmp3");
			c.name = "tmp3b";
			write(em -> em.merge(c));
			is(name(c), "tmp3b");
			drop(c);
		});
		m.yes("refresh, detach, contains, clear", () -> read(em -> {
			Customer c = em.createQuery("SELECT c FROM Customer c WHERE c.name = 'ada'", Customer.class).getSingleResult();
			c.score = 1;
			em.refresh(c);
			is(c.score, 10);
			that(em.contains(c), "contains");
			em.detach(c);
			that(!em.contains(c), "detached");
			em.clear();
			return null;
		}));
		m.yes("getReference", () -> read(em -> {
			Long id = em.createQuery("SELECT c.id FROM Customer c WHERE c.name = 'ada'", Long.class).getSingleResult();
			em.clear();
			Courier probe = em.getReference(Courier.class, em.createQuery("SELECT k.id FROM Courier k WHERE k.name = 'fast'", Long.class).getSingleResult());
			that(probe != null && em.getReference(Customer.class, id) != null, "a reference");
			return null;
		}));
		m.feature("cascade", "cascade and orphanRemoval");
		m.yes("persist, orphan and remove", () -> {
			Customer c = Main.customer("tmp4", null, "1.00", 1000, LocalDate.of(2025, 1, 1), Level.BASIC, "Nowhere", "0");
			c.buy("1.00", 100, java.time.LocalDateTime.of(2025, 1, 1, 0, 0));
			c.buy("2.00", 101, java.time.LocalDateTime.of(2025, 1, 1, 0, 0));
			write(em -> em.persist(c));
			write(em -> em.find(Customer.class, c.id).purchases.remove(0));
			is(read(em -> em.find(Customer.class, c.id).purchases.size()), 1);
			drop(c);
			is(read(em -> em.createQuery("SELECT COUNT(p) FROM Purchase p WHERE p.units >= 100", Long.class).getSingleResult()), 0);
		});
		m.feature("lazy", "LAZY and EAGER");
		m.yes("a collection LAZY, read when it is used", () -> read(em -> {
			Customer c = em.createQuery("SELECT c FROM Customer c WHERE c.name = 'ada'", Customer.class).getSingleResult();
			that(!Main.emf.getPersistenceUnitUtil().isLoaded(c, "purchases"), "not loaded");
			is(c.purchases.size(), 2);
			return null;
		}));
		m.no("a relation to one LAZY, read when it is used", "it was read with its entity", () -> read(em -> {
			Purchase p = em.createQuery("SELECT p FROM Purchase p WHERE p.units = 1", Purchase.class).getSingleResult();
			that(!Main.emf.getPersistenceUnitUtil().isLoaded(p, "customer"), "it was read with its entity");
			return null;
		}));
		m.feature("entity-graphs", "Entity graphs");
		m.yes("@NamedEntityGraph in a query and in find", () -> read(em -> {
			EntityGraph<?> g = em.getEntityGraph("Customer.purchases");
			Customer c = em.createQuery("SELECT c FROM Customer c WHERE c.name = 'ada'", Customer.class).setHint("jakarta.persistence.fetchgraph", g).getSingleResult();
			that(Main.emf.getPersistenceUnitUtil().isLoaded(c, "purchases"), "loaded by the query");
			em.clear();
			Customer f = em.find(Customer.class, c.id, Map.of("jakarta.persistence.loadgraph", g));
			that(Main.emf.getPersistenceUnitUtil().isLoaded(f, "purchases"), "loaded by find");
			return null;
		}));
		m.yes("createEntityGraph with a subgraph", () -> read(em -> {
			EntityGraph<Customer> g = em.createEntityGraph(Customer.class);
			g.addSubgraph("purchases").addAttributeNodes("tags");
			Customer c = em.createQuery("SELECT c FROM Customer c WHERE c.name = 'ada'", Customer.class).setHint("jakarta.persistence.fetchgraph", g).getSingleResult();
			that(Main.emf.getPersistenceUnitUtil().isLoaded(c.purchases.get(0), "tags"), "loaded");
			return null;
		}));
		m.feature("metamodel", "Metamodel");
		m.yes("getMetamodel", () -> is(Main.emf.getMetamodel().entity(Customer.class).getId(Long.class).getName(), "id"));
		m.feature("second-level-cache", "Second-level cache");
		m.no("an entity kept between EntityManagers", "it is not in the cache", () -> {
			Customer c = read(em -> em.createQuery("SELECT c FROM Customer c WHERE c.name = 'ada'", Customer.class).getSingleResult());
			that(Main.emf.getCache().contains(Customer.class, c.id), "it is not in the cache");
		});

		m.feature("transactions", "Transactions (RESOURCE_LOCAL)");
		m.yes("commit and rollback", () -> {
			EntityManager em = Main.emf.createEntityManager();
			em.getTransaction().begin();
			em.persist(Main.customer("ghost", null, "1", 1, LocalDate.of(2025, 1, 1), Level.BASIC, "x", "x"));
			em.getTransaction().rollback();
			em.close();
			is(read(e -> e.createQuery("SELECT COUNT(c) FROM Customer c WHERE c.name = 'ghost'", Long.class).getSingleResult()), 0);
		});
		m.yes("a query sees what the transaction wrote (transactions: auto)", () -> {
			EntityManagerFactory auto = Main.factory("support", "lambdaorm.gateway.transactions", "auto");
			EntityManager em = auto.createEntityManager();
			em.getTransaction().begin();
			em.persist(Main.customer("ghost", null, "1", 1, LocalDate.of(2025, 1, 1), Level.BASIC, "x", "x"));
			is(em.createQuery("SELECT COUNT(c) FROM Customer c WHERE c.name = 'ghost'", Long.class).getSingleResult(), 1);
			em.getTransaction().rollback();
			auto.close();
		});
		m.feature("jta", "JTA");
		m.no("joinTransaction", "the gateway has no JTA", () -> read(em -> {
			em.joinTransaction();
			return null;
		}));
		m.feature("optimistic-locks", "Optimistic locks");
		m.yes("@Version: a stale write fails", () -> {
			Customer c = add("tmp5");
			EntityManager a = Main.emf.createEntityManager();
			a.getTransaction().begin();
			a.find(Customer.class, c.id).name = "tmp5a";
			write(em -> em.find(Customer.class, c.id).name = "tmp5b");
			fails(OptimisticLockException.class, () -> a.getTransaction().commit());
			a.close();
			drop(c);
		});
		m.yes("OPTIMISTIC_FORCE_INCREMENT", () -> {
			Customer c = add("tmp6");
			write(em -> em.lock(em.find(Customer.class, c.id), LockModeType.OPTIMISTIC_FORCE_INCREMENT));
			is(read(em -> em.find(Customer.class, c.id).version), c.version + 1);
			drop(c);
		});
		m.feature("pessimistic-locks", "Pessimistic locks");
		m.yes("PESSIMISTIC_WRITE (transactions: interactive)", () -> {
			EntityManagerFactory i = Main.factory("support", "lambdaorm.gateway.transactions", "interactive");
			Long id = read(em -> em.createQuery("SELECT c.id FROM Customer c WHERE c.name = 'ada'", Long.class).getSingleResult());
			EntityManager a = i.createEntityManager();
			EntityManager b = i.createEntityManager();
			try {
				a.getTransaction().begin();
				a.find(Customer.class, id, LockModeType.PESSIMISTIC_WRITE);
				b.getTransaction().begin();
				fails(PersistenceException.class, () -> b.find(Customer.class, id, LockModeType.PESSIMISTIC_WRITE, Map.of("jakarta.persistence.lock.timeout", 0)));
			} finally {
				b.getTransaction().rollback();
				a.getTransaction().rollback();
				i.close();
			}
		});
		m.feature("callbacks", "Callbacks and listeners");
		Note n = new Note();
		m.yes("@PrePersist, @PostPersist", () -> {
			n.text = "one";
			write(em -> em.persist(n));
			is(n.events, List.of("prePersist", "postPersist"));
		});
		m.yes("@PostLoad, @PreUpdate, @PostUpdate, @PreRemove, @PostRemove", () -> {
			EntityManager em = Main.emf.createEntityManager();
			em.getTransaction().begin();
			Note x = em.find(Note.class, n.id);
			x.text = "two";
			em.getTransaction().commit();
			em.getTransaction().begin();
			em.remove(x);
			em.getTransaction().commit();
			em.close();
			is(x.events, List.of("postLoad", "preUpdate", "postUpdate", "preRemove", "postRemove"));
		});
		m.yes("@EntityListeners", () -> is(n.createdBy, "listener"));
		m.feature("validation", "Bean Validation");
		m.yes("a value that is not valid", () -> fails(jakarta.validation.ConstraintViolationException.class, () -> write(em -> em.persist(new Note()))));
		m.feature("errors", "Exceptions of the specification");
		m.yes("a duplicate of the primary key: EntityExistsException", () -> fails(EntityExistsException.class, () -> write(em -> em.persist(new Tag("red")))));
		m.yes("no result: NoResultException", () -> fails(NoResultException.class, () -> read(em -> em.createQuery("SELECT c FROM Customer c WHERE c.name = 'none'").getSingleResult())));
		m.yes("several results: NonUniqueResultException", () -> fails(NonUniqueResultException.class, () -> read(em -> em.createQuery("SELECT c FROM Customer c").getSingleResult())));
	}
}
