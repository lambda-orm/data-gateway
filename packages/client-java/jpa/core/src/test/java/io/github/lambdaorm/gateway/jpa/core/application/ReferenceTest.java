package io.github.lambdaorm.gateway.jpa.core.application;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotSame;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertSame;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import io.github.lambdaorm.gateway.jpa.core.application.port.EntityMetadata;
import io.github.lambdaorm.gateway.jpa.core.domain.Cascade;
import io.github.lambdaorm.gateway.jpa.core.domain.EntityDescriptor;
import io.github.lambdaorm.gateway.jpa.core.domain.FieldDescriptor;
import io.github.lambdaorm.gateway.jpa.core.domain.PersistenceError;
import io.github.lambdaorm.gateway.jpa.core.domain.Reference;
import io.github.lambdaorm.gateway.jpa.core.domain.Scope;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.junit.jupiter.api.Test;

/** An entity known by its id (getReference): read when it is used, into the same object */
class ReferenceTest {
	static class Country {
		private String iso3;
		private String name;
		private List<State> states = new ArrayList<>();

		protected Country() {
			// a method of the class in the constructor: nothing to read yet
			getName();
		}

		String getIso3() {
			return iso3;
		}

		public String getName() {
			return name;
		}

		void setName(String name) {
			this.name = name;
		}

		protected List<State> getStates() {
			return states;
		}

		@Override
		public String toString() {
			return iso3 + " " + name;
		}
	}

	static class State {
		private Long id;
		private String name;
		private Country country;
	}

	/** One of its methods can't be of a subclass */
	static class Order {
		private Long id;
		private String customer;

		final String getCustomer() {
			return customer;
		}
	}

	/** A field used without a method */
	static class Detail {
		private Long id;
		Integer quantity;
	}

	static final EntityMetadata METADATA = type -> {
		List<FieldDescriptor> fields;
		String name;
		if (type == Country.class) {
			name = "Countries";
			fields = List.of(SessionTest.id(type, "iso3", false), SessionTest.basic(type, "name"),
				SessionTest.relation(type, "states", true, State.class, false, Set.of(Cascade.REMOVE, Cascade.PERSIST), true));
		} else if (type == State.class) {
			name = "States";
			fields = List.of(SessionTest.id(type, "id", true), SessionTest.basic(type, "name"),
				SessionTest.relation(type, "country", false, Country.class, true, Set.of(), false));
		} else if (type == Order.class) {
			name = "Orders";
			fields = List.of(SessionTest.id(type, "id", true), SessionTest.basic(type, "customer"));
		} else {
			name = "Details";
			fields = List.of(SessionTest.id(type, "id", true), SessionTest.basic(type, "quantity"));
		}
		try {
			var constructor = type.getDeclaredConstructor();
			constructor.setAccessible(true);
			return new EntityDescriptor(type, name, constructor, null, fields, List.of());
		} catch (NoSuchMethodException e) {
			throw new IllegalArgumentException(e);
		}
	};

	static final String ARG = "[{\"iso3\":\"ARG\",\"name\":\"Argentina\"}]";

	final SessionTest.Memory gateway = new SessionTest.Memory();

	Session session() {
		SessionFactory factory = SessionFactory.create(gateway, METADATA, List.of(Country.class, State.class, Order.class, Detail.class), Scope.none());
		factory.transactions(SessionFactory.TransactionMode.SCRIPT);
		return factory.open();
	}

	@Test
	void itIsReadWhenItIsUsedIntoTheSameObject() {
		Session s = session();
		Country arg = s.reference(Country.class, "ARG");
		assertEquals("ARG", arg.getIso3());
		assertTrue(s.contains(arg));
		assertEquals("ARG", s.idOf(arg));
		assertSame(arg, s.reference(Country.class, "ARG"));
		assertFalse(s.isLoaded(arg, null));
		assertFalse(s.isLoaded(arg, "name"));
		assertTrue(s.isLoaded(arg, "iso3"));
		assertEquals(List.of(), gateway.asked);
		gateway.answers.add(ARG);
		assertEquals("Argentina", arg.getName());
		assertEquals("ARG Argentina", arg.toString());
		assertTrue(s.isLoaded(arg, null));
		assertSame(arg, s.find(Country.class, "ARG"));
		assertEquals(1, gateway.asked.size());
		// its collection is the one of any entity read
		gateway.answers.add("[{\"iso3\":\"ARG\",\"states\":[{\"id\":1,\"name\":\"Cordoba\"}]}]");
		assertEquals(1, arg.getStates().size());
		assertEquals(2, gateway.asked.size());
	}

