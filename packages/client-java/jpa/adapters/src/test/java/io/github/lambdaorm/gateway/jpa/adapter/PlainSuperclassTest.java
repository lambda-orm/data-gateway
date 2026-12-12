package io.github.lambdaorm.gateway.jpa.adapter;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;

import io.github.lambdaorm.gateway.jpa.core.application.Session;
import io.github.lambdaorm.gateway.jpa.core.application.SessionFactory;
import io.github.lambdaorm.gateway.jpa.core.domain.Scope;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import java.util.List;
import org.junit.jupiter.api.Test;

/** The state of a superclass that is not an entity nor a mapped superclass is not persistent (§2.11.3) */
class PlainSuperclassTest {
	public static class Status {
		String note = "not persistent";
		int calls;
	}

	@Entity(name = "Things")
	public static class Thing extends Status {
		@Id
		Long id;
		String name;
	}

	static final String DOMAIN = """
		[{"name":"Things","primaryKey":["id"],"properties":[{"name":"id","type":"integer"},{"name":"name","type":"string"}]}]
		""";

	@Test
	void itsFieldsAreNeitherPropertiesNorWritten() {
		MappingTest.Memory gateway = new MappingTest.Memory(DOMAIN);
		List<Class<?>> classes = List.of(Thing.class);
		Session s = SessionFactory.create(gateway, new JakartaAnnotations(classes), classes, Scope.none()).open();
		Thing t = new Thing();
		t.id = 1L;
		t.name = "one";
		s.begin();
		s.persist(t);
		gateway.answers.add("[1]");
		s.commit();
		String data = gateway.data.get(0).toString();
		assertFalse(data.contains("note") || data.contains("calls"), data);
		assertEquals(1, gateway.asked.size());
	}
}
