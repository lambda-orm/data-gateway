package io.github.lambdaorm.gateway.jpa.core.application;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertSame;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import io.github.lambdaorm.gateway.jpa.core.application.port.EntityMetadata;
import io.github.lambdaorm.gateway.jpa.core.application.port.Gateway;
import io.github.lambdaorm.gateway.jpa.core.domain.Cascade;
import io.github.lambdaorm.gateway.jpa.core.domain.DomainEntity;
import io.github.lambdaorm.gateway.jpa.core.domain.EntityDescriptor;
import io.github.lambdaorm.gateway.jpa.core.domain.FieldDescriptor;
import io.github.lambdaorm.gateway.jpa.core.domain.JavaMember;
import io.github.lambdaorm.gateway.jpa.core.domain.PersistenceError;
import io.github.lambdaorm.gateway.jpa.core.domain.Scope;
import io.github.lambdaorm.gateway.jpa.core.domain.ValueType;
import io.github.lambdaorm.gateway.jpa.core.domain.Values;
import java.lang.reflect.Field;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Deque;
import java.util.EnumSet;
import java.util.Iterator;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.junit.jupiter.api.Test;

/** The session on ports in memory: a gateway that answers what it is told, and metadata written here, without JPA */
class SessionTest {
	static class Country {
		String iso3;
		String name;
		List<State> states = new ArrayList<>();
	}

	static class State {
		Long id;
		String name;
		Country country;
	}

	static class Order {
		Long id;
		String customer;
		List<Detail> details = new ArrayList<>();
	}

	static class Detail {
		Long id;
		Long orderId;
		Integer quantity;
	}

	static final String DOMAIN = """
		[{"name":"Countries","primaryKey":["iso3"],"properties":[{"name":"iso3"},{"name":"name"}],
		  "relations":[{"name":"states","type":"manyToOne","from":"iso3","entity":"States","to":"countryCode"}]},
		 {"name":"States","primaryKey":["id"],"properties":[{"name":"id","autoIncrement":true},{"name":"name"},{"name":"countryCode"}],
		  "relations":[{"name":"country","from":"countryCode","entity":"Countries","to":"iso3"}]},
		 {"name":"Orders","primaryKey":["id"],"properties":[{"name":"id","autoIncrement":true},{"name":"customer"}],
		  "relations":[{"name":"details","type":"manyToOne","from":"id","entity":"Details","to":"orderId"}]},
		 {"name":"Details","primaryKey":["id"],"properties":[{"name":"id","autoIncrement":true},{"name":"orderId"},{"name":"quantity"}]}]
		""";

	/** A gateway in memory: what it was asked, and the answers in order */
	static final class Memory implements Gateway {
		final List<String> asked = new ArrayList<>();
		final List<JsonNode> data = new ArrayList<>();
		final Deque<String> answers = new ArrayDeque<>();
		Map<String, io.github.lambdaorm.gateway.jpa.core.domain.SourceCapabilities> capabilities = Map.of();
		/** what the interactive transactions did: begin, query, script, commit, rollback */
		final List<String> tx = new ArrayList<>();

		@Override
		public Gateway.Transaction begin(Scope scope) {
			tx.add("begin");
			return new Gateway.Transaction() {
				@Override
				public JsonNode query(String query, Map<String, ?> data) {
					tx.add("query");
					return Memory.this.query(query, data, scope);
				}

				@Override
				public JsonNode script(String script, ObjectNode data) {
					tx.add("script");
					return Memory.this.script(script, data, scope, null);
				}

				@Override
				public void commit() {
					tx.add("commit");
				}

				@Override
				public void rollback() {
					tx.add("rollback");
				}
			};
		}

		@Override
		public Map<String, io.github.lambdaorm.gateway.jpa.core.domain.SourceCapabilities> capabilities() {
			return capabilities;
		}

		@Override
		public List<DomainEntity> entities() {
			List<DomainEntity> list = new ArrayList<>();
			json(DOMAIN).forEach(e -> list.add(DomainEntity.of(e)));
			return list;
		}

		@Override
		public JsonNode query(String query, Map<String, ?> data, Scope scope) {
			asked.add(query);
			this.data.add(Values.MAPPER.valueToTree(data));
			return answer();
		}

		/** the batches of the next read in streaming; null: it can't */
		List<String> batches;
		int closed;

		@Override
		public Gateway.Rows stream(String query, Map<String, ?> data, Scope scope) {
			if (batches == null) return null;
			asked.add(query);
			Iterator<String> each = batches.iterator();
			return new Gateway.Rows() {
				@Override
				public JsonNode next() {
					return each.hasNext() ? json(each.next()) : null;
				}

				@Override
				public void close() {
					closed++;
				}
			};
		}

		@Override
		public JsonNode script(String script, ObjectNode data, Scope scope, Integer timeout) {
			asked.add(script);
			this.data.add(data);
			return answer();
		}

		@Override
		public JsonNode call(String name, JsonNode parameters, Scope scope) {
			asked.add("call " + name);
			this.data.add(parameters);
			return answer();
		}

		private JsonNode answer() {
			String a = answers.isEmpty() ? "[]" : answers.removeFirst();
			if (a.startsWith("!")) throw new PersistenceError(PersistenceError.Kind.GATEWAY, a.substring(1), 409, null);
			return json(a);
		}
	}

	static JsonNode json(String text) {
		try {
			return Values.MAPPER.readTree(text);
		} catch (JsonProcessingException e) {
			throw new IllegalArgumentException(e);
		}
	}

	static Field field(Class<?> type, String name) {
		try {
			Field f = type.getDeclaredField(name);
			f.setAccessible(true);
			return f;
		} catch (NoSuchFieldException e) {
			throw new IllegalArgumentException(e);
		}
	}

	static FieldDescriptor id(Class<?> type, String name, boolean generated) {
		Field f = field(type, name);
		return FieldDescriptor.id(JavaMember.of(f), name, generated ? "IDENTITY" : null, ValueType.of(f.getType()));
	}

	static FieldDescriptor basic(Class<?> type, String name) {
		Field f = field(type, name);
		return FieldDescriptor.basic(JavaMember.of(f), name, ValueType.of(f.getType()));
	}

