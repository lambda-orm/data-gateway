package io.github.lambdaorm.gateway.jpa.adapter;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

import io.github.lambdaorm.gateway.jpa.core.application.Session;
import io.github.lambdaorm.gateway.jpa.core.application.SessionFactory;
import io.github.lambdaorm.gateway.jpa.core.domain.Scope;
import jakarta.persistence.CascadeType;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.Id;
import jakarta.persistence.OneToOne;
import java.util.List;
import org.junit.jupiter.api.Test;

/** A one-to-one: the owner keeps the key; the side of mappedBy reads it, and its entity takes its key from it */
class OneToOneTest {
	@Entity(name = "Persons")
	public static class Person {
		@Id
		@GeneratedValue
		Long id;
		String name;
		@OneToOne(mappedBy = "person", cascade = CascadeType.ALL)
		Passport passport;
	}

	@Entity(name = "Passports")
	public static class Passport {
		@Id
		@GeneratedValue
		Long id;
		String number;
		@OneToOne
		Person person;
	}

	static final String DOMAIN = """
		[{"name":"Persons","primaryKey":["id"],"properties":[{"name":"id","type":"integer","autoIncrement":true},{"name":"name"}],
		  "relations":[{"name":"passport","type":"oneToOne","from":"id","entity":"Passports","to":"personId"}]},
		 {"name":"Passports","primaryKey":["id"],"properties":[{"name":"id","type":"integer","autoIncrement":true},{"name":"number"},
		   {"name":"personId","type":"integer"}],
		  "relations":[{"name":"person","type":"oneToOne","from":"personId","entity":"Persons","to":"id"}]}]
		""";

	final MappingTest.Memory gateway = new MappingTest.Memory(DOMAIN);

	Session session() {
		List<Class<?>> classes = List.of(Person.class, Passport.class);
		return SessionFactory.create(gateway, new JakartaAnnotations(classes), classes, Scope.none()).open();
	}

	@Test
	void theSideOfMappedByIsWrittenBeforeAndGivesItsKey() {
		Session s = session();
		Person ada = new Person();
		ada.name = "Ada";
		ada.passport = new Passport();
		ada.passport.number = "X1";
		s.begin();
		s.persist(ada);
		gateway.answers.add("[{\"id\":1,\"name\":\"Ada\"},{\"id\":7,\"number\":\"X1\",\"personId\":1}]");
		s.commit();
		String script = gateway.asked.get(0);
		assertTrue(script.indexOf("Persons.insert()") < script.indexOf("Passports.insert()"), script);
		assertTrue(script.contains(".personId = r0.id;"), script);
		assertFalse(gateway.data.get(0).get("w0").has("personId"), gateway.data.get(0).toString());
		assertEquals(1L, ada.id);
		assertEquals(7L, ada.passport.id);
	}

	@Test
	void theSideOfMappedByIsReadWithItsEntity() {
		gateway.answers.add("[{\"id\":1,\"name\":\"Ada\",\"passport\":{\"id\":7,\"number\":\"X1\",\"personId\":1}}]");
		Session s = session();
		Person ada = s.find(Person.class, 1L);
		assertEquals("Persons.filter(p => p.id == key).include(p => p.passport)", gateway.asked.get(0));
		assertEquals("X1", ada.passport.number);
		// unchanged: nothing written (its id is not taken from the passport)
		s.begin();
		s.commit();
		assertEquals(1, gateway.asked.size(), gateway.data.toString());
	}
}
