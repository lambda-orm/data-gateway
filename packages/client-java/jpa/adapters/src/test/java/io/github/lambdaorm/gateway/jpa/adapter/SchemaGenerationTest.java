package io.github.lambdaorm.gateway.jpa.adapter;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import io.github.lambdaorm.gateway.jpa.core.application.SchemaGenerator;
import io.github.lambdaorm.gateway.jpa.core.domain.DomainEntity;
import io.github.lambdaorm.gateway.jpa.core.domain.EntityDescriptor;
import io.github.lambdaorm.gateway.jpa.core.domain.EntityModel;
import jakarta.persistence.CascadeType;
import jakarta.persistence.CollectionTable;
import jakarta.persistence.Column;
import jakarta.persistence.DiscriminatorColumn;
import jakarta.persistence.ElementCollection;
import jakarta.persistence.Embeddable;
import jakarta.persistence.Embedded;
import jakarta.persistence.EmbeddedId;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.IdClass;
import jakarta.persistence.Inheritance;
import jakarta.persistence.InheritanceType;
import jakarta.persistence.JoinColumn;
import jakarta.persistence.JoinTable;
import jakarta.persistence.ManyToMany;
import jakarta.persistence.ManyToOne;
import jakarta.persistence.OneToMany;
import jakarta.persistence.OneToOne;
import jakarta.persistence.OrderColumn;
import jakarta.persistence.SequenceGenerator;
import jakarta.persistence.Table;
import jakarta.persistence.UniqueConstraint;
import jakarta.persistence.Version;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;
import java.util.Set;
import org.junit.jupiter.api.Test;

/**
 * The generation of the schema (P1b): each construction of JPA, and what it generates associates with the same classes
 * (the domain as the gateway gives it, with the relations λORM completes).
 */
class SchemaGenerationTest {
	enum Status {
		ACTIVE,
		CLOSED
	}

	@Embeddable
	public static class Address {
		String street;
		@Column(name = "CITY_NAME", length = 40)
		String city;
	}

	@Entity
	@Table(name = "T_COUNTRY", uniqueConstraints = @UniqueConstraint(columnNames = "NAME"))
	public static class Country {
		@Id
		@Column(length = 3)
		String iso3;
		@Column(name = "NAME", nullable = false)
		String name;
		@OneToMany(mappedBy = "country", cascade = CascadeType.ALL, orphanRemoval = true)
		List<State> states = new ArrayList<>();
	}

	@Entity
	public static class State {
		@Id
		@GeneratedValue(strategy = GenerationType.SEQUENCE, generator = "states")
		@SequenceGenerator(name = "states", sequenceName = "STATE_SEQ")
		Long id;
		String name;
		@ManyToOne(optional = false)
		Country country;
	}

	@Entity
	public static class Customer {
		@Id
		@GeneratedValue(strategy = GenerationType.IDENTITY)
		long id;
		String name;
		@Enumerated(EnumType.STRING)
		Status status;
		@Embedded
		Address address;
		@Version
		int version;
		@ElementCollection
		@CollectionTable(name = "CUSTOMER_PHONES", joinColumns = @JoinColumn(name = "CUSTOMER_ID"))
		@OrderColumn(name = "position")
		@Column(name = "number")
		List<String> phones = new ArrayList<>();
		@OneToOne(mappedBy = "customer")
		Card card;
		@OneToMany
		@JoinColumn(name = "CUSTOMER_ID")
		List<Visit> visits = new ArrayList<>();
	}

	@Entity
	public static class Card {
		@Id
		String number;
		@OneToOne
		@JoinColumn(name = "CUSTOMER_ID")
		Customer customer;
	}

	@Entity
	public static class Visit {
		@Id
		@GeneratedValue
		Long id;
		LocalDate day;
	}

	@Embeddable
	public static class LineId {
		long orderId;
		int lineNo;
	}

	@Entity
	public static class OrderLine {
		@EmbeddedId
		LineId id;
		BigDecimal amount;
		@OneToMany(mappedBy = "line")
		List<Shipment> shipments = new ArrayList<>();
	}

	public static class ShipmentId {
		long orderId;
		int lineNo;
		int seq;
	}

	@Entity
	@IdClass(ShipmentId.class)
	public static class Shipment {
		@Id
		long orderId;
		@Id
		int lineNo;
		@Id
		int seq;
		@ManyToOne
		@JoinColumn(name = "orderId", insertable = false, updatable = false)
		@JoinColumn(name = "lineNo", insertable = false, updatable = false)
		OrderLine line;
	}

