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
import jakarta.persistence.ManyToOne;
import jakarta.persistence.OneToMany;
import jakarta.persistence.OneToOne;
import java.util.ArrayList;
import java.util.List;
import org.junit.jupiter.api.Test;

/** A cycle of keys between new entities: one inserted without the key of the other, then updated with it */
class CycleTest {
	@Entity(name = "Orders")
	public static class Order {
		@Id
		@GeneratedValue
		Long id;
		@OneToOne
		Line sample;
		@OneToMany(mappedBy = "order", cascade = CascadeType.ALL)
		List<Line> lines = new ArrayList<>();
	}

	@Entity(name = "Lines")
	public static class Line {
		@Id
		@GeneratedValue
		Long id;
		@ManyToOne
		Order order;
	}

	static final String DOMAIN = """
		[{"name":"Orders","primaryKey":["id"],"properties":[{"name":"id","type":"integer","autoIncrement":true},{"name":"sampleId","type":"integer"}],
		  "relations":[{"name":"sample","from":"sampleId","entity":"Lines","to":"id"},
		   {"name":"lines","type":"manyToOne","from":"id","entity":"Lines","to":"orderId"}]},
		 {"name":"Lines","primaryKey":["id"],"properties":[{"name":"id","type":"integer","autoIncrement":true},{"name":"orderId","type":"integer"}],
		  "relations":[{"name":"order","from":"orderId","entity":"Orders","to":"id"}]}]
		""";

	@Test
	void theOneThatKeepsTheKeyOfTheOtherIsUpdatedAfterTheInserts() {
		MappingTest.Memory gateway = new MappingTest.Memory(DOMAIN);
		List<Class<?>> classes = List.of(Order.class, Line.class);
		Session s = SessionFactory.create(gateway, new JakartaAnnotations(classes), classes, Scope.none()).open();
		Order order = new Order();
		Line line = new Line();
		line.order = order;
		order.lines.add(line);
		order.sample = line;
		s.begin();
		s.persist(order);
		gateway.answers.add("[{\"id\":1},{\"id\":5,\"orderId\":1},1]");
		s.commit();
		String script = gateway.asked.get(0);
		assertTrue(script.indexOf("Orders.insert()") < script.indexOf("Lines.insert()"), script);
		assertTrue(script.contains("Orders.update(p => {sampleId: sampleId}).filter(p => p.id == k0)"), script);
		assertTrue(script.contains("w2.sampleId = r1.id;"), script);
		assertTrue(script.contains("w2.k0 = r0.id;"), script);
		assertFalse(gateway.data.get(0).get("w0").has("sampleId"), gateway.data.get(0).toString());
		assertEquals(5L, line.id);
		// written: nothing changed
		s.begin();
		s.commit();
		assertEquals(1, gateway.asked.size(), gateway.asked.toString());
	}
}
