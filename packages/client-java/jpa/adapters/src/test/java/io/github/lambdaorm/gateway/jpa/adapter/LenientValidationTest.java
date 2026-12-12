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

	/** in the domain, with a property it doesn't have */
	@Entity(name = "Things")
	public static class Odd {
		@Id
		Long id;
		String nothing;
	}

	/** with a relation to the one left out */
	@Entity(name = "Things")
	public static class Holder {
		@Id
		Long id;
		@jakarta.persistence.ManyToOne
		Odd odd;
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
	void lenientLeavesOutAClassWithProblemsAndThoseThatReferToIt() {
		MappingTest.Memory gateway = new MappingTest.Memory(DOMAIN);
		List<Class<?>> classes = List.of(Odd.class, Holder.class);
		SessionFactory factory = SessionFactory.create(gateway, new JakartaAnnotations(classes), classes, Scope.none(), true);
		assertTrue(factory.entityModel().unassociatedTypes().containsAll(classes), factory.entityModel().unassociatedTypes().toString());
		// the metamodel has them: it is of the classes
		GatewayMetamodel metamodel = new GatewayMetamodel(factory.entityModel());
		assertEquals("nothing", metamodel.entity(Odd.class).getAttribute("nothing").getName());
		Session s = factory.open();
		s.begin();
		Odd o = new Odd();
		o.id = 1L;
		PersistenceError e = assertThrows(PersistenceError.class, () -> s.persist(o));
		assertTrue(e.getMessage().contains("nothing"), e.getMessage());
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