	static FieldDescriptor relation(Class<?> type, String name, boolean many, Class<?> target, boolean eager, Set<Cascade> cascade, boolean orphans) {
		return FieldDescriptor.relation(JavaMember.of(field(type, name)), name, many, target, eager, cascade, orphans);
	}

	/** The metadata of the classes of the test, as an adapter would read them */
	static final EntityMetadata METADATA = type -> {
		List<FieldDescriptor> fields;
		String name;
		if (type == Country.class) {
			name = "Countries";
			fields = List.of(id(type, "iso3", false), basic(type, "name"),
				relation(type, "states", true, State.class, false, EnumSet.allOf(Cascade.class), true));
		} else if (type == State.class) {
			name = "States";
			fields = List.of(id(type, "id", true), basic(type, "name"), relation(type, "country", false, Country.class, true, Set.of(Cascade.REFRESH), false));
		} else if (type == Order.class) {
			name = "Orders";
			fields = List.of(id(type, "id", true), basic(type, "customer"),
				relation(type, "details", true, Detail.class, true, Set.of(Cascade.PERSIST, Cascade.REMOVE), false));
		} else {
			name = "Details";
			fields = List.of(id(type, "id", true), basic(type, "orderId"), basic(type, "quantity"));
		}
		try {
			var constructor = type.getDeclaredConstructor();
			constructor.setAccessible(true);
			return new EntityDescriptor(type, name, constructor, null, fields, List.of());
		} catch (NoSuchMethodException e) {
			throw new IllegalArgumentException(e);
		}
	};

	final Memory gateway = new Memory();

	/** A session whose transactions are scripts (the writes of a commit in one script) */
	Session session() {
		SessionFactory factory = SessionFactory.create(gateway, METADATA, List.of(Country.class, State.class, Order.class, Detail.class), Scope.none());
		factory.transactions(SessionFactory.TransactionMode.SCRIPT);
		return factory.open();
	}

	@Test
	void anInteractiveTransactionWritesAtTheFlushAndReadsInIt() {
		SessionFactory factory = SessionFactory.create(gateway, METADATA, List.of(Country.class, State.class, Order.class, Detail.class), Scope.none());
		factory.transactions(SessionFactory.TransactionMode.INTERACTIVE);
		Session s = factory.open();
		gateway.answers.add("[{\"iso3\":\"ARG\"}]");
		gateway.answers.add("[{\"iso3\":\"ARG\",\"name\":\"Argentina\"}]");
		s.begin();
		Country c = new Country();
		c.iso3 = "ARG";
		c.name = "Argentina";
		s.persist(c);
		s.flush();
		assertEquals(List.of("begin", "script"), gateway.tx);
		assertTrue(s.interactive());
		s.query(Country.class, "Countries", Map.of());
		s.commit();
		assertEquals(List.of("begin", "script", "query", "commit"), gateway.tx);
		assertFalse(s.interactive());
	}

	@Test
	void anIdentityIsInsertedAtThePersistInInteractive() {
		SessionFactory factory = SessionFactory.create(gateway, METADATA, List.of(Country.class, State.class, Order.class, Detail.class), Scope.none());
		factory.transactions(SessionFactory.TransactionMode.INTERACTIVE);
		Session s = factory.open();
		gateway.answers.add("[{\"id\":42}]");
		s.begin();
		Order o = new Order();
		o.customer = "Ana";
		s.persist(o);
		assertEquals(42L, o.id);
		assertEquals(List.of("begin", "script"), gateway.tx);
		s.commit();
		assertEquals(List.of("begin", "script", "commit"), gateway.tx);
	}

	@Test
	void autoIsTheDefaultAndInsertsAnIdentityAtThePersist() {
		SessionFactory factory = SessionFactory.create(gateway, METADATA, List.of(Country.class, State.class, Order.class, Detail.class), Scope.none());
		assertEquals(SessionFactory.TransactionMode.AUTO, factory.transactions());
		Session s = factory.open();
		gateway.answers.add("[{\"id\":42}]");
		s.begin();
		Order o = new Order();
		o.customer = "Ana";
		s.persist(o);
		// the id after persist, as on JDBC (Spring Data: save(order).getId() in a transaction)
		assertEquals(42L, o.id);
		assertEquals(List.of("begin", "script"), gateway.tx);
		s.commit();
		assertEquals(List.of("begin", "script", "commit"), gateway.tx);
		// an entity with its id: no interactive transaction, one script at the commit
		gateway.tx.clear();
		gateway.answers.add("[{\"iso3\":\"URY\"}]");
		s.begin();
		Country c = new Country();
		c.iso3 = "URY";
		s.persist(c);
		s.commit();
		assertEquals(List.of(), gateway.tx);
	}

	@Test
	void autoInsertsTheIdentitiesOfACascadeAtThePersist() {
		SessionFactory factory = SessionFactory.create(gateway, METADATA, List.of(Country.class, State.class, Order.class, Detail.class), Scope.none());
		Session s = factory.open();
		gateway.answers.add("[{\"iso3\":\"ARG\"},[{\"id\":7},{\"id\":8}]]");
		s.begin();
		Country c = new Country();
		c.iso3 = "ARG";
		State a = new State();
		a.name = "Buenos Aires";
		State b = new State();
		b.name = "Cordoba";
		c.states.add(a);
		c.states.add(b);
		// the country has its id, its states (cascade PERSIST) take theirs from the source: they are there after persist
		s.persist(c);
		assertEquals(List.of("begin", "script"), gateway.tx);
		assertEquals(7L, a.id);
		assertEquals(8L, b.id);
		s.commit();
		assertEquals(List.of("begin", "script", "commit"), gateway.tx);
	}

	@Test
	void autoOnAGatewayWithoutInteractiveTransactionsIsScript() {
		Gateway none = new Gateway() {
			@Override
			public List<io.github.lambdaorm.gateway.jpa.core.domain.DomainEntity> entities() {
				return gateway.entities();
			}

			@Override
			public com.fasterxml.jackson.databind.JsonNode query(String query, Map<String, ?> data, Scope scope) {
				return gateway.query(query, data, scope);
			}

			@Override
			public com.fasterxml.jackson.databind.JsonNode script(String script, com.fasterxml.jackson.databind.node.ObjectNode data, Scope scope, Integer timeout) {
				return gateway.script(script, data, scope, timeout);
			}
		};
		SessionFactory factory = SessionFactory.create(none, METADATA, List.of(Country.class, State.class, Order.class, Detail.class), Scope.none());
		Session s = factory.open();
		s.begin();
		Order o = new Order();
		s.persist(o);
		assertEquals(null, o.id);
		assertEquals(SessionFactory.TransactionMode.SCRIPT, factory.transactions());
		gateway.answers.add("[{\"id\":7}]");
		s.commit();
		assertEquals(7L, o.id);
	}

