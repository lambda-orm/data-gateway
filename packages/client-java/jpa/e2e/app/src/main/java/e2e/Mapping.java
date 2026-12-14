package e2e;

import static e2e.Main.check;

import io.github.lambdaorm.gateway.GatewayClient;
import jakarta.persistence.EntityManager;
import jakarta.persistence.EntityManagerFactory;
import java.math.BigDecimal;
import java.util.UUID;

/** The mapping (P2, P3) and the phase 1: composite ids, embedded values, converters, many-to-many, collections of values, order, inheritance, @Version, callbacks, Bean Validation, errors, views, the Metamodel */
final class Mapping {
	private Mapping() {
	}

	static void run(EntityManagerFactory emf, GatewayClient client) {
		client.execute("Vehicles.deleteAll()");
		client.execute("Dogs.deleteAll()");
		client.execute("Cats.deleteAll()");
		client.execute("Animals.deleteAll()");
		client.execute("ProductCategories.deleteAll()");
		client.execute("Products.deleteAll()");
		client.execute("Categories.deleteAll()");
		client.execute("Shipments.deleteAll()");
		client.execute("OrderLines.deleteAll()");
		client.execute("CustomerPhones.deleteAll()");
		client.execute("CustomerContacts.deleteAll()");
		client.execute("Customers.deleteAll()");

		// 1. a UUID given by the provider, an embedded value (a record inside), converters
		EntityManager em = emf.createEntityManager();
		Customer c = new Customer();
		c.name = "Ada";
		c.status = Customer.Status.ACTIVE;
		c.sku = new Sku("42");
		c.vip = true;
		c.address = new Address();
		c.address.street = "Main 1";
		c.address.city = "Cordoba";
		c.address.geo = new Geo(new BigDecimal("-31.4"), new BigDecimal("-64.2"));
		c.phones.add("111");
		c.phones.add("222");
		c.contacts.add(new Contact("mail", "ada@example.com"));
		em.getTransaction().begin();
		em.persist(c);
		UUID id = c.id;
		check(id != null, "a UUID at persist");
		em.getTransaction().commit();
		var row = client.execute("Customers.filter(p => p.id == id)", java.util.Map.of("id", id.toString()), null).get(0);
		check("SKU-42".equals(row.path("sku").asText()) && "Y".equals(row.path("vip").asText()), "the converters wrote " + row.path("sku") + " " + row.path("vip"));
		check("Main 1".equals(row.path("addressStreet").asText()) && row.path("addressGeoLng").asDouble() == -64.2, "the embedded value, flattened");

		// 2. read it back in another EntityManager
		EntityManager em2 = emf.createEntityManager();
		Customer read = em2.find(Customer.class, id);
		check(read != null && read.sku.equals(new Sku("42")) && read.vip && read.status == Customer.Status.ACTIVE, "converters and enum, read back");
		check(read.address != null && "Cordoba".equals(read.address.city) && read.address.geo.lat().compareTo(new BigDecimal("-31.4")) == 0,
			"the embedded value and its record, read back");

		check(read.phones.equals(java.util.Set.of("111", "222")) && read.contacts.equals(java.util.List.of(new Contact("mail", "ada@example.com"))),
			"the collections of values (@ElementCollection), read back");

		// 3. change inside the record: an update
		em2.getTransaction().begin();
		read.address.geo = new Geo(read.address.geo.lat(), new BigDecimal("-64.5"));
		em2.getTransaction().commit();
		row = client.execute("Customers.filter(p => p.id == id)", java.util.Map.of("id", id.toString()), null).get(0);
		check(row.path("addressGeoLng").asDouble() == -64.5, "an embedded record changed: updated");
		check(client.execute("CustomerPhones").size() == 2, "the phones not changed: not written again");
		em2.getTransaction().begin();
		read.phones.remove("111");
		read.phones.add("333");
		read.contacts.add(new Contact("phone", "333"));
		em2.getTransaction().commit();
		var phones = client.execute("CustomerPhones.map(p => p.number)");
		check(phones.size() == 2 && phones.toString().contains("333") && !phones.toString().contains("111"), "a phone changed: " + phones);
		check(client.execute("CustomerContacts").size() == 2, "a contact added");
		em2.getTransaction().begin();
		java.util.Collections.reverse(read.contacts);
		em2.getTransaction().commit();
		EntityManager em7 = emf.createEntityManager();
		Customer again = em7.find(Customer.class, id);
		check(again.contacts.get(0).kind().equals("phone") && again.contacts.get(1).kind().equals("mail"), "@OrderColumn: the order written, read back "
			+ client.execute("CustomerContacts.map(p => [p.kind, p.position])"));
		em2.getTransaction().begin();
		em2.remove(read);
		em2.getTransaction().commit();
		check(client.execute("CustomerPhones").isEmpty() && client.execute("Customers").isEmpty(), "the customer and its values, deleted");

		// 4. an @EmbeddedId with its list of a composite key (cascade), and an @IdClass
		EntityManager em3 = emf.createEntityManager();
		OrderLine line = new OrderLine();
		line.id = new LineId(10L, 1);
		line.product = "tea";
		for (int seq = 1; seq <= 2; seq++) {
			Shipment s = new Shipment();
			s.orderId = 10L;
			s.lineNo = 1;
			s.seq = seq;
			s.carrier = "post" + seq;
			s.line = line;
			line.shipments.add(s);
		}
		em3.getTransaction().begin();
		em3.persist(line);
		em3.getTransaction().commit();
		check(client.execute("Shipments.filter(p => p.orderId == 10 && p.lineNo == 1)").size() == 2, "a line and its shipments, inserted");

		EntityManager em4 = emf.createEntityManager();
		OrderLine l = em4.find(OrderLine.class, new LineId(10L, 1));
		check(l != null && "tea".equals(l.product) && l.shipments.size() == 2, "find by an @EmbeddedId, with its list (a composite relation)");
		check(l.shipments.get(0).seq == 2 && l.shipments.get(1).seq == 1, "@OrderBy(\"seq desc\")");
		Shipment s2 = em4.find(Shipment.class, new ShipmentId(10L, 1, 2));
		check(s2 != null && l.shipments.contains(s2), "find by an @IdClass: the one of the list (identity map)");
		check(s2 != null && s2.line == l, "the relation to one of a composite key");

		// 5. remove one of the list (orphanRemoval), change the other
		em4.getTransaction().begin();
		l.shipments.remove(s2);
		l.shipments.get(0).carrier = "courier";
		em4.getTransaction().commit();
		var rows = client.execute("Shipments.filter(p => p.orderId == 10)");
		check(rows.size() == 1 && "courier".equals(rows.get(0).path("carrier").asText()), "an orphan deleted and a shipment updated by its composite key");

		// 6. remove the line: its shipments too (cascade)
		em4.getTransaction().begin();
		em4.remove(l);
		em4.getTransaction().commit();
		check(client.execute("OrderLines").isEmpty() && client.execute("Shipments").isEmpty(), "a line and its shipments, deleted");

		// 7. a many-to-many: new on both sides (their ids generated), its links inserted after them
		EntityManager em5 = emf.createEntityManager();
		Product tea = new Product();
		tea.name = "tea";
		Category drinks = new Category("drinks");
		Category hot = new Category("hot");
		tea.categories.add(drinks);
		tea.categories.add(hot);
		em5.getTransaction().begin();
		em5.persist(tea);
		em5.getTransaction().commit();
		check(tea.id != null && drinks.id != null && hot.id != null, "the ids of the product and its categories");
		check(client.execute("ProductCategories.filter(p => p.productId == id)", java.util.Map.of("id", tea.id), null).size() == 2, "its two links, inserted");

		EntityManager em6 = emf.createEntityManager();
		Product p = em6.find(Product.class, tea.id);
		check(p.categories.size() == 2 && p.categories.stream().anyMatch(x -> "hot".equals(x.name)), "find: the categories of the product (EAGER)");
		check("drinks".equals(p.categories.get(0).name) && "hot".equals(p.categories.get(1).name), "@OrderBy(\"name\") of a many-to-many");
		Category cold = new Category("cold");
		em6.getTransaction().begin();
		em6.persist(cold);
		p.categories.removeIf(x -> "hot".equals(x.name));
		p.categories.add(cold);
		em6.getTransaction().commit();
		var links = client.execute("ProductCategories.filter(p => p.productId == id).include(p => p.category)", java.util.Map.of("id", tea.id), null);
		java.util.Set<String> names = new java.util.TreeSet<>();
		links.forEach(k -> names.add(k.path("category").path("name").asText()));
		check(names.equals(new java.util.TreeSet<>(java.util.List.of("cold", "drinks"))), "a link taken out and one added: " + names);
		check(client.execute("Categories").size() == 3, "the category taken out is still there");

		em6.getTransaction().begin();
		em6.remove(p);
		em6.getTransaction().commit();
		check(client.execute("ProductCategories").isEmpty() && client.execute("Products").isEmpty(), "the product and its links, deleted");

		// 8. SINGLE_TABLE: the classes on the entity of the root, the discriminator says the class
		EntityManager em8 = emf.createEntityManager();
		Car car = new Car();
		car.brand = "fiat";
		car.doors = 3;
		Truck truck = new Truck();
		truck.brand = "volvo";
		truck.load = new BigDecimal("12.5");
		em8.getTransaction().begin();
		em8.persist(car);
		em8.persist(truck);
		em8.getTransaction().commit();
		var kinds = client.execute("Vehicles.sort(p => p.id).map(p => p.kind)");
		check(kinds.toString().contains("CAR") && kinds.toString().contains("TRUCK"), "SINGLE_TABLE: the discriminator written " + kinds);
		EntityManager em9 = emf.createEntityManager();
		Vehicle v = em9.find(Vehicle.class, car.id);
		check(v instanceof Car c2 && c2.doors == 3 && "fiat".equals(c2.brand), "find of the root: an instance of the subclass");
		check(em9.find(Truck.class, car.id) == null, "find of another subclass: null");
		Truck t2 = em9.find(Truck.class, truck.id);
		check(t2 != null && t2.load.compareTo(new BigDecimal("12.5")) == 0, "find of a subclass");
		var all = ((io.github.lambdaorm.gateway.jpa.GatewayEntityManager) em9).query(Vehicle.class, "Vehicles.sort(p => p.id)", null);
		check(all.size() == 2 && all.get(0) == v && all.get(1) == t2, "a query of the root: each row of its class, the ones of the context");
		em9.getTransaction().begin();
		((Car) v).doors = 5;
		em9.remove(t2);
		em9.getTransaction().commit();
		check(client.execute("Vehicles").size() == 1 && client.execute("Vehicles").get(0).path("doors").asInt() == 5, "SINGLE_TABLE: updated and deleted");

		// 9. JOINED: the root on its entity, each subclass on a child entity
		EntityManager em10 = emf.createEntityManager();
		Dog rex = new Dog();
		rex.name = "rex";
		rex.barks = true;
		Cat tom = new Cat();
		tom.name = "tom";
		tom.lives = 7;
		Animal plain = new Animal();
		plain.name = "plain";
		em10.getTransaction().begin();
		em10.persist(rex);
		em10.persist(tom);
		em10.persist(plain);
		em10.getTransaction().commit();
		check(rex.id != null && client.execute("Dogs").size() == 1 && client.execute("Dogs").get(0).path("id").asLong() == rex.id,
			"JOINED: the child row with the id the root generated");
		EntityManager em11 = emf.createEntityManager();
		Animal a = em11.find(Animal.class, rex.id);
		check(a instanceof Dog d && d.barks && "rex".equals(d.name), "JOINED: find of the root gives the subclass");
		Cat c3 = em11.find(Cat.class, tom.id);
		check(c3 != null && c3.lives == 7 && "tom".equals(c3.name), "JOINED: find of a subclass");
		check(em11.find(Cat.class, rex.id) == null, "JOINED: find of another subclass: null");
		Animal p3 = em11.find(Animal.class, plain.id);
		check(p3 != null && p3.getClass() == Animal.class, "JOINED: a row of the root only");
		em11.getTransaction().begin();
		c3.lives = 6;
		((Dog) a).name = "rex II";
		em11.remove(p3);
		em11.getTransaction().commit();
		check(client.execute("Cats").get(0).path("lives").asInt() == 6, "JOINED: a property of the child, updated");
		check(client.execute("Animals.filter(p => p.id == id)", java.util.Map.of("id", rex.id), null).get(0).path("name").asText().equals("rex II"),
			"JOINED: a property of the root, updated");
		em11.getTransaction().begin();
		em11.remove(a);
		em11.getTransaction().commit();
		check(client.execute("Dogs").isEmpty() && client.execute("Animals").size() == 1, "JOINED: deleted, the child row first");

		// 11. @Version: given at the insert, increased at each update, checked in the script
		client.execute("Vehicles.deleteAll()");
		EntityManager v1 = emf.createEntityManager();
		Car fiat = new Car();
		fiat.brand = "fiat";
		fiat.doors = 3;
		v1.getTransaction().begin();
		v1.persist(fiat);
		v1.getTransaction().commit();
		check(fiat.version == 0 && client.execute("Vehicles").get(0).path("version").asInt() == 0, "@Version: 0 at the insert");
		v1.getTransaction().begin();
		fiat.doors = 4;
		v1.getTransaction().commit();
		check(fiat.version == 1 && client.execute("Vehicles").get(0).path("version").asInt() == 1, "@Version: 1 after an update");

		EntityManager va = emf.createEntityManager();
		EntityManager vb = emf.createEntityManager();
		Car a1 = va.find(Car.class, fiat.id);
		Car b1 = vb.find(Car.class, fiat.id);
		vb.getTransaction().begin();
		b1.doors = 5;
		vb.getTransaction().commit();
		va.getTransaction().begin();
		a1.doors = 2;
		try {
			va.getTransaction().commit();
			check(false, "@Version: a stale update fails");
		} catch (jakarta.persistence.RollbackException e) {
			check(e.getCause() instanceof jakarta.persistence.OptimisticLockException o && o.getEntity() == a1,
				"@Version: a stale update fails with an OptimisticLockException of the entity: " + e.getCause());
		}
		check(client.execute("Vehicles").get(0).path("doors").asInt() == 5, "@Version: the write of the other one stays");

		EntityManager vc = emf.createEntityManager();
		Car c1 = vc.find(Car.class, fiat.id);
		vc.getTransaction().begin();
		vc.lock(c1, jakarta.persistence.LockModeType.OPTIMISTIC_FORCE_INCREMENT);
		vc.getTransaction().commit();
		check(c1.version == 3 && client.execute("Vehicles").get(0).path("version").asInt() == 3, "OPTIMISTIC_FORCE_INCREMENT: the version up, nothing else changed");

		EntityManager vh = emf.createEntityManager();
		Car h1 = vh.find(Car.class, fiat.id);
		vh.getTransaction().begin();
		vh.lock(h1, jakarta.persistence.LockModeType.OPTIMISTIC);
		check(vh.getLockMode(h1) == jakarta.persistence.LockModeType.OPTIMISTIC, "getLockMode: OPTIMISTIC");
		vh.getTransaction().commit();
		check(h1.version == 3 && client.execute("Vehicles").get(0).path("version").asInt() == 3, "OPTIMISTIC: checked, the version the same");

		EntityManager vd = emf.createEntityManager();
		Car d1 = vd.find(Car.class, fiat.id);
		vd.getTransaction().begin();
		vd.lock(d1, jakarta.persistence.LockModeType.OPTIMISTIC);
		client.execute("Vehicles.update(p => {version: 9}).filter(p => p.id == id)", java.util.Map.of("id", fiat.id), null);
		try {
			vd.getTransaction().commit();
			check(false, "OPTIMISTIC: the version changed by another one fails");
		} catch (jakarta.persistence.RollbackException e) {
			check(e.getCause() instanceof jakarta.persistence.OptimisticLockException, "OPTIMISTIC: the version read and not changed, checked at the commit " + e + " / " + e.getCause());
		}

		EntityManager ve = emf.createEntityManager();
		Car e1 = ve.find(Car.class, fiat.id);
		client.execute("Vehicles.update(p => {version: 10}).filter(p => p.id == id)", java.util.Map.of("id", fiat.id), null);
		ve.getTransaction().begin();
		ve.remove(e1);
		try {
			ve.getTransaction().commit();
			check(false, "@Version: a stale delete fails");
		} catch (jakarta.persistence.RollbackException e) {
			check(e.getCause() instanceof jakarta.persistence.OptimisticLockException && client.execute("Vehicles").size() == 1, "@Version: a stale delete fails, the row stays");
		}

		EntityManager vf = emf.createEntityManager();
		Category gone = new Category("gone");
		vf.getTransaction().begin();
		vf.persist(gone);
		vf.getTransaction().commit();
		client.execute("Categories.delete().filter(p => p.id == id)", java.util.Map.of("id", gone.id), null);
		vf.getTransaction().begin();
		gone.name = "changed";
		try {
			vf.getTransaction().commit();
			check(false, "without @Version: an update of a row deleted by another one fails");
		} catch (jakarta.persistence.RollbackException e) {
			check(e.getCause() instanceof jakarta.persistence.OptimisticLockException, "without @Version: an update that writes no row fails (OptimisticLockException)");
		}

		// a pessimistic lock (SELECT … FOR UPDATE) runs in an interactive transaction: released at the rollback, so that
		// the next writes to Vehicles don't wait for it
		EntityManager vg = emf.createEntityManager();
		vg.getTransaction().begin();
		try {
			Car locked = vg.find(Car.class, fiat.id, jakarta.persistence.LockModeType.PESSIMISTIC_WRITE);
			check(locked != null, "a pessimistic lock: find with PESSIMISTIC_WRITE");
		} finally {
			vg.getTransaction().rollback();
			vg.close();
		}

		// 12. callbacks and Bean Validation
		EntityManager cb = emf.createEntityManager();
		Customer bad = new Customer();
		bad.name = " ";
		cb.getTransaction().begin();
		try {
			cb.persist(bad);
			check(false, "Bean Validation: a blank name fails at persist");
		} catch (jakarta.validation.ConstraintViolationException e) {
			check(cb.getTransaction().getRollbackOnly(), "Bean Validation: a blank name fails at persist, the transaction for rollback: " + e.getMessage());
		}
		cb.getTransaction().rollback();
		Customer good = new Customer();
		good.name = "Grace";
		cb.getTransaction().begin();
		cb.persist(good);
		cb.getTransaction().commit();
		check(good.events.equals(java.util.List.of("postPersist true")), "@PostPersist after the commit: " + good.events);
		EntityManager cb2 = emf.createEntityManager();
		Customer g2 = cb2.find(Customer.class, good.id);
		check(g2.events.equals(java.util.List.of("postLoad")), "@PostLoad at find: " + g2.events);
		cb2.getTransaction().begin();
		g2.name = "a name that is far too long for it";
		try {
			cb2.getTransaction().commit();
			check(false, "Bean Validation: an invalid update fails the commit");
		} catch (jakarta.persistence.RollbackException e) {
			check(e.getCause() instanceof jakarta.validation.ConstraintViolationException, "Bean Validation at @PreUpdate: the cause of the RollbackException " + e.getCause());
		}
		check(client.execute("Customers.filter(p => p.id == id)", java.util.Map.of("id", good.id.toString()), null).get(0).path("name").asText().equals("Grace"),
			"the invalid update was not written");

		// 13. the errors: a duplicate of the primary key, a foreign key, a read that fails in a transaction
		EntityManager er = emf.createEntityManager();
		OrderLine first = new OrderLine();
		first.id = new LineId(500L, 1);
		first.product = "tea";
		er.getTransaction().begin();
		er.persist(first);
		er.getTransaction().commit();
		EntityManager er2 = emf.createEntityManager();
		OrderLine twin = new OrderLine();
		twin.id = new LineId(500L, 1);
		twin.product = "coffee";
		er2.getTransaction().begin();
		er2.persist(twin);
		try {
			er2.getTransaction().commit();
			check(false, "a duplicate of the primary key fails");
		} catch (jakarta.persistence.RollbackException e) {
			check(e.getCause() instanceof jakarta.persistence.EntityExistsException, "a duplicate of the primary key: EntityExistsException " + e.getCause());
		}
		EntityManager er3 = emf.createEntityManager();
		Shipment orphan = new Shipment();
		orphan.orderId = 999L;
		orphan.lineNo = 9;
		orphan.seq = 1;
		er3.getTransaction().begin();
		er3.persist(orphan);
		try {
			er3.getTransaction().commit();
			check(false, "a foreign key to nothing fails");
		} catch (jakarta.persistence.RollbackException e) {
			check(e.getCause() != null && e.getCause().getClass() == jakarta.persistence.PersistenceException.class
				&& e.getCause().getMessage().contains("foreign key"), "a foreign key to nothing: PersistenceException " + e.getCause().getClass().getSimpleName());
		}
		EntityManager er4 = emf.createEntityManager();
		er4.getTransaction().begin();
		try {
			((io.github.lambdaorm.gateway.jpa.GatewayEntityManager) er4).query(Car.class, "Vehicles.filter(p => p.nothing == 1)", null);
			check(false, "a query that fails");
		} catch (jakarta.persistence.PersistenceException e) {
			check(er4.getTransaction().getRollbackOnly(), "a read that fails in a transaction marks it for rollback");
		}
		er4.getTransaction().rollback();
		client.execute("OrderLines.delete().filter(p => p.orderId == 500)");

		// 14. a view that hides properties: an EntityManager on it reads them null and never writes them
		// (a gateway < 9.5 gives no domain of a view: it would answer every entity)
		if (client.schema().entities("public.writer").size() > 1) {
			System.out.println("skip a view: the gateway gives no domain of a view (< 9.5)");
		} else {
			client.execute("CustomerPhones.deleteAll()");
			client.execute("CustomerContacts.deleteAll()");
			client.execute("Customers.deleteAll()");
			client.execute("Customers.insert()", java.util.Map.of("id", "11111111-1111-1111-1111-111111111111", "name", "Ada", "status", "ACTIVE", "sku", "SKU-1",
				"vip", "Y", "addressCity", "Cordoba"), null);
			EntityManager pv = emf.createEntityManager(java.util.Map.of("lambdaorm.gateway.view", "public.writer"));
			Customer seen = pv.find(Customer.class, UUID.fromString("11111111-1111-1111-1111-111111111111"));
			check(seen != null && "Ada".equals(seen.name) && seen.sku == null && seen.address == null, "a view: the hidden properties are not read");
			pv.getTransaction().begin();
			seen.name = "Ada L.";
			pv.getTransaction().commit();
			var stored = client.execute("Customers").get(0);
			check("Ada L.".equals(stored.path("name").asText()) && "SKU-1".equals(stored.path("sku").asText()) && "Cordoba".equals(stored.path("addressCity").asText()),
				"a view: an update keeps the hidden properties " + stored);
			Customer viaView = new Customer();
			viaView.name = "Bob";
			viaView.sku = new Sku("9");
			pv.getTransaction().begin();
			pv.persist(viaView);
			pv.getTransaction().commit();
			var bob = client.execute("Customers.filter(p => p.name == 'Bob')").get(0);
			check(!bob.has("sku") || bob.path("sku").isNull(), "a view: an insert doesn't write a hidden property " + bob);

		}

		// 15. what the insert gives: the default of the schema (brand: "unknown"), in the entity
		EntityManager df = emf.createEntityManager();
		Car plainCar = new Car();
		plainCar.doors = 2;
		df.getTransaction().begin();
		df.persist(plainCar);
		df.getTransaction().commit();
		check("unknown".equals(plainCar.brand), "the default of the schema, in the entity: " + plainCar.brand);

		// 10. the Metamodel, as Spring Data reads it
		var mm = emf.getMetamodel();
		check(mm.entity(Customer.class).getIdType().getJavaType() == UUID.class && mm.entity(Customer.class).hasSingleIdAttribute(), "Metamodel: the id of an entity");
		check(mm.entity(OrderLine.class).getIdType().getJavaType() == LineId.class, "Metamodel: an @EmbeddedId");
		check(!mm.entity(Shipment.class).hasSingleIdAttribute() && mm.entity(Shipment.class).getIdClassAttributes().size() == 3, "Metamodel: an @IdClass");
		check(mm.entity(Car.class).getSupertype() == mm.entity(Vehicle.class) && mm.entity(Dog.class).getAttributes().size() == 3,
			"Metamodel: a hierarchy, the attributes of the supertype");
		try {
			var byName = jakarta.persistence.metamodel.Metamodel.class.getMethod("entity", String.class);
			check(byName.invoke(mm, "Dogs") == mm.entity(Dog.class), "Metamodel 3.2: entity(String)");
		} catch (NoSuchMethodException e) {
			System.out.println("     (3.1: no entity(String))");
		} catch (ReflectiveOperationException e) {
			check(false, "Metamodel 3.2: " + e);
		}

	}
}
