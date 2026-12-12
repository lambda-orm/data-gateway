package e2e;

import static e2e.Main.check;

import io.github.lambdaorm.gateway.GatewayClient;
import jakarta.persistence.EntityManager;
import jakarta.persistence.EntityManagerFactory;
import jakarta.persistence.NoResultException;
import jakarta.persistence.Tuple;
import java.math.BigDecimal;
import java.util.List;

/** The queries of JPQL (P4): conditions, paths, joins, aggregates, NEW, Tuple, pages, named queries, bulk writes */
final class Queries {
	private Queries() {
	}

	static void run(EntityManagerFactory emf, GatewayClient client) {
		client.execute("Shipments.deleteAll()");
		client.execute("OrderLines.deleteAll()");
		client.execute("ProductCategories.deleteAll()");
		client.execute("Products.deleteAll()");
		client.execute("Categories.deleteAll()");
		client.execute("Vehicles.deleteAll()");
		EntityManager setup = emf.createEntityManager();
		setup.getTransaction().begin();
		for (int l = 1; l <= 5; l++) {
			OrderLine line = new OrderLine();
			line.id = new LineId(100L, l);
			line.product = l % 2 == 0 ? "tea" : "coffee";
			Shipment s = new Shipment();
			s.orderId = 100L;
			s.lineNo = l;
			s.seq = 1;
			s.carrier = "carrier" + l;
			s.line = line;
			line.shipments.add(s);
			setup.persist(line);
		}
		Category drinks = new Category("drinks");
		Category hot = new Category("hot");
		Product tea = new Product();
		tea.name = "tea";
		tea.categories.add(drinks);
		tea.categories.add(hot);
		Product water = new Product();
		water.name = "water";
		water.categories.add(drinks);
		setup.persist(tea);
		setup.persist(water);
		Car car = new Car();
		car.brand = "fiat";
		car.doors = 3;
		Truck truck = new Truck();
		truck.brand = "volvo";
		truck.load = new BigDecimal("10");
		setup.persist(car);
		setup.persist(truck);
		setup.getTransaction().commit();

		EntityManager em = emf.createEntityManager();
		List<OrderLine> teas = em.createQuery("SELECT l FROM OrderLines l WHERE l.product = :p ORDER BY l.id.lineNo DESC", OrderLine.class)
			.setParameter("p", "tea").getResultList();
		check(teas.size() == 2 && teas.get(0).id.lineNo == 4 && teas.get(1).id.lineNo == 2, "JPQL: a parameter, a path of an @EmbeddedId, ORDER BY DESC");
		check(teas.get(0).shipments.size() == 1, "JPQL: the entities with their EAGER relations");
		check(teas.get(0) == em.find(OrderLine.class, new LineId(100L, 4)), "JPQL: managed entities (the identity map)");

		List<Shipment> byLine = em.createQuery("SELECT s FROM Shipments s WHERE s.line = :line", Shipment.class).setParameter("line", teas.get(1))
			.getResultList();
		check(byLine.size() == 1 && byLine.get(0).lineNo == 2, "JPQL: an entity as a parameter (its key)");
		List<Shipment> byProduct = em.createQuery("SELECT s FROM Shipments s JOIN s.line l WHERE l.product = 'coffee' AND s.lineNo IN :nums", Shipment.class)
			.setParameter("nums", List.of(1, 5)).getResultList();
		check(byProduct.size() == 2, "JPQL: a JOIN, a literal, IN with a collection");
		List<OrderLine> withShipment = em.createQuery("SELECT DISTINCT l FROM OrderLines l JOIN l.shipments s WHERE s.carrier LIKE 'carrier%'", OrderLine.class)
			.getResultList();
		check(withShipment.size() == 5, "JPQL: a JOIN of a list, DISTINCT: " + withShipment.size());

		List<Product> drinksProducts = em.createQuery("SELECT p FROM Products p JOIN p.categories c WHERE c.name = :c ORDER BY p.name", Product.class)
			.setParameter("c", "drinks").getResultList();
		check(drinksProducts.size() == 2 && "tea".equals(drinksProducts.get(0).name), "JPQL: a JOIN of a many-to-many");

		Long count = em.createQuery("SELECT COUNT(l) FROM OrderLines l WHERE l.product = ?1", Long.class).setParameter(1, "coffee").getSingleResult();
		check(count == 3L, "JPQL: COUNT, a positional parameter, getSingleResult: " + count);
		List<Object[]> groups = em.createQuery("SELECT l.product, COUNT(l) FROM OrderLines l GROUP BY l.product HAVING COUNT(l) > 2", Object[].class)
			.getResultList();
		check(groups.size() == 1 && "coffee".equals(groups.get(0)[0]) && Long.valueOf(3).equals(groups.get(0)[1]), "JPQL: GROUP BY, HAVING");
		List<LineSummary> summaries = em.createQuery("SELECT NEW e2e.LineSummary(l.id.orderId, l.id.lineNo, UPPER(l.product)) FROM OrderLines l "
			+ "ORDER BY l.id.lineNo", LineSummary.class).getResultList();
		check(summaries.size() == 5 && summaries.get(0).equals(new LineSummary(100L, 1, "COFFEE")), "JPQL: NEW with a function " + summaries.get(0));
		List<Tuple> tuples = em.createQuery("SELECT l.product AS p, l.id.lineNo AS n FROM OrderLines l WHERE l.id.lineNo = 2", Tuple.class).getResultList();
		check(tuples.size() == 1 && "tea".equals(tuples.get(0).get("p")) && Integer.valueOf(2).equals(tuples.get(0).get("n")), "JPQL: a Tuple by its aliases");

		List<OrderLine> page2 = em.createQuery("SELECT l FROM OrderLines l ORDER BY l.id.lineNo", OrderLine.class).setFirstResult(2).setMaxResults(2)
			.getResultList();
		check(page2.size() == 2 && page2.get(0).id.lineNo == 3, "JPQL: a page (its number)");
		List<OrderLine> shifted = em.createQuery("SELECT l FROM OrderLines l ORDER BY l.id.lineNo", OrderLine.class).setFirstResult(1).setMaxResults(3)
			.getResultList();
		check(shifted.size() == 3 && shifted.get(0).id.lineNo == 2 && shifted.get(2).id.lineNo == 4, "JPQL: an offset that is not a page");
		try {
			em.createQuery("SELECT l FROM OrderLines l WHERE l.product = 'none'").getSingleResult();
			check(false, "JPQL: getSingleResult of nothing");
		} catch (NoResultException e) {
			check(true, "JPQL: getSingleResult of nothing: NoResultException");
		}

		List<Vehicle> cars = em.createQuery("SELECT c FROM Car c", Vehicle.class).getResultList();
		check(cars.size() == 1 && cars.get(0) instanceof Car, "JPQL: a subclass of SINGLE_TABLE: only its rows");
		List<Vehicle> all = em.createQuery("SELECT v FROM Vehicles v ORDER BY v.brand", Vehicle.class).getResultList();
		check(all.size() == 2 && all.get(0) instanceof Car && all.get(1) instanceof Truck, "JPQL: the root of a hierarchy: each row of its class");

		List<OrderLine> named = em.createNamedQuery("OrderLine.byProduct", OrderLine.class).setParameter("p", "tea").getResultList();
		check(named.size() == 2, "JPQL: a @NamedQuery");

		// Criteria, as Spring Data builds its derived queries
		jakarta.persistence.criteria.CriteriaBuilder cb = em.getCriteriaBuilder();
		jakarta.persistence.criteria.CriteriaQuery<OrderLine> cq = cb.createQuery(OrderLine.class);
		jakarta.persistence.criteria.Root<OrderLine> l = cq.from(OrderLine.class);
		jakarta.persistence.criteria.ParameterExpression<String> product = cb.parameter(String.class);
		cq.select(l).where(cb.and(cb.equal(l.get("product"), product), cb.greaterThan(l.get("id").get("lineNo"), 1))).orderBy(cb.asc(l.get("id").get("lineNo")));
		List<OrderLine> criteria = em.createQuery(cq).setParameter(product, "coffee").getResultList();
		check(criteria.size() == 2 && criteria.get(0).id.lineNo == 3, "Criteria: a derived query, a parameter expression, an embedded id, an order");
		jakarta.persistence.criteria.CriteriaQuery<Long> cc = cb.createQuery(Long.class);
		jakarta.persistence.criteria.Root<Shipment> s = cc.from(Shipment.class);
		cc.select(cb.count(s)).where(cb.like(s.get("line").get("product"), "c%"));
		check(em.createQuery(cc).getSingleResult() == 3L, "Criteria: a count through a relation, a LIKE with a value");
		jakarta.persistence.criteria.CriteriaQuery<Tuple> ct = cb.createTupleQuery();
		jakarta.persistence.criteria.Root<OrderLine> g = ct.from(OrderLine.class);
		ct.multiselect(g.get("product").alias("p"), cb.count(g).alias("n")).groupBy(g.get("product")).orderBy(cb.desc(cb.count(g)));
		List<Tuple> byProduct2 = em.createQuery(ct).getResultList();
		check(byProduct2.size() == 2 && "coffee".equals(byProduct2.get(0).get("p")) && Long.valueOf(3).equals(byProduct2.get(0).get("n")),
			"Criteria: a tuple, GROUP BY, ORDER BY an aggregate");
		em.getTransaction().begin();
		jakarta.persistence.criteria.CriteriaUpdate<OrderLine> cu = cb.createCriteriaUpdate(OrderLine.class);
		jakarta.persistence.criteria.Root<OrderLine> ur = cu.from(OrderLine.class);
		cu.set(ur.get("product"), "espresso").where(cb.equal(ur.get("id").get("lineNo"), 5));
		int criteriaUpdated = em.createQuery(cu).executeUpdate();
		em.getTransaction().commit();
		check(criteriaUpdated == 1 && client.execute("OrderLines.filter(p => p.product == 'espresso')").size() == 1, "Criteria: an UPDATE");

		// native queries: of λORM
		@SuppressWarnings("unchecked")
		List<OrderLine> nativeLines = em.createNativeQuery("OrderLines.filter(p => p.product == product).sort(p => p.lineNo)", OrderLine.class)
			.setParameter("product", "tea").getResultList();
		check(nativeLines.size() == 2 && nativeLines.get(0) == em.find(OrderLine.class, new LineId(100L, 2)), "a native query of λORM: managed entities");
		@SuppressWarnings("unchecked")
		List<Tuple> nativeRows = em.createNativeQuery("OrderLines.map(p => {product: p.product, n: count(1)}).sort(p => p.product)", Tuple.class)
			.getResultList();
		check(nativeRows.size() == 3 && "coffee".equals(nativeRows.get(0).get("product")) && Long.valueOf(2).equals(((Number) nativeRows.get(0).get("n")).longValue()), "a native query of λORM: a Tuple by its properties");
		try {
			em.createNativeQuery("SELECT * FROM OrderLines");
			check(false, "SQL is not run");
		} catch (UnsupportedOperationException e) {
			check(e.getMessage().contains("no SQL"), "a native query of SQL: the gateway runs no SQL");
		}

		em.getTransaction().begin();
		int updated = em.createQuery("UPDATE OrderLines l SET l.product = :p WHERE l.product = 'tea'").setParameter("p", "green tea").executeUpdate();
		em.getTransaction().commit();
		check(updated == 2 && client.execute("OrderLines.filter(p => p.product == 'green tea')").size() == 2, "JPQL: UPDATE in bulk");
		em.getTransaction().begin();
		int deleted = em.createQuery("DELETE FROM Shipments s WHERE s.lineNo > 3").executeUpdate();
		em.getTransaction().commit();
		check(deleted == 2 && client.execute("Shipments").size() == 3, "JPQL: DELETE in bulk");
		// the subqueries, by those of λORM (L1)
		List<?> inTea = em.createQuery("SELECT l FROM OrderLines l WHERE l.product IN (SELECT o.product FROM OrderLines o WHERE o.product = 'green tea')")
			.getResultList();
		check(inTea.size() == 2, "JPQL: a subquery (IN)");
		long none = em.createQuery("SELECT COUNT(l) FROM OrderLines l WHERE NOT EXISTS (SELECT o FROM OrderLines o WHERE o.product = l.product)", Long.class)
			.getSingleResult();
		check(none == 0, "JPQL: a correlated subquery (NOT EXISTS)");
	}
}