	@Test
	void aCallOfAProcedureItsOutParametersAndItsRowsAsEntities() {
		Session s = session();
		gateway.answers.add("{\"out\":{\"count\":3},\"outList\":[null,3],\"rows\":[{\"iso3\":\"ARG\",\"name\":\"Argentina\"}]}");
		Session.Called called = s.call("countriesOf", List.of("x"), Country.class);
		assertEquals("call countriesOf", gateway.asked.get(gateway.asked.size() - 1));
		assertEquals("[\"x\"]", gateway.data.get(gateway.data.size() - 1).toString());
		assertEquals(3, called.out().get("count").asInt());
		assertEquals(3, called.outList().get(1).asInt());
		Country arg = (Country) called.results().get(0);
		assertEquals("Argentina", arg.name);
		// managed: the same instance a find gives
		assertSame(arg, s.find(Country.class, "ARG"));
		gateway.answers.add("{\"out\":{},\"rows\":[],\"value\":42}");
		assertEquals(42, s.call("answer", Map.of("q", 1), null).value().asInt());
		assertEquals("{\"q\":1}", gateway.data.get(gateway.data.size() - 1).toString());
	}

	static class Special extends Country {
	}

	@Test
	void anIdOfAnotherClassAndWhatIsNotAnEntityAreErrorsOfTheArgument() {
		Session s = session();
		// find, getReference: the id is of the class of the id (a Long, not an Integer)
		assertEquals(PersistenceError.Kind.ARGUMENT, assertThrows(PersistenceError.class, () -> s.find(State.class, 7)).kind());
		assertEquals(PersistenceError.Kind.ARGUMENT, assertThrows(PersistenceError.class, () -> s.detach("not an entity")).kind());
		s.begin();
		// a class that extends an entity without being one
		Special special = new Special();
		special.iso3 = "SPC";
		assertEquals(PersistenceError.Kind.ARGUMENT, assertThrows(PersistenceError.class, () -> s.persist(special)).kind());
	}

	@Test
	void aNewEntityWithItsIdInARelationWithoutCascadeIsAnError() {
		Session s = session();
		s.begin();
		State state = new State();
		state.name = "Nowhere";
		Country country = new Country();
		country.iso3 = "XYZ";
		state.country = country;
		s.persist(state);
		// the country, never managed, is not in the database: a new one, not a detached one
		gateway.answers.add("[]");
		PersistenceError e = assertThrows(PersistenceError.class, s::commit);
		assertTrue(String.valueOf(e.getMessage()).contains("not managed") || e.getCause() != null && e.getCause().getMessage().contains("not managed"), e.toString());
		assertTrue(gateway.asked.get(gateway.asked.size() - 1).startsWith("Countries.filter"), gateway.asked.toString());
	}

	@Test
	void removingANewEntityIsIgnoredAndADetachedOneIsAnError() {
		Session s = session();
		s.begin();
		Country fresh = new Country();
		fresh.iso3 = "NEW";
		s.remove(fresh);
		assertFalse(s.contains(fresh));
		gateway.answers.add("[{\"iso3\":\"ARG\",\"name\":\"Argentina\"}]");
		Country arg = s.find(Country.class, "ARG");
		s.detach(arg);
		assertEquals(PersistenceError.Kind.ARGUMENT, assertThrows(PersistenceError.class, () -> s.remove(arg)).kind());
	}

	@Test
	void aSubqueryFromACollectionOfTheEnclosingQuery() {
		SessionFactory factory = SessionFactory.create(gateway, METADATA, List.of(Country.class, State.class, Order.class, Detail.class), Scope.none());
		assertEquals("exists(States.filter(s1 => (s1.countryCode == p.iso3 && (s1.name == l0))))",
			factory.plan("SELECT c FROM Countries c WHERE EXISTS (SELECT s FROM c.states s WHERE s.name = 'x')").filter());
	}

	@Test
	void aSelectWithAPessimisticLock() {
		SessionFactory factory = SessionFactory.create(gateway, METADATA, List.of(Country.class, State.class, Order.class, Detail.class), Scope.none());
		factory.transactions(SessionFactory.TransactionMode.AUTO);
		Session s = factory.open();
		s.begin();
		s.lockNextSelect(true, true);
		s.select(factory.plan("SELECT c FROM Countries c WHERE c.name = :n"), Map.of("n", "x"), 0, -1);
		assertEquals(List.of("begin", "query"), gateway.tx);
		assertTrue(gateway.asked.get(gateway.asked.size() - 1).endsWith(".lock('write', 'nowait')"), gateway.asked.toString());
		s.rollback();
	}

	@Test
	void autoOpensOneWhenAQueryHasChangesPending() {
		SessionFactory factory = SessionFactory.create(gateway, METADATA, List.of(Country.class, State.class, Order.class, Detail.class), Scope.none());
		factory.transactions(SessionFactory.TransactionMode.AUTO);
		Session s = factory.open();
		s.begin();
		s.query(Country.class, "Countries", Map.of());
		assertEquals(List.of(), gateway.tx);
		Country c = new Country();
		c.iso3 = "URY";
		c.name = "Uruguay";
		s.persist(c);
		gateway.answers.add("[{\"iso3\":\"URY\"}]");
		s.query(Country.class, "Countries", Map.of());
		assertEquals(List.of("begin", "script", "query"), gateway.tx);
		s.rollback();
		assertEquals(List.of("begin", "script", "query", "rollback"), gateway.tx);
	}