	@Entity
	public static class Product {
		@Id
		@GeneratedValue
		Long id;
		@ManyToMany
		@JoinTable(name = "PRODUCT_TAGS")
		Set<Tag> tags;
		@ManyToMany
		Set<Product> related;
	}

	@Entity
	public static class Tag {
		@Id
		@GeneratedValue
		Long id;
		@ManyToMany(mappedBy = "tags")
		Set<Product> products;
	}

	@Entity
	@DiscriminatorColumn(name = "KIND")
	public static class Vehicle {
		@Id
		@GeneratedValue
		Long id;
		String brand;
	}

	@Entity
	public static class Car extends Vehicle {
		int doors;
	}

	@Entity
	@Inheritance(strategy = InheritanceType.JOINED)
	public static class Animal {
		@Id
		@GeneratedValue
		Long id;
		String name;
	}

	@Entity
	public static class Dog extends Animal {
		boolean barks;
	}

	@Entity
	public static class Puppy extends Dog {
		int age;
	}

	static final List<Class<?>> CLASSES = List.of(Address.class, Country.class, State.class, Customer.class, Card.class, Visit.class, LineId.class,
		OrderLine.class, Shipment.class, Product.class, Tag.class, Vehicle.class, Car.class, Animal.class, Dog.class, Puppy.class);

	/** a collection of values whose join column is named ID */
	@Entity(name = "Phoned")
	public static class Phoned {
		@Id
		String code;
		@ElementCollection
		@CollectionTable(name = "PHONES", joinColumns = @JoinColumn(name = "ID"))
		List<String> phones;
	}

	@Test
	void theKeyOfACollectionTableIsNotItsJoinColumn() {
		var g = SchemaGeneration.generate(List.of(Phoned.class), "default");
		assertTrue(g.notes().isEmpty(), String.join("\n", g.notes()));
		String yaml = g.yaml();
		assertTrue(yaml.contains("element_id"), yaml);
		assertTrue(yaml.contains("mapping: ID"), yaml);
	}

	@Test
	void whatItGeneratesAssociatesWithTheClasses() {
		SchemaGenerator.Generated g = SchemaGeneration.generate(CLASSES, "default");
		assertTrue(g.notes().isEmpty(), String.join("\n", g.notes()));
		JakartaAnnotations annotations = new JakartaAnnotations(CLASSES);
		List<EntityDescriptor> descriptors = new ArrayList<>();
		for (Class<?> c : CLASSES) {
			EntityDescriptor d = annotations.describe(c);
			if (d != null) descriptors.add(d);
		}
		// the domain as the gateway serves it: λORM completes the relations of each target
		EntityModel model = EntityModel.of(descriptors, domain(g.schema()));
		// the only warning: a primitive of a subclass of SINGLE_TABLE is a column that takes nulls (the rows of the others)
		List<String> warnings = model.warnings().stream().filter(w -> !w.contains("equals")).toList();
		assertEquals(1, warnings.size(), String.join("\n", warnings));
		assertTrue(warnings.get(0).contains("Car.doors"), warnings.get(0));
	}

	@Test
	void theDomainAndTheMapping() {
		SchemaGenerator.Generated g = SchemaGeneration.generate(CLASSES, "default");
		String yaml = g.yaml();
		// the table of @Table, the column of @Column, the defaults of JPA
		assertTrue(yaml.contains("- name: Country\n          mapping: T_COUNTRY"), yaml);
		assertTrue(yaml.contains("{ name: name, mapping: NAME }"), yaml);
		assertTrue(yaml.contains("uniqueKey: [name]"), yaml);
		// the key of a relation to one: a property of its column (field_idColumn)
		assertTrue(yaml.contains("{ name: countryIso3, type: string, length: 3, required: true }"), yaml);
		assertTrue(yaml.contains("{ name: countryIso3, mapping: country_iso3 }"), yaml);
		assertTrue(yaml.contains("{ name: country, from: countryIso3, entity: Country, to: iso3 }"), yaml);
		assertTrue(yaml.contains("{ name: states, type: manyToOne, composite: true, from: iso3, entity: State, to: countryIso3 }"), yaml);
		// a sequence, an embedded value, an enum, a version
		assertTrue(yaml.contains("{ name: id, mapping: id, sequence: STATE_SEQ }"), yaml);
		assertTrue(yaml.contains("{ name: addressCity, mapping: CITY_NAME }"), yaml);
		assertTrue(yaml.contains("{ name: addressCity, type: string, length: 40 }"), yaml);
		assertTrue(yaml.contains("{ name: version, type: integer, required: true }"), yaml);
		// a column of a key that a field maps already: that property
		assertTrue(yaml.contains("{ name: line, from: [orderId, lineNo], entity: OrderLine, to: [orderId, lineNo] }"), yaml);
		// a join table, a collection table
		assertTrue(yaml.contains("- name: PRODUCT_TAGS\n      intermediate: true\n      primaryKey: [productsId, tagsId]"), yaml);
		assertTrue(yaml.contains("- name: Product_Product\n      intermediate: true"), yaml);
		assertTrue(yaml.contains("{ name: phones, type: manyToOne, composite: true, from: id, entity: CUSTOMER_PHONES, to: customerId }"), yaml);
		// SINGLE_TABLE: the root with the fields of its subclasses and the discriminator; JOINED: an entity for each
		assertTrue(yaml.contains("{ name: doors, type: integer }"), yaml);
		assertTrue(yaml.contains("{ name: KIND, type: string, length: 31 }"), yaml);
		assertTrue(yaml.contains("{ name: animal, from: id, entity: Animal, to: id, target: dog }"), yaml);
		assertTrue(yaml.contains("{ name: dog, from: id, entity: Dog, to: id, target: puppy }"), yaml);
	}

