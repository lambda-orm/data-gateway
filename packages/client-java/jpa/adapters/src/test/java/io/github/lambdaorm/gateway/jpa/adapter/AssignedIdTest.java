package io.github.lambdaorm.gateway.jpa.adapter;

import static org.junit.jupiter.api.Assertions.assertTrue;

import io.github.lambdaorm.gateway.jpa.core.application.Session;
import io.github.lambdaorm.gateway.jpa.core.application.SessionFactory;
import io.github.lambdaorm.gateway.jpa.core.domain.Scope;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import java.util.List;
import org.junit.jupiter.api.Test;

/** A class that assigns its id on a property autoIncrement in the domain: the insert names its properties */
class AssignedIdTest {
	@Entity(name = "Things")
	public static class Thing {
		@Id
		Long id;
		String name;
	}

	static final String DOMAIN = """
		[{"name":"Things","primaryKey":["id"],"properties":[{"name":"id","type":"integer","autoIncrement":true},{"name":"name","type":"string"}]}]
		""";

	@Test
	void theInsertWritesTheIdTheClassAssigns() {
		MappingTest.Memory gateway = new MappingTest.Memory(DOMAIN);
		List<Class<?>> classes = List.of(Thing.class);
		Session s = SessionFactory.create(gateway, new JakartaAnnotations(classes), classes, Scope.none()).open();
		Thing t = new Thing();
		t.id = 7L;
		t.name = "seven";
		s.begin();
		s.persist(t);
		gateway.answers.add("[1]");
		s.commit();
		String script = gateway.asked.get(0);
		assertTrue(script.contains("Things.insert({id: id, name: name})"), script);
		assertTrue(gateway.data.get(0).toString().contains("\"id\":7"), gateway.data.get(0).toString());
	}
}