	@Test
	void thePermissionsOfTheCredentialAreWarned() {
		var model = SessionFactory.create(gateway, METADATA, List.of(Country.class, State.class, Order.class, Detail.class), Scope.none()).model();
		var access = Map.of("Countries", new io.github.lambdaorm.gateway.jpa.core.domain.EntityAccess(true, false), "*",
				new io.github.lambdaorm.gateway.jpa.core.domain.EntityAccess(true, true), "States", new io.github.lambdaorm.gateway.jpa.core.domain.EntityAccess(false, false));
		List<DomainEntity> view = new ArrayList<>();
		for (DomainEntity e : gateway.entities()) {
			if (e.name().equals("Orders")) continue;
			Map<String, DomainEntity.DomainProperty> shown = new java.util.LinkedHashMap<>(e.properties());
			if (e.name().equals("Countries")) shown.remove("name");
			view.add(new DomainEntity(e.name(), e.primaryKey(), shown, e.relations(), e.intermediate()));
		}
		assertEquals(List.of("Countries is read-only for the credential of the connection: a persist, merge or remove of it fails at the commit",
				"Countries.name is hidden by the view sales: it is read as null and never written",
				"States: the credential of the connection can't read nor write it",
				"Orders is not in the view sales: using it there fails"),
				SessionFactory.permissionWarnings(model, access, "sales", view));
		assertEquals(List.of(), SessionFactory.permissionWarnings(model, Map.of(), null, null));
	}

	@Test
	void theCapabilitiesOfTheSourceOfAnEntity() {
		var mongo = new io.github.lambdaorm.gateway.jpa.core.domain.SourceCapabilities("docs", "MongoDB", false, false, false, false);
		var pg = new io.github.lambdaorm.gateway.jpa.core.domain.SourceCapabilities("main", "PostgreSQL", true, true, true, true);
		gateway.capabilities = Map.of("Countries", mongo, "States", pg);
		Session s = session();
		assertEquals("Countries is on the source docs (MongoDB): it has no pessimistic locks", s.lockless(Country.class));
		assertNull(s.lockless(State.class));
		assertNull(s.lockless(Order.class));
		var model = SessionFactory.create(gateway, METADATA, List.of(Country.class, State.class), Scope.none()).model();
		assertEquals(List.of("Countries is on the source docs (MongoDB), without transactions: a commit that writes it in several statements is not atomic"),
				SessionFactory.capabilityWarnings(model, gateway.capabilities));
	}

	@Test
	void findReadsWithTheRelationsEagerOnce() {
		gateway.answers.add("[{\"id\":7,\"name\":\"Cordoba\",\"countryCode\":\"ARG\",\"country\":{\"iso3\":\"ARG\",\"name\":\"Argentina\"}}]");
		Session s = session();
		State cordoba = s.find(State.class, 7L);
		assertEquals("Argentina", cordoba.country.name);
		assertSame(cordoba, s.find(State.class, 7L));
		assertSame(cordoba.country, s.find(Country.class, "ARG"));
		assertEquals(List.of("States.filter(p => p.id == key).include(p => p.country)"), gateway.asked);
		assertTrue(s.isLoaded(cordoba, "country"));
		assertFalse(s.isLoaded(cordoba.country, "states"));
	}

	@Test
	void theCommitIsOneScript() {
		gateway.answers.add("[{\"iso3\":\"ARG\"}, [{\"id\":10}, {\"id\":11}]]");
		Session s = session();
		Country argentina = new Country();
		argentina.iso3 = "ARG";
		argentina.name = "Argentina";
		for (String name : List.of("Cordoba", "Chaco")) {
			State state = new State();
			state.name = name;
			state.country = argentina;
			argentina.states.add(state);
		}
		s.begin();
		s.persist(argentina);
		s.flush();
		assertTrue(gateway.asked.isEmpty());
		s.commit();
		assertEquals("""
			r0 = orm.execute("Countries.insert()", w0);
			r1 = orm.execute("States.bulkInsert()", w1);
			result = [r0, r1];
			result""", gateway.asked.get(0));
		assertEquals("{\"name\":\"Cordoba\",\"countryCode\":\"ARG\"}", gateway.data.get(0).path("w1").get(0).toString());
		assertEquals(11L, argentina.states.get(1).id);

		s.begin();
		s.commit();
		assertEquals(1, gateway.asked.size());

		gateway.answers.add("[1, 1]");
		s.begin();
		argentina.name = "Argentina!";
		argentina.states.remove(1);
		s.commit();
		assertEquals("""
			r0 = orm.execute("Countries.update()", w0);
			if (r0 == 0) { throw {status: 409, name: "OptimisticLockError", index: 0}; }
			r1 = orm.execute("States.delete()", w1);
			if (r1 == 0) { throw {status: 409, name: "OptimisticLockError", index: 1}; }
			result = [r0, r1];
			result""", gateway.asked.get(1));
	}

	@Test
	void theWritesOfAClassGoTogetherAndALoopRepeatsThem() {
		gateway.answers.add("[[{\"iso3\":\"A1\"}, {\"iso3\":\"A2\"}, {\"iso3\":\"A3\"}], [{\"id\":1}, {\"id\":2}, {\"id\":3}]]");
		Session s = session();
		List<Country> countries = new ArrayList<>();
		s.begin();
		for (int i = 1; i <= 3; i++) {
			Country c = new Country();
			c.iso3 = "A" + i;
			c.name = "Country " + i;
			State state = new State();
			state.name = "State " + i;
			state.country = c;
			c.states.add(state);
			// persisted one after the other: a country, its state, the next country…
			s.persist(c);
			s.persist(state);
			countries.add(c);
		}
		s.commit();
		assertEquals("""
			r0 = orm.execute("Countries.bulkInsert()", w0);
			r1 = orm.execute("States.bulkInsert()", w1);
			result = [r0, r1];
			result""", gateway.asked.get(0));
		assertEquals(3L, countries.get(2).states.get(0).id);

		gateway.answers.add("[3]");
		s.begin();
		for (Country c : countries) c.name = c.name + "!";
		s.commit();
		assertEquals("""
			r0 = 0;
			for (x in w0) { n = orm.execute("Countries.update()", x); if (n == 0) { throw {status: 409, name: "OptimisticLockError", index: 0, row: r0}; } r0 = r0 + 1; }
			result = [r0];
			result""", gateway.asked.get(1));
		assertEquals(3, gateway.data.get(1).path("w0").size());
		assertEquals("Country 3!", gateway.data.get(1).path("w0").get(2).path("name").asText());
	}

