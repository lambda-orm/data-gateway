package io.github.lambdaorm.gateway.jpa.adapter;

import static org.junit.jupiter.api.Assertions.assertEquals;

import io.github.lambdaorm.gateway.jpa.core.application.Session;
import io.github.lambdaorm.gateway.jpa.core.application.SessionFactory;
import io.github.lambdaorm.gateway.jpa.core.domain.Scope;
import jakarta.persistence.ElementCollection;
import jakarta.persistence.Embeddable;
import jakarta.persistence.Embedded;
import jakarta.persistence.Entity;
import jakarta.persistence.FetchType;
import jakarta.persistence.Id;
import java.util.ArrayList;
import java.util.List;
import org.junit.jupiter.api.Test;

/** An embedded value inside the value of an @ElementCollection: its fields flattened in the entity of the values */
class ElementEmbeddedTest {
	@Embeddable
	public static class Zip {
		String code;
		String plus4;

		public Zip() {
		}

		Zip(String code, String plus4) {
			this.code = code;
			this.plus4 = plus4;
		}
	}

	@Embeddable
	public record Address(String street, @Embedded Zip zip) {
	}

	@Entity(name = "Customers")
	public static class Customer {
		@Id
		Long id;
		@ElementCollection(fetch = FetchType.EAGER)
		List<Address> addresses = new ArrayList<>();
	}

	static final String DOMAIN = """
		[{"name":"Customers","primaryKey":["id"],"properties":[{"name":"id","type":"integer"}],
		  "relations":[{"name":"addresses","type":"manyToOne","from":"id","entity":"CustomerAddresses","to":"customerId"}]},
		 {"name":"CustomerAddresses","primaryKey":["id"],"properties":[{"name":"id","type":"integer","autoIncrement":true},
		  {"name":"customerId","type":"integer"},{"name":"street","type":"string"},{"name":"zipCode","type":"string"},{"name":"plus4","type":"string"}]}]
		""";

	@Test
	void theFieldsOfTheEmbeddedValueAreWrittenAndRead() {
		MappingTest.Memory gateway = new MappingTest.Memory(DOMAIN);
		List<Class<?>> classes = List.of(Customer.class);
		Session s = SessionFactory.create(gateway, new JakartaAnnotations(classes), classes, Scope.none()).open();
		Customer c = new Customer();
		c.id = 1L;
		c.addresses.add(new Address("1 Oak Road", new Zip("02155", "0001")));
		s.begin();
		s.persist(c);
		gateway.answers.add("[1,[]]");
		s.commit();
		String data = gateway.data.get(0).toString();
		assertEquals(true, data.contains("\"street\":\"1 Oak Road\"") && data.contains("\"zipCode\":\"02155\"") && data.contains("\"plus4\":\"0001\""),
			gateway.asked.get(0) + " " + data);
		Session read = SessionFactory.create(gateway, new JakartaAnnotations(classes), classes, Scope.none()).open();
		gateway.answers.add("[{\"id\":1,\"addresses\":[{\"id\":3,\"customerId\":1,\"street\":\"2 Elm\",\"zipCode\":\"01824\",\"plus4\":null}]}]");
		Customer found = read.find(Customer.class, 1L);
		assertEquals(1, found.addresses.size(), gateway.asked.toString());
		Address a = found.addresses.get(0);
		assertEquals("2 Elm", a.street());
		assertEquals("01824", a.zip().code);
		assertEquals(null, a.zip().plus4);
	}
}
