package io.github.lambdaorm.gateway.jpa.adapter;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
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

/** A session closed while its transaction is active: the transaction goes on until it ends (§7.9.1) */
class CloseInTransactionTest {
	@Entity(name = "Things")
	public static class Thing {
		@Id
		Long id;
	}

	static final String DOMAIN = """
		[{"name":"Things","primaryKey":["id"],"properties":[{"name":"id","type":"integer"}]}]
		""";

	static final List<Class<?>> CLASSES = List.of(Thing.class);

	@Test
	void theCommitWritesWhatWasPersisted() {
		MappingTest.Memory gateway = new MappingTest.Memory(DOMAIN);
		Session s = SessionFactory.create(gateway, new JakartaAnnotations(CLASSES), CLASSES, Scope.none()).open();
		s.begin();
		Thing t = new Thing();
		t.id = 1L;
		s.persist(t);
		s.close();
		assertFalse(s.isOpen());
		assertTrue(s.active());
		assertThrows(PersistenceError.class, () -> s.persist(new Thing()));
		gateway.answers.add("[1]");
		s.commit();
		assertEquals(1, gateway.asked.size());
		assertThrows(PersistenceError.class, s::begin);
	}

	@Test
	void theRollbackEndsIt() {
		MappingTest.Memory gateway = new MappingTest.Memory(DOMAIN);
		Session s = SessionFactory.create(gateway, new JakartaAnnotations(CLASSES), CLASSES, Scope.none()).open();
		s.begin();
		s.close();
		s.rollback();
		assertFalse(s.active());
		assertThrows(PersistenceError.class, s::rollback);
	}
}