	@Test
	void aMergeKeepsTheCollectionADetachedEntityNeverRead() {
		gateway.answers.add("[{\"iso3\":\"ARG\",\"name\":\"Argentina\"}]");
		Session s = session();
		Country detached = s.find(Country.class, "ARG");
		s.clear();
		detached.name = "Argentina!";
		// its states (LAZY) were never read: the merge doesn't read them, nor fails because the session that read it is gone
		gateway.answers.add("[{\"iso3\":\"ARG\",\"name\":\"Argentina\"}]");
		s.begin();
		Country merged = s.merge(detached);
		assertEquals("Argentina!", merged.name);
		gateway.answers.add("[1]");
		s.commit();
		assertTrue(gateway.asked.get(2).contains("Countries.update()"), gateway.asked.get(2));
		assertEquals(3, gateway.asked.size());
	}

	@Test
	void theInsertsThatTakeIdsOfTheCommitGoTogetherInALoop() {
		gateway.answers.add("[[{\"id\":5}, {\"id\":6}, {\"id\":7}], [{\"id\":50}, {\"id\":51}, {\"id\":52}]]");
		Session s = session();
		List<Order> orders = new ArrayList<>();
		s.begin();
		for (int i = 1; i <= 3; i++) {
			Order order = new Order();
			order.customer = "c" + i;
			Detail detail = new Detail();
			detail.quantity = i;
			order.details.add(detail);
			s.persist(order);
			orders.add(order);
		}
		s.commit();
		// the text doesn't grow with the rows: each one says which id it takes (the write b0, its row j0)
		assertEquals("""
			r0 = orm.execute("Orders.bulkInsert()", w0);
			b1 = [r0];
			x1 = [];
			for (x in w1) { y = x.row; if (x.j0 < 0) { y.orderId = b1[x.b0].id; } if (x.j0 >= 0) { y.orderId = b1[x.b0][x.j0].id; } x1.push(y); }
			r1 = orm.execute("Details.bulkInsert()", x1);
			result = [r0, r1];
			result""", gateway.asked.get(0));
		assertEquals("{\"row\":{\"quantity\":3},\"b0\":0,\"j0\":2}", gateway.data.get(0).path("w1").get(2).toString());
		assertEquals(7L, orders.get(2).id);
		assertEquals(52L, orders.get(2).details.get(0).id);
		assertEquals(7L, orders.get(2).details.get(0).orderId);
	}

	@Test
	void anIdTheSourceGeneratesGoesToTheEntitiesThatReferenceIt() {
		gateway.answers.add("[{\"id\":5}, {\"id\":50}]");
		Session s = session();
		Order order = new Order();
		Detail detail = new Detail();
		detail.quantity = 3;
		order.details.add(detail);
		s.begin();
		s.persist(order);
		s.commit();
		assertEquals("""
			r0 = orm.execute("Orders.insert()", w0);
			w1.orderId = r0.id;
			r1 = orm.execute("Details.insert()", w1);
			result = [r0, r1];
			result""", gateway.asked.get(0));
		assertEquals(5L, order.id);
		assertEquals(5L, detail.orderId);

		gateway.answers.add("[1, 1]");
		s.begin();
		s.remove(order);
		s.commit();
		assertEquals("""
			r0 = orm.execute("Details.delete()", w0);
			if (r0 == 0) { throw {status: 409, name: "OptimisticLockError", index: 0}; }
			r1 = orm.execute("Orders.delete()", w1);
			if (r1 == 0) { throw {status: 409, name: "OptimisticLockError", index: 1}; }
			result = [r0, r1];
			result""", gateway.asked.get(1));
		assertFalse(s.contains(order));
	}

	@Test
	void aCommitThatFailsWritesNothingAndManagesNothing() {
		Session s = session();
		assertEquals(PersistenceError.Kind.TRANSACTION_REQUIRED, assertThrows(PersistenceError.class, s::flush).kind());
		Country c = new Country();
		c.iso3 = "BRA";
		s.begin();
		s.persist(c);
		s.rollback();
		assertFalse(s.contains(c));

		gateway.answers.add("!duplicate");
		s.begin();
		s.persist(c);
		PersistenceError e = assertThrows(PersistenceError.class, s::commit);
		assertEquals(PersistenceError.Kind.ROLLBACK, e.kind());
		assertEquals(409, e.status());
		assertFalse(s.contains(c));
		assertFalse(s.active());

		State state = new State();
		state.country = new Country();
		s.begin();
		s.persist(state);
		assertEquals(PersistenceError.Kind.ROLLBACK, assertThrows(PersistenceError.class, s::commit).kind());
	}

	@Test
	void theClassesAreCheckedAgainstTheDomain() {
		EntityMetadata wrong = type -> new EntityDescriptor(type, "Countries", null, null, List.of(basic(Country.class, "name")),
			List.of("@ManyToMany is not supported yet"));
		PersistenceError e = assertThrows(PersistenceError.class, () -> SessionFactory.create(gateway, wrong, List.of(Country.class), null));
		assertEquals(PersistenceError.Kind.MODEL, e.kind());
		assertTrue(e.getMessage().contains("@ManyToMany is not supported yet"), e.getMessage());
		assertTrue(e.getMessage().contains("has no constructor without arguments"), e.getMessage());
	}

	@Test
	void aQueryOfLambdaOrmGivesManagedEntities() {
		gateway.answers.add("[{\"iso3\":\"ARG\",\"name\":\"Argentina\",\"states\":[{\"id\":1,\"name\":\"Cordoba\",\"countryCode\":\"ARG\"}]}]");
		Session s = session();
		List<Country> countries = s.query(Country.class, "Countries.include(p => p.states)", null);
		assertSame(countries.get(0).states.get(0), s.find(State.class, 1L));
		assertNull(s.find(Country.class, "XXX"));
	}

	@Test
	void aRefreshWithACascadeBothWaysReadsEachEntityOnce() {
		gateway.answers.add("[{\"id\":7,\"name\":\"Cordoba\",\"countryCode\":\"ARG\",\"country\":{\"iso3\":\"ARG\",\"name\":\"Argentina\"}}]");
		Session s = session();
		State cordoba = s.find(State.class, 7L);
		// its states, not read (LAZY): read the first time they are used
		gateway.answers.add("[{\"iso3\":\"ARG\",\"name\":\"Argentina\",\"states\":[{\"id\":7,\"name\":\"Cordoba\",\"countryCode\":\"ARG\"}]}]");
		assertEquals(1, cordoba.country.states.size());
		assertSame(cordoba, cordoba.country.states.get(0));
		assertEquals("Countries.filter(p => in(p.iso3, keys)).include(p => p.states)", gateway.asked.get(1));
		// the country (and its states, by its cascade ALL), then the state (and its country, by REFRESH: already read)
		gateway.answers.add("[{\"iso3\":\"ARG\",\"name\":\"Argentina!\"}]");
		gateway.answers.add("[{\"id\":7,\"name\":\"Córdoba\",\"countryCode\":\"ARG\",\"country\":{\"iso3\":\"ARG\",\"name\":\"Argentina!\"}}]");
		s.refresh(cordoba.country);
		assertEquals(4, gateway.asked.size(), "each entity read once: " + gateway.asked);
		assertEquals("Argentina!", cordoba.country.name);
		assertEquals("Córdoba", cordoba.name);
	}

