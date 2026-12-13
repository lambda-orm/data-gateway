package io.github.lambdaorm.gateway.jpa.adapter;

import static org.junit.jupiter.api.Assertions.assertEquals;

import io.github.lambdaorm.gateway.jpa.core.application.SessionFactory;
import io.github.lambdaorm.gateway.jpa.core.domain.Scope;
import jakarta.persistence.ElementCollection;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import org.junit.jupiter.api.Test;

/** A JOIN of a collection of basic values (an @ElementCollection of a Set of texts): its variable is the value */
class ElementJoinTest {
	@Entity(name = "Products")
	public static class Product {
		@Id
		Long id;
		String name;
		@ElementCollection
		Set<String> tags = new HashSet<>();
	}

	static final String DOMAIN = """
		[{"name":"Products","primaryKey":["id"],"properties":[{"name":"id","type":"integer"},{"name":"name","type":"string"}],
		  "relations":[{"name":"tags","type":"manyToOne","from":"id","entity":"ProductTags","to":"productId"}]},
		 {"name":"ProductTags","primaryKey":["id"],"properties":[{"name":"id","type":"integer","autoIncrement":true},
		  {"name":"productId","type":"integer"},{"name":"tags","type":"string"}]}]
		""";

	@Test
	void aJoinOfAnElementCollectionIsItsValue() {
		MappingTest.Memory gateway = new MappingTest.Memory(DOMAIN);
		List<Class<?>> classes = List.of(Product.class);
		SessionFactory factory = SessionFactory.create(gateway, new JakartaAnnotations(classes), classes, Scope.none());
		// as a join of a relation to many: the path through the list (λORM joins it)
		assertEquals("(p.tags.tags == a0)", factory.plan("SELECT p FROM Products p JOIN p.tags t WHERE t = :t").filter());
		assertEquals("(p.tags.tags == a0)", factory.plan("SELECT DISTINCT p FROM Products p JOIN p.tags t WHERE t = :t ORDER BY p.name").filter());
	}
}