	@Entity
	public static class Reviewer {
		@Id
		Integer id;
		@jakarta.persistence.OneToMany
		@JoinTable(name = "REVIEWER_REVIEW", joinColumns = @JoinColumn(name = "REVIEWER_ID"), inverseJoinColumns = @JoinColumn(name = "REVIEW_ID"))
		List<Review> reviews;
	}

	@Entity
	public static class Review {
		@Id
		Integer id;
		String text;
	}

	/** A @OneToMany without mappedBy nor @JoinColumn: by its join table (JPA's default), an entity of links */
	@Test
	void aOneToManyByItsJoinTable() {
		List<Class<?>> classes = List.of(Reviewer.class, Review.class);
		SchemaGenerator.Generated g = SchemaGeneration.generate(classes, "default");
		assertTrue(g.notes().isEmpty(), String.join("\n", g.notes()));
		String yaml = g.yaml();
		assertTrue(yaml.contains("REVIEWER_REVIEW"), yaml);
		assertTrue(yaml.contains("intermediate: true"), yaml);
		JakartaAnnotations annotations = new JakartaAnnotations(classes);
		List<EntityDescriptor> descriptors = new ArrayList<>();
		for (Class<?> c : classes) descriptors.add(annotations.describe(c));
		EntityModel model = EntityModel.of(descriptors, domain(g.schema()));
		assertTrue(model.warnings().stream().noneMatch(w -> w.contains("reviews")), String.join("\n", model.warnings()));
	}

	@Test
	void namesOfColumns() {
		assertEquals("countryIso3", camelOf("country_iso3"));
		assertEquals("customerId", camelOf("CUSTOMER_ID"));
		assertEquals("productTags", camelOf("PRODUCT_TAGS"));
	}

	private static String camelOf(String column) {
		try {
			var m = SchemaGenerator.class.getDeclaredMethod("camel", String.class);
			m.setAccessible(true);
			return (String) m.invoke(null, column);
		} catch (ReflectiveOperationException e) {
			throw new IllegalStateException(e);
		}
	}

	/** The domain of a schema as λORM completes it: each relation with a target gives its entity the list back */
	static List<DomainEntity> domain(ObjectNode schema) {
		ArrayNode entities = (ArrayNode) schema.path("domain").path("entities").deepCopy();
		for (JsonNode e : entities) {
			for (JsonNode r : e.path("relations")) {
				if (!r.hasNonNull("target")) continue;
				for (JsonNode other : entities) {
					if (!other.path("name").asText().equals(r.path("entity").asText())) continue;
					ArrayNode rels = other.has("relations") ? (ArrayNode) other.get("relations") : ((ObjectNode) other).putArray("relations");
					ObjectNode back = rels.addObject();
					back.put("name", r.path("target").asText());
					// as λORM completes it: the inverse of a oneToOne is one too, else a list
					back.put("type", "oneToOne".equals(r.path("type").asText()) ? "oneToOne" : "manyToOne");
					back.set("from", r.get("to"));
					back.put("entity", e.path("name").asText());
					back.set("to", r.get("from"));
				}
			}
		}
		List<DomainEntity> list = new ArrayList<>();
		entities.forEach(e -> list.add(DomainEntity.of(e)));
		return list;
	}
}