	// ---- what a query read, and what waits

	@Test
	void aListTheQueryReadAndTheRowDoesNotHaveIsEmpty() {
		// λORM leaves out of the row a list without rows
		gateway.answers.add("[{\"iso3\":\"ARG\",\"name\":\"Argentina\",\"states\":[{\"id\":1,\"name\":\"Cordoba\",\"countryCode\":\"ARG\"}]},"
			+ "{\"iso3\":\"ATA\",\"name\":\"Antarctica\"}]");
		Session s = session();
		List<Object> countries = s.select(s.factory().plan("SELECT c FROM Countries c LEFT JOIN FETCH c.states"), Map.of(), 0, -1);
		assertEquals(1, ((Country) countries.get(0)).states.size());
		assertTrue(s.isLoaded(countries.get(1), "states"));
		assertTrue(((Country) countries.get(1)).states.isEmpty());
		assertEquals(1, gateway.asked.size(), gateway.asked.toString());
	}

	@Test
	void theSecondTimeAListIsReadItIsOfMoreEntities() {
		StringBuilder rows = new StringBuilder("[");
		for (int i = 0; i < 200; i++) rows.append(i == 0 ? "" : ",").append("{\"iso3\":\"C").append(i).append("\",\"name\":\"x\"}");
		gateway.answers.add(rows.append("]").toString());
		Session s = session();
		List<Object> countries = s.select(s.factory().plan("SELECT c FROM Countries c"), Map.of(), 0, -1);
		gateway.answers.add("[]");
		gateway.answers.add("[]");
		for (Object c : countries) assertTrue(((Country) c).states.isEmpty());
		assertEquals(3, gateway.asked.size(), gateway.asked.toString());
		assertEquals(50, gateway.data.get(1).get("keys").size());
		assertEquals(150, gateway.data.get(2).get("keys").size());
	}

	@Test
	void whatWasReadAndNotChangedIsNotWritten() {
		gateway.answers.add("[{\"iso3\":\"ARG\",\"name\":\"Argentina\",\"states\":[{\"id\":1,\"name\":\"Cordoba\",\"countryCode\":\"ARG\"},"
			+ "{\"id\":2,\"name\":null,\"countryCode\":\"ARG\"}]}]");
		Session s = session();
		s.begin();
		Country arg = (Country) s.select(s.factory().plan("SELECT c FROM Countries c LEFT JOIN FETCH c.states"), Map.of(), 0, -1).get(0);
		s.commit();
		assertEquals(1, gateway.asked.size(), gateway.asked.toString());
		s.begin();
		arg.states.get(1).name = "Salta";
		gateway.answers.add("[1]");
		s.commit();
		assertEquals(2, gateway.asked.size(), gateway.asked.toString());
		assertTrue(gateway.asked.get(1).contains("States.update"), gateway.asked.get(1));
		assertFalse(gateway.data.get(1).toString().contains("Cordoba"), gateway.data.get(1).toString());
	}

	@Test
	void aStreamGivesItsResultsByBatches() {
		gateway.batches = List.of("[" + "{\"iso3\":\"ARG\",\"name\":\"Argentina\"},{\"iso3\":\"URY\",\"name\":\"Uruguay\"}]", "[{\"iso3\":\"CHL\",\"name\":\"Chile\"}]");
		Session s = session();
		try (Session.Results results = s.stream(s.factory().plan("SELECT c FROM Countries c"), Map.of(), 0, -1, null, Set.of(), false)) {
			List<Object> first = results.next();
			assertEquals(2, first.size());
			assertSame(first.get(0), s.find(Country.class, "ARG"));
			assertEquals("Chile", ((Country) results.next().get(0)).name);
			assertNull(results.next());
		}
		assertEquals(1, gateway.closed);
		assertEquals(1, gateway.asked.size());
	}

	@Test
	void anEntityEvictedIsNotManagedAndTheOthersAre() {
		gateway.answers.add("[{\"iso3\":\"ARG\",\"name\":\"Argentina\"},{\"iso3\":\"URY\",\"name\":\"Uruguay\"},{\"iso3\":\"CHL\",\"name\":\"Chile\"}]");
		Session s = session();
		List<Object> countries = s.select(s.factory().plan("SELECT c FROM Countries c"), Map.of(), 0, -1);
		s.detach(countries.get(0));
		gateway.answers.add("[{\"iso3\":\"PER\",\"name\":\"Peru\"}]");
		Country peru = s.find(Country.class, "PER");
		assertFalse(s.contains(countries.get(0)));
		for (Object c : List.of(countries.get(1), countries.get(2), peru)) assertTrue(s.contains(c));
	}

	// ---- a relation to one LAZY (lambdaorm.gateway.lazyToOne)

	/** The classes of the test, with the country of a state LAZY */
	static final EntityMetadata LAZY = type -> {
		if (type != State.class) return METADATA.describe(type);
		EntityDescriptor d = METADATA.describe(type);
		List<FieldDescriptor> fields = List.of(id(type, "id", true), basic(type, "name"), relation(type, "country", false, Country.class, false, Set.of(), false));
		return new EntityDescriptor(type, d.name(), d.constructor(), null, fields, List.of());
	};

	static final String BUE = "{\"id\":7,\"name\":\"Buenos Aires\",\"countryCode\":\"ARG\"}";
	static final String CBA = "{\"id\":8,\"name\":\"Cordoba\",\"countryCode\":\"ARG\"}";
	static final String NONE = "{\"id\":9,\"name\":\"Atlantis\",\"countryCode\":null}";
	static final String ARG = "{\"iso3\":\"ARG\",\"name\":\"Argentina\"}";

