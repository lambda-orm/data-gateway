package io.github.lambdaorm.gateway.jpa.adapter;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertSame;
import static org.junit.jupiter.api.Assertions.assertTrue;

import io.github.lambdaorm.gateway.jpa.core.application.Session;
import io.github.lambdaorm.gateway.jpa.core.application.SessionFactory;
import io.github.lambdaorm.gateway.jpa.core.domain.Scope;
import jakarta.persistence.Embeddable;
import jakarta.persistence.EmbeddedId;
import jakarta.persistence.Entity;
import jakarta.persistence.FetchType;
import jakarta.persistence.Id;
import jakarta.persistence.IdClass;
import jakarta.persistence.ManyToOne;
import jakarta.persistence.MapsId;
import jakarta.persistence.OneToOne;
import java.util.List;
import java.util.Objects;
import org.junit.jupiter.api.Test;

/** A derived identity: {@code @Id} on a relation to one, the id of the other entity a part of the id of this one */
class DerivedIdTest {
	@Entity(name = "Employees")
	public static class Employee {
		@Id
		long id;
		String name;
	}

	/** the class of the id: the relation by the id of its entity */
	public static class DependentId {
		String name;
		long emp;

		public DependentId() {
		}

		DependentId(String name, long emp) {
			this.name = name;
			this.emp = emp;
		}

		@Override
		public boolean equals(Object o) {
			return o instanceof DependentId d && Objects.equals(d.name, name) && d.emp == emp;
		}

		@Override
		public int hashCode() {
			return Objects.hash(name, emp);
		}
	}

	@Entity(name = "Dependents")
	@IdClass(DependentId.class)
	public static class Dependent {
		@Id
		String name;
		@Id
		@ManyToOne(fetch = FetchType.LAZY)
		Employee emp;
	}

	@Entity(name = "People")
	public static class Person {
		@Id
		String ssn;
	}

	/** its id is the one of the person */
	@Entity(name = "Histories")
	public static class History {
		@Id
		@OneToOne
		Person patient;
		String doctor;
	}

	/** the embedded id: a part the relation gives */
	@Embeddable
	public static class ChildId {
		String name;
		long empPK;

		@Override
		public boolean equals(Object o) {
			return o instanceof ChildId c && Objects.equals(c.name, name) && c.empPK == empPK;
		}

		@Override
		public int hashCode() {
			return Objects.hash(name, empPK);
		}
	}

	@Entity(name = "Children")
	public static class Child {
		@EmbeddedId
		ChildId id;
		@MapsId("empPK")
		@ManyToOne
		Employee emp;
	}

	static final String DOMAIN = """
		[{"name":"Employees","primaryKey":["id"],"properties":[{"name":"id","type":"integer"},{"name":"name"}]},
		 {"name":"Dependents","primaryKey":["name","empId"],"properties":[{"name":"name"},{"name":"empId","type":"integer"}],
		  "relations":[{"name":"emp","from":"empId","entity":"Employees","to":"id"}]},
		 {"name":"People","primaryKey":["ssn"],"properties":[{"name":"ssn"}]},
		 {"name":"Histories","primaryKey":["patientSsn"],"properties":[{"name":"patientSsn"},{"name":"doctor"}],
		  "relations":[{"name":"patient","from":"patientSsn","entity":"People","to":"ssn"}]},
		 {"name":"Children","primaryKey":["name","empId"],"properties":[{"name":"name"},{"name":"empId","type":"integer"}],
		  "relations":[{"name":"emp","from":"empId","entity":"Employees","to":"id"}]}]
		""";

	final MappingTest.Memory gateway = new MappingTest.Memory(DOMAIN);

	Session session() {
		List<Class<?>> classes = List.of(Employee.class, Dependent.class, Person.class, History.class, Child.class);
		return SessionFactory.create(gateway, new JakartaAnnotations(classes), classes, Scope.none()).open();
	}

	@Test
	void anEntityIsFoundByTheIdOfItsRelation() {
		gateway.answers.add("[{\"name\":\"ann\",\"empId\":7,\"emp\":{\"id\":7,\"name\":\"bob\"}}]");
		Session s = session();
		Dependent d = s.find(Dependent.class, new DependentId("ann", 7));
		assertTrue(gateway.asked.get(0).startsWith("Dependents.filter(p => p.name == key0 && p.empId == key1)"), gateway.asked.get(0));
		assertEquals("ann", d.name);
		assertEquals(7, d.emp.id);
		assertSame(d, s.find(Dependent.class, new DependentId("ann", 7)), "the same entity of the context");
		assertEquals(new DependentId("ann", 7), s.factory().entityModel().get(Dependent.class).idOf(d));
	}

	@Test
	void itsIdIsTheOneOfItsRelationAlone() {
		gateway.answers.add("[{\"patientSsn\":\"123\",\"doctor\":\"who\",\"patient\":{\"ssn\":\"123\"}}]");
		Session s = session();
		History h = s.find(History.class, "123");
		assertTrue(gateway.asked.get(0).startsWith("Histories.filter(p => p.patientSsn == key)"), gateway.asked.get(0));
		assertEquals("who", h.doctor);
		assertEquals("123", s.factory().entityModel().get(History.class).idOf(h));
	}

	@Test
	void anInsertWritesTheKeyOfTheRelation() {
		Session s = session();
		Employee e = new Employee();
		e.id = 7;
		Dependent d = new Dependent();
		d.name = "ann";
		d.emp = e;
		s.begin();
		s.persist(e);
		s.persist(d);
		gateway.answers.add("[{\"id\":7},{\"name\":\"ann\",\"empId\":7}]");
		s.commit();
		String data = gateway.data.get(0).toString();
		assertTrue(data.contains("\"empId\":7"), data);
	}

	@Test
	void mapsIdCopiesTheIdOfTheRelation() {
		Session s = session();
		Employee e = new Employee();
		e.id = 7;
		Child c = new Child();
		c.id = new ChildId();
		c.id.name = "ann";
		c.emp = e;
		s.begin();
		s.persist(e);
		s.persist(c);
		assertEquals(7, c.id.empPK, "persist gives the part of the id of the relation");
		gateway.answers.add("[{\"id\":7},{\"name\":\"ann\",\"empId\":7}]");
		s.commit();
		String data = gateway.data.get(0).toString();
		assertTrue(data.contains("\"empId\":7"), data);
	}

	@Test
	void aRelationOfTheIdIsReadWithItsEntityAlsoWhenTheOnesToOneWait() {
		Session s = session();
		s.factory().lazyToOne(true);
		s.find(Dependent.class, new DependentId("Ana", 7));
		assertTrue(gateway.asked.get(0).contains(".include(p => p.emp)"), gateway.asked.get(0));
	}
}