	@Test
	void aNewEntityTakesItsKeyWithoutReadingIt() {
		Session s = session();
		s.begin();
		State cordoba = new State();
		cordoba.name = "Cordoba";
		cordoba.country = s.reference(Country.class, "ARG");
		s.persist(cordoba);
		gateway.answers.add("[{\"id\":7}]");
		s.commit();
		assertEquals(1, gateway.asked.size());
		assertEquals("ARG", gateway.data.get(0).findValue("countryCode").asText());
		assertEquals(7L, cordoba.id);
	}

	@Test
	void aChangeReadsItFirstAndIsWritten() {
		Session s = session();
		s.begin();
		Country arg = s.reference(Country.class, "ARG");
		gateway.answers.add(ARG);
		arg.setName("República Argentina");
		gateway.answers.add("[1]");
		s.commit();
		assertEquals(2, gateway.asked.size());
		assertTrue(gateway.asked.get(1).contains("Countries.update"), gateway.asked.get(1));
	}

	@Test
	void aQueryThatBringsItFillsIt() {
		Session s = session();
		s.begin();
		Country arg = s.reference(Country.class, "ARG");
		gateway.answers.add(ARG);
		assertSame(arg, s.query(Country.class, "Countries", Map.of()).get(0));
		assertEquals("Argentina", arg.getName());
		assertEquals(1, gateway.asked.size());
		// it is one to write, as any
		arg.setName("X");
		gateway.answers.add("[1]");
		s.commit();
		assertEquals(2, gateway.asked.size());
	}

	@Test
	void oneThatIsNotThere() {
		Session s = session();
		Country none = s.reference(Country.class, "XXX");
		assertNull(s.find(Country.class, "XXX"));
		assertEquals(PersistenceError.Kind.NOT_FOUND, assertThrows(PersistenceError.class, none::getName).kind());
		s.begin();
		assertEquals(PersistenceError.Kind.NOT_FOUND, assertThrows(PersistenceError.class, () -> s.remove(none)).kind());
	}

	@Test
	void aRemoveReadsItAndItsCascade() {
		Session s = session();
		s.begin();
		Country arg = s.reference(Country.class, "ARG");
		gateway.answers.add(ARG);
		gateway.answers.add("[{\"iso3\":\"ARG\",\"states\":[{\"id\":1,\"name\":\"Cordoba\"}]}]");
		s.remove(arg);
		gateway.answers.add("[1,1]");
		s.commit();
		String script = gateway.asked.get(2);
		assertTrue(script.contains("States.delete") && script.contains("Countries.delete"), script);
	}

	@Test
	void oneDetachedCantBeReadNorPersistedAndItsMergeIsTheManagedOne() {
		Session s = session();
		Country arg = s.reference(Country.class, "ARG");
		s.clear();
		assertEquals("ARG", arg.getIso3());
		assertEquals(PersistenceError.Kind.LAZY, assertThrows(PersistenceError.class, arg::getName).kind());
		s.begin();
		assertEquals(PersistenceError.Kind.EXISTS, assertThrows(PersistenceError.class, () -> s.persist(arg)).kind());
		assertEquals(PersistenceError.Kind.ARGUMENT, assertThrows(PersistenceError.class, () -> s.refresh(arg)).kind());
		gateway.answers.add(ARG);
		Country merged = s.merge(arg);
		assertNotSame(arg, merged);
		assertEquals("Argentina", merged.getName());
		int asked = gateway.asked.size();
		// nothing of it was changed: nothing is written
		s.commit();
		assertEquals(asked, gateway.asked.size());
		s.close();
		assertEquals(PersistenceError.Kind.LAZY, assertThrows(PersistenceError.class, arg::toString).kind());
	}

	@Test
	void aClassThatCouldBeUsedWithoutReadingItIsReadAtOnce() {
		Session s = session();
		gateway.answers.add("[{\"id\":1,\"customer\":\"Ana\"}]");
		Order order = s.reference(Order.class, 1L);
		assertSame(Order.class, order.getClass());
		assertEquals("Ana", order.getCustomer());
		gateway.answers.add("[{\"id\":2,\"quantity\":3}]");
		assertEquals(3, s.reference(Detail.class, 2L).quantity);
		assertEquals(2, gateway.asked.size());
		assertNull(s.reference(Order.class, 9L));
	}

	@Test
	void anotherSessionAndAnotherFactoryUseTheSameSubclass() {
		Object a = session().reference(Country.class, "ARG");
		Object b = session().reference(Country.class, "URY");
		assertSame(a.getClass(), b.getClass());
		assertTrue(a.getClass().getName().contains("$$"));
		assertTrue(Reference.unread(a));
	}
}