	SessionFactory lazy(boolean lazyToOne) {
		SessionFactory factory = SessionFactory.create(gateway, LAZY, List.of(Country.class, State.class, Order.class, Detail.class), Scope.none());
		factory.transactions(SessionFactory.TransactionMode.SCRIPT);
		factory.lazyToOne(lazyToOne);
		return factory;
	}

	static List<Object> states(Session s, String jpql) {
		return s.select(s.factory().plan(jpql), Map.of(), 0, -1);
	}

	@Test
	void aRelationToOneLazyIsReadWithItsEntityByDefault() {
		Session s = lazy(false).open();
		states(s, "SELECT s FROM States s");
		assertEquals("States.include(p => p.country)", gateway.asked.get(0));
	}

	@Test
	void aRelationToOneLazyWaitsAndKeepsItsKey() {
		Session s = lazy(true).open();
		gateway.answers.add("[" + BUE + "," + NONE + "]");
		List<Object> states = states(s, "SELECT s FROM States s");
		assertEquals("States", gateway.asked.get(0));
		State bue = (State) states.get(0);
		assertNull(bue.country);
		assertFalse(s.isLoaded(bue, "country"));
		// one without a key: there is nothing to read
		assertTrue(s.isLoaded(states.get(1), "country"));
		// an update of another field keeps the key; what did not change is not written
		s.begin();
		bue.name = "Buenos Aires!";
		gateway.answers.add("[1]");
		s.commit();
		assertEquals(2, gateway.asked.size());
		assertTrue(gateway.data.get(1).toString().contains("\"countryCode\":\"ARG\""), gateway.data.get(1).toString());
		assertFalse(gateway.data.get(1).toString().contains("Atlantis"), gateway.data.get(1).toString());
	}

	@Test
	void loadReadsARelationToOneOfSeveralEntitiesAtOnce() {
		Session s = lazy(true).open();
		gateway.answers.add("[" + BUE + "," + CBA + "," + NONE + "]");
		List<Object> states = states(s, "SELECT s FROM States s");
		State bue = (State) states.get(0);
		State cba = (State) states.get(1);
		gateway.answers.add("[" + BUE.replace("}", ",\"country\":" + ARG + "}") + "," + CBA.replace("}", ",\"country\":" + ARG + "}") + "]");
		s.load(bue, "country");
		assertEquals("States.filter(p => in(p.id, keys)).include(p => p.country)", gateway.asked.get(1));
		assertEquals("{\"keys\":[7,8]}", gateway.data.get(1).toString());
		assertEquals("Argentina", bue.country.name);
		assertSame(bue.country, cba.country);
		assertTrue(s.isLoaded(cba, "country"));
		s.load(cba, "country");
		assertEquals(2, gateway.asked.size());
		// nothing changed: nothing to write; once read, a null is none
		s.begin();
		s.commit();
		assertEquals(2, gateway.asked.size());
		s.begin();
		bue.country = null;
		gateway.answers.add("[1]");
		s.commit();
		assertTrue(gateway.data.get(2).toString().contains("\"countryCode\":null"), gateway.data.get(2).toString());
	}

	@Test
	void aRelationToOneSetByTheApplicationIsWritten() {
		Session s = lazy(true).open();
		gateway.answers.add("[{\"iso3\":\"URY\",\"name\":\"Uruguay\"}]");
		Country ury = s.find(Country.class, "URY");
		gateway.answers.add("[" + BUE + "]");
		State bue = s.find(State.class, 7L);
		s.begin();
		bue.country = ury;
		assertTrue(s.isLoaded(bue, "country"));
		gateway.answers.add("[1]");
		s.commit();
		assertTrue(gateway.data.get(2).toString().contains("\"countryCode\":\"URY\""), gateway.data.get(2).toString());
		s.begin();
		bue.country = null;
		gateway.answers.add("[1]");
		s.commit();
		assertTrue(gateway.data.get(3).toString().contains("\"countryCode\":null"), gateway.data.get(3).toString());
	}

	@Test
	void aJoinFetchBringsARelationToOneAlsoOfAnEntityAlreadyRead() {
		Session s = lazy(true).open();
		gateway.answers.add("[" + BUE + "]");
		State bue = s.find(State.class, 7L);
		assertNull(bue.country);
		gateway.answers.add("[" + BUE.replace("}", ",\"country\":" + ARG + "}") + "]");
		assertSame(bue, states(s, "SELECT s FROM States s JOIN FETCH s.country").get(0));
		assertEquals("States.filter(p => !isNull(p.countryCode)).include(p => p.country)", gateway.asked.get(1));
		assertEquals("Argentina", bue.country.name);
	}

	@Test
	void aRelationToOneWhoseEntityIsInTheContextIsThatOne() {
		Session s = lazy(true).open();
		gateway.answers.add("[" + ARG + "]");
		Country arg = s.find(Country.class, "ARG");
		gateway.answers.add("[" + BUE + "]");
		assertSame(arg, s.find(State.class, 7L).country);
		assertEquals(2, gateway.asked.size());
	}

	@Test
	void aRefreshOfARelationToOneFollowsItsKey() {
		Session s = lazy(true).open();
		gateway.answers.add("[" + ARG + "]");
		s.find(Country.class, "ARG");
		gateway.answers.add("[" + BUE + "]");
		State bue = s.find(State.class, 7L);
		gateway.answers.add("[" + BUE.replace("ARG", "URY") + "]");
		s.refresh(bue);
		assertNull(bue.country);
		assertFalse(s.isLoaded(bue, "country"));
	}

	@Test
	void aMergeKeepsTheRelationToOneADetachedEntityNeverRead() {
		Session s = lazy(true).open();
		gateway.answers.add("[" + BUE + "]");
		State detached = s.find(State.class, 7L);
		s.clear();
		detached.name = "Buenos Aires!";
		gateway.answers.add("[" + BUE + "]");
		s.begin();
		s.merge(detached);
		gateway.answers.add("[1]");
		s.commit();
		assertTrue(gateway.data.get(2).toString().contains("\"countryCode\":\"ARG\""), gateway.data.get(2).toString());
	}

