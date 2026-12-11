package io.github.lambdaorm.gateway.jpa.adapter;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import io.github.lambdaorm.gateway.jpa.core.application.Session;
import io.github.lambdaorm.gateway.jpa.core.application.SessionFactory;
import io.github.lambdaorm.gateway.jpa.core.domain.PersistenceError;
import io.github.lambdaorm.gateway.jpa.core.domain.Scope;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import java.util.List;
import org.junit.jupiter.api.Test;

/** lambdaorm.gateway.validation=lenient: a class whose entity is not in the domain is left out, and using it fails */
class LenientValidationTest {
	@Entity(name = "Things")
	public static class Thing {
		@Id
		Long id;
	}

	@Entity(name = "Missing")
	public static class Missing {
		@Id
		Long id;
	}

	static final String DOMAIN = """
		[{"name":"Things","primaryKey":["id"],"properties":[{"name":"id","type":"integer"}]}]
		""";

	static final List<Class<?>> CLASSES = List.of(Thing.class, Missing.class);

	@Test
	void strictIsAnErrorAtTheStart() {
		MappingTest.Memory gateway = new MappingTest.Memory(DOMAIN);
		PersistenceError e = assertThrows(PersistenceError.class,
			() -> SessionFactory.create(gateway, new JakartaAnnotations(CLASSES), CLASSES, Scope.none()));
		assertEquals(PersistenceError.Kind.MODEL, e.kind());
	}

	@Test
	void lenientStartsAndUsingTheClassFails() {
		MappingTest.Memory gateway = new MappingTest.Memory(DOMAIN);
		SessionFactory factory = SessionFactory.create(gateway, new JakartaAnnotations(CLASSES), CLASSES, Scope.none(), true);
		Session s = factory.open();
		Missing m = new Missing();
		m.id = 1L;
		s.begin();
		PersistenceError e = assertThrows(PersistenceError.class, () -> s.persist(m));
		assertEquals(PersistenceError.Kind.MODEL, e.kind());
		assertTrue(e.getMessage().contains("has no entity Missing"), e.getMessage());
		PersistenceError q = assertThrows(PersistenceError.class, () -> factory.plan("SELECT m FROM Missing m"));
		assertEquals(PersistenceError.Kind.MODEL, q.kind());
		Thing t = new Thing();
		t.id = 2L;
		s.persist(t);
		gateway.answers.add("[1]");
		s.commit();
		assertTrue(gateway.asked.get(0).contains("Things.insert()"), gateway.asked.toString());
	}

	@Test
	void aPersistenceExceptionMarksTheTransactionForRollback() {
		MappingTest.Memory gateway = new MappingTest.Memory(DOMAIN);
		Session s = SessionFactory.create(gateway, new JakartaAnnotations(CLASSES), CLASSES, Scope.none(), true).open();
		s.begin();
		Missing m = new Missing();
		RuntimeException e = assertThrows(RuntimeException.class, () -> JakartaErrors.run(s, false, () -> s.persist(m)));
		assertTrue(e instanceof jakarta.persistence.PersistenceException, e.toString());
		assertTrue(s.rollbackOnly());
		Session other = SessionFactory.create(gateway, new JakartaAnnotations(CLASSES), CLASSES, Scope.none(), true).open();
		other.begin();
		JakartaErrors.marked(other, true, new jakarta.persistence.NoResultException("none"));
		assertEquals(false, other.rollbackOnly());
		JakartaErrors.marked(other, false, new IllegalArgumentException("not an entity"));
		assertTrue(other.rollbackOnly());
	}
}
