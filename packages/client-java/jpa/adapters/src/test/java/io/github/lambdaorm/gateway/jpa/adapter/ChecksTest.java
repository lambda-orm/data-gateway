package io.github.lambdaorm.gateway.jpa.adapter;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import io.github.lambdaorm.gateway.jpa.core.application.SessionFactory;
import io.github.lambdaorm.gateway.jpa.core.domain.PersistenceError;
import io.github.lambdaorm.gateway.jpa.core.domain.Scope;
import jakarta.persistence.Convert;
import jakarta.persistence.DiscriminatorColumn;
import jakarta.persistence.DiscriminatorValue;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Inheritance;
import jakarta.persistence.InheritanceType;
import jakarta.persistence.ManyToMany;
import java.util.ArrayList;
import java.util.List;
import org.junit.jupiter.api.Test;

/** The checks at the start (§3.4 of the analysis): warnings and errors */
class ChecksTest {
	@Entity(name = "Items")
	public static final class Item {
		@Id
		Long id;
		String count;
		int stock;
	}

	static final String ITEMS = """
		[{"name":"Items","primaryKey":["id"],"properties":[{"name":"id","type":"integer"},{"name":"count","type":"integer"},{"name":"stock","type":"integer"}]}]
		""";

	static List<String> warnings(String domain, Class<?>... types) {
		List<Class<?>> classes = List.of(types);
		return SessionFactory.create(new MappingTest.Memory(domain), new JakartaAnnotations(classes), classes, Scope.none()).entityModel().warnings();
	}

	static String error(String domain, Class<?>... types) {
		List<Class<?>> classes = List.of(types);
		return assertThrows(PersistenceError.class,
			() -> SessionFactory.create(new MappingTest.Memory(domain), new JakartaAnnotations(classes), classes, Scope.none())).getMessage();
	}

	@Test
	void warningsOfTypesNullabilityAndRules() {
		List<String> w = warnings(ITEMS, Item.class);
		assertTrue(w.stream().anyMatch(x -> x.contains("Item is final")), w.toString());
		assertTrue(w.stream().anyMatch(x -> x.contains("Item.count: a String on the property count of λORM, of type integer")), w.toString());
		assertTrue(w.stream().anyMatch(x -> x.contains("Item.stock: a int on the property stock that may be null")), w.toString());
		assertEquals(3, w.size(), w.toString());
	}

	@Test
	void theClassesOfMappingTestHaveOnlyTheWarningOfAnIdClassWithoutEquals() {
		List<String> w = warnings(MappingTest.DOMAIN, MappingTest.Customer.class, MappingTest.Address.class, MappingTest.SkuConverter.class,
			MappingTest.OrderLine.class, MappingTest.Shipment.class, MappingTest.Product.class, MappingTest.Category.class);
		assertEquals(1, w.size(), w.toString());
		assertTrue(w.get(0).contains("ShipmentId has no equals and hashCode"), w.toString());
	}

	@Entity(name = "Vehicles")
	@Inheritance(strategy = InheritanceType.SINGLE_TABLE)
	@DiscriminatorColumn(name = "kind")
	public static class Vehicle {
		@Id
		Long id;
	}

	@Entity(name = "Car")
	@DiscriminatorValue("V")
	public static class Car extends Vehicle {
	}

	@Entity(name = "Bike")
	@DiscriminatorValue("V")
	public static class Bike extends Vehicle {
	}

	@Entity(name = "Tags")
	public static class Tag {
		@Id
		Long id;
		@ManyToMany(mappedBy = "nothing")
		List<Post> posts = new ArrayList<>();
		@Convert(converter = MappingTest.YesNo.class)
		String flag;
	}

	@Entity(name = "Posts")
	public static class Post {
		@Id
		Long id;
	}

	@Test
	void errorsOfTheRulesOfJpa() {
		String vehicles = """
			[{"name":"Vehicles","primaryKey":["id"],"properties":[{"name":"id","type":"integer"},{"name":"kind"}]}]
			""";
		assertTrue(error(vehicles, Vehicle.class, Car.class, Bike.class).contains("the value of the discriminator V is the one of"));
		String tags = """
			[{"name":"Tags","primaryKey":["id"],"properties":[{"name":"id"},{"name":"flag"}],
			  "relations":[{"name":"tagPosts","type":"manyToOne","from":"id","entity":"TagPosts","to":"tagId"}]},
			 {"name":"Posts","primaryKey":["id"],"properties":[{"name":"id"}],
			  "relations":[{"name":"tagPosts","type":"manyToOne","from":"id","entity":"TagPosts","to":"postId"}]},
			 {"name":"TagPosts","intermediate":true,"primaryKey":["id"],"properties":[{"name":"id"},{"name":"tagId"},{"name":"postId"}],
			  "relations":[{"name":"tag","from":"tagId","entity":"Tags","to":"id"},{"name":"post","from":"postId","entity":"Posts","to":"id"}]}]
			""";
		String e = error(tags, Tag.class, Post.class);
		assertTrue(e.contains("mappedBy = \"nothing\""), e);
		assertTrue(e.contains("the converter YesNo is of Boolean, not of String"), e);
	}
}