	@Test
	void anEntityIsDeletedBeforeTheOneOfItsRelationNotRead() {
		Session s = lazy(true).open();
		gateway.answers.add("[" + BUE + "]");
		State bue = s.find(State.class, 7L);
		gateway.answers.add("[{\"iso3\":\"ARG\",\"name\":\"Argentina\",\"states\":[]}]");
		Country arg = s.query(Country.class, "Countries.include(p => p.states)", Map.of()).get(0);
		assertNull(bue.country);
		s.begin();
		s.remove(arg);
		s.remove(bue);
		gateway.answers.add("[1,1]");
		s.commit();
		String script = gateway.asked.get(gateway.asked.size() - 1);
		assertTrue(script.indexOf("States.") < script.indexOf("Countries."), script);
	}

	// ---- a query of only reading (lambdaorm.gateway.readOnly)

	static List<Object> readOnly(Session s, String jpql) {
		return s.select(s.factory().plan(jpql), Map.of(), 0, -1, null, Set.of(), true);
	}

	static final String ARG_WITH_BUE = "{\"iso3\":\"ARG\",\"name\":\"Argentina\",\"states\":[" + BUE + "]}";

	@Test
	void whatAReadOnlyQueryReadsIsNotWritten() {
		Session s = session();
		gateway.answers.add("[" + ARG_WITH_BUE + "]");
		Country arg = (Country) readOnly(s, "SELECT c FROM Countries c JOIN FETCH c.states").get(0);
		State bue = arg.states.get(0);
		// it is of the context: one object for each row, with its relations
		assertTrue(s.contains(arg) && s.contains(bue));
		assertSame(arg, bue.country);
		assertSame(arg, s.find(Country.class, "ARG"));
		s.begin();
		arg.name = "Argentina!";
		bue.name = "Buenos Aires!";
		arg.states.clear();
		arg.states.add(new State());
		s.flush();
		s.commit();
		assertEquals(1, gateway.asked.size(), "nothing written: " + gateway.asked);
	}

	@Test
	void aReadOnlyQueryLeavesTheEntitiesOfTheContextAsTheyWere() {
		Session s = session();
		gateway.answers.add("[" + ARG + "]");
		Country arg = s.find(Country.class, "ARG");
		gateway.answers.add("[" + ARG + ",{\"iso3\":\"URY\",\"name\":\"Uruguay\"}]");
		List<Object> all = readOnly(s, "SELECT c FROM Countries c");
		assertSame(arg, all.get(0));
		s.begin();
		arg.name = "Argentina!";
		((Country) all.get(1)).name = "Uruguay!";
		gateway.answers.add("[1]");
		s.commit();
		String written = gateway.data.get(2).toString();
		assertTrue(written.contains("Argentina!") && !written.contains("Uruguay"), written);
	}

	@Test
	void aRefreshMakesAReadOnlyEntityWritable() {
		Session s = session();
		gateway.answers.add("[" + ARG + "]");
		Country arg = (Country) readOnly(s, "SELECT c FROM Countries c").get(0);
		s.begin();
		// saved as it is, its changes would be lost without a word
		PersistenceError e = assertThrows(PersistenceError.class, () -> s.merge(arg));
		assertTrue(e.getMessage().contains("refresh"), e.getMessage());
		gateway.answers.add("[" + ARG + "]");
		s.refresh(arg);
		assertSame(arg, s.merge(arg));
		arg.name = "Argentina!";
		gateway.answers.add("[1]");
		s.commit();
		assertTrue(gateway.asked.get(2).contains("Countries.update()"), gateway.asked.get(2));
	}

	@Test
	void aMergeOnAReadOnlyEntityIsWritten() {
		Session s = session();
		gateway.answers.add("[" + ARG + "]");
		readOnly(s, "SELECT c FROM Countries c");
		Country detached = new Country();
		detached.iso3 = "ARG";
		detached.name = "Argentina!";
		s.begin();
		gateway.answers.add("[" + ARG + "]");
		s.merge(detached);
		gateway.answers.add("[1]");
		s.commit();
		assertTrue(gateway.asked.get(2).contains("Countries.update()"), gateway.asked.toString());
		assertTrue(gateway.data.get(2).toString().contains("Argentina!"), gateway.data.get(2).toString());
	}

	@Test
	void aReadOnlyEntityIsRemovedWithThoseOfItsCascade() {
		Session s = session();
		gateway.answers.add("[" + ARG + "]");
		Country arg = (Country) readOnly(s, "SELECT c FROM Countries c").get(0);
		s.begin();
		gateway.answers.add("[" + ARG_WITH_BUE + "]");
		s.remove(arg);
		gateway.answers.add("[1,1]");
		s.commit();
		String script = gateway.asked.get(2);
		assertTrue(script.contains("States.delete") && script.indexOf("States.") < script.indexOf("Countries."), script);
		assertFalse(s.contains(arg));
	}

	@Test
	void aLazyCollectionOfAReadOnlyEntityIsReadWhenUsed() {
		Session s = session();
		gateway.answers.add("[" + ARG + "]");
		Country arg = (Country) readOnly(s, "SELECT c FROM Countries c").get(0);
		assertFalse(s.isLoaded(arg, "states"));
		gateway.answers.add("[" + ARG_WITH_BUE + "]");
		assertEquals("Buenos Aires", arg.states.get(0).name);
		assertEquals(2, gateway.asked.size());
	}

	@Test
	void aNewEntityRefersToAReadOnlyOne() {
		Session s = session();
		gateway.answers.add("[" + ARG + "]");
		State state = new State();
		state.name = "Salta";
		state.country = (Country) readOnly(s, "SELECT c FROM Countries c").get(0);
		s.begin();
		s.persist(state);
		gateway.answers.add("[{\"id\":10}]");
		s.commit();
		assertTrue(gateway.data.get(1).toString().contains("\"countryCode\":\"ARG\""), gateway.data.get(1).toString());
	}

	// ---- the rows of a result, one at a time

	@Test
	void anErrorOfTheReadMarksTheTransactionAndOneOfARowDoesNot() {
		Session s = session();
		s.begin();
		gateway.answers.add("[{\"name\":\"without its key\"}]");
		assertThrows(PersistenceError.class, () -> states(s, "SELECT c FROM Countries c"));
		assertFalse(s.rollbackOnly());
		gateway.answers.add("!the read failed");
		assertThrows(PersistenceError.class, () -> states(s, "SELECT c FROM Countries c"));
		assertTrue(s.rollbackOnly());
	}
}
