package io.github.lambdaorm.gateway.jpa.adapter;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertSame;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import io.github.lambdaorm.gateway.jpa.core.application.Session;
import io.github.lambdaorm.gateway.jpa.core.application.SessionFactory;
import io.github.lambdaorm.gateway.jpa.core.application.port.Gateway;
import io.github.lambdaorm.gateway.jpa.core.domain.DomainEntity;
import io.github.lambdaorm.gateway.jpa.core.domain.PersistenceError;
import io.github.lambdaorm.gateway.jpa.core.domain.Scope;
import io.github.lambdaorm.gateway.jpa.core.domain.Values;
import jakarta.persistence.AttributeConverter;
import jakarta.persistence.CascadeType;
import jakarta.persistence.AttributeOverride;
import jakarta.persistence.AttributeOverrides;
import jakarta.persistence.Column;
import jakarta.persistence.Convert;
import jakarta.persistence.Converter;
import jakarta.persistence.Embeddable;
import jakarta.persistence.Embedded;
import jakarta.persistence.EmbeddedId;
import jakarta.persistence.Entity;
import jakarta.persistence.FetchType;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.IdClass;
import jakarta.persistence.JoinTable;
import jakarta.persistence.ManyToMany;
import jakarta.persistence.ManyToOne;
import jakarta.persistence.MapKey;
import jakarta.persistence.OneToMany;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Deque;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.UUID;
import org.junit.jupiter.api.Test;

/** The mapping of §3.2 of the analysis: generated ids, embedded values, composite ids, converters */
class MappingTest {
	public enum Status {
		ACTIVE,
		BLOCKED
	}

	/** A type of the application, converted by itself (autoApply) */
	public record Sku(String code) {
	}

	@Converter(autoApply = true)
	public static class SkuConverter implements AttributeConverter<Sku, String> {
		@Override
		public String convertToDatabaseColumn(Sku sku) {
			return sku == null ? null : "SKU-" + sku.code();
		}

		@Override
		public Sku convertToEntityAttribute(String text) {
			return text == null ? null : new Sku(text.substring(4));
		}
	}

	@Converter
	public static class YesNo implements AttributeConverter<Boolean, String> {
		@Override
		public String convertToDatabaseColumn(Boolean value) {
			return value == null ? null : value ? "Y" : "N";
		}

		@Override
		public Boolean convertToEntityAttribute(String text) {
			return text == null ? null : "Y".equals(text);
		}
	}

	/** An embeddable record: immutable, created by its canonical constructor */
	@Embeddable
	public record Geo(Double lat, Double lng) {
	}

	@Embeddable
	public static class Address {
		String street;
		String city;
		@Embedded
		Geo geo;
	}

	@Entity(name = "Customers")
	public static class Customer {
		@Id
		@GeneratedValue(strategy = GenerationType.UUID)
		UUID id;
		String name;
		Status status;
		Sku sku;
		@Convert(converter = YesNo.class)
		Boolean vip;
		@jakarta.persistence.Version
		Long version;
		@Embedded
		Address address;
		@Embedded
		@AttributeOverrides({ @AttributeOverride(name = "street", column = @Column(name = "billStreet")),
			@AttributeOverride(name = "geo.lat", column = @Column(name = "billLat")) })
		Address billing;
	}

	/** The static metamodel of Customer, as an annotation processor writes it (its class X_) */
	@jakarta.persistence.metamodel.StaticMetamodel(Customer.class)
	public static class Customer_ {
		public static volatile jakarta.persistence.metamodel.SingularAttribute<Customer, UUID> id;
		public static volatile jakarta.persistence.metamodel.SingularAttribute<Customer, Address> address;
		public static final String NAME = "name";
	}

	@Embeddable
	public static class LineId {
		Long orderId;
		Integer lineNo;

		public LineId() {
		}

		LineId(Long orderId, Integer lineNo) {
			this.orderId = orderId;
			this.lineNo = lineNo;
		}

		@Override
		public boolean equals(Object o) {
			return o instanceof LineId l && Objects.equals(orderId, l.orderId) && Objects.equals(lineNo, l.lineNo);
		}

		@Override
		public int hashCode() {
			return Objects.hash(orderId, lineNo);
		}
	}

	@Entity(name = "OrderLines")
	public static class OrderLine {
		@EmbeddedId
		LineId id;
		String product;
	}

	public static class ShipmentId {
		Long orderId;
		Integer lineNo;
		Integer seq;

		public ShipmentId() {
		}

		ShipmentId(Long orderId, Integer lineNo, Integer seq) {
			this.orderId = orderId;
			this.lineNo = lineNo;
			this.seq = seq;
		}
	}

	@Entity(name = "Shipments")
	@IdClass(ShipmentId.class)
	public static class Shipment {
		@Id
		Long orderId;
		@Id
		Integer lineNo;
		@Id
		Integer seq;
		String carrier;
		@ManyToOne
		OrderLine line;
	}

	@Entity(name = "Products")
	public static class Product {
		@Id
		@GeneratedValue
		Long id;
		String name;
		@ManyToMany(cascade = CascadeType.PERSIST)
		List<Category> categories = new ArrayList<>();
	}

	@Entity(name = "Categories")
	public static class Category {
		@Id
		@GeneratedValue
		Long id;
		String name;
		@ManyToMany(mappedBy = "categories", fetch = FetchType.EAGER)
		List<Product> products = new ArrayList<>();
	}

	/** Two entities of links between the same entities: the owner names its own, the side of mappedBy takes it */
	@Entity(name = "Products")
	public static class FeaturedProduct {
		@Id
		@GeneratedValue
		Long id;
		String name;
		@ManyToMany
		@JoinTable(name = "FeaturedCategories")
		List<FeaturedCategory> categories = new ArrayList<>();
	}

	@Entity(name = "Categories")
	public static class FeaturedCategory {
		@Id
		@GeneratedValue
		Long id;
		String name;
		@ManyToMany(mappedBy = "categories")
		List<FeaturedProduct> products = new ArrayList<>();
	}

	/** A Map of the entities of a many-to-many by a field of theirs (@MapKey(name)) */
	@Entity(name = "Products")
	public static class Shelf {
		@Id
		@GeneratedValue
		Long id;
		String name;
		@ManyToMany
		@MapKey(name = "name")
		Map<String, ShelfCategory> categories = new HashMap<>();
	}

	@Entity(name = "Categories")
	public static class ShelfCategory {
		@Id
		@GeneratedValue
		Long id;
		String name;
	}

	/** A Map of the entities of a one-to-many by their id (@MapKey) */
	@Entity(name = "Products")
	public static class Rack {
		@Id
		@GeneratedValue
		Long id;
		String name;
		@OneToMany
		@MapKey
		Map<Long, RackLink> productCategories = new HashMap<>();
	}

	@Entity(name = "ProductCategories")
	public static class RackLink {
		@Id
		@GeneratedValue
		Long id;
		Long productId;
		Long categoryId;
	}

	/** A class a persistence unit lists that is not an entity: not one of the model */
	public static class NotAnEntity {
		String name;
	}

	static final String DOMAIN = """
		[{"name":"Customers","primaryKey":["id"],"properties":[{"name":"id","type":"uuid"},{"name":"name"},{"name":"status"},{"name":"sku"},
		   {"name":"vip"},{"name":"version","type":"integer"},{"name":"addressStreet"},{"name":"addressCity"},{"name":"addressGeoLat","type":"number"},
		   {"name":"addressGeoLng","type":"number"},{"name":"billStreet"},{"name":"billingCity"},{"name":"billLat","type":"number"},
		   {"name":"billingGeoLng","type":"number"}]},
		 {"name":"OrderLines","primaryKey":["orderId","lineNo"],"properties":[{"name":"orderId","type":"integer"},{"name":"lineNo","type":"integer"},
		   {"name":"product"}],
		  "relations":[{"name":"shipments","type":"manyToOne","from":["orderId","lineNo"],"entity":"Shipments","to":["orderId","lineNo"]}]},
		 {"name":"Shipments","primaryKey":["orderId","lineNo","seq"],"properties":[{"name":"orderId","type":"integer"},
		   {"name":"lineNo","type":"integer"},{"name":"seq","type":"integer"},{"name":"carrier"}],
		  "relations":[{"name":"line","from":["orderId","lineNo"],"entity":"OrderLines","to":["orderId","lineNo"]}]},
		 {"name":"Products","primaryKey":["id"],"properties":[{"name":"id","type":"integer","autoIncrement":true},{"name":"name"}],
		  "relations":[{"name":"productCategories","type":"manyToOne","from":"id","entity":"ProductCategories","to":"productId"}]},
		 {"name":"Categories","primaryKey":["id"],"properties":[{"name":"id","type":"integer","autoIncrement":true},{"name":"name"}],
		  "relations":[{"name":"productCategories","type":"manyToOne","from":"id","entity":"ProductCategories","to":"categoryId"}]},
		 {"name":"ProductCategories","intermediate":true,"primaryKey":["id"],
		  "properties":[{"name":"id","autoIncrement":true},{"name":"productId"},{"name":"categoryId"}],
		  "relations":[{"name":"product","from":"productId","entity":"Products","to":"id"},
		   {"name":"category","from":"categoryId","entity":"Categories","to":"id"}]}]
		""";

	/** A gateway in memory: what it was asked, and the answers in order */
	static final class Memory implements Gateway {
		final String domain;
		final List<String> asked = new ArrayList<>();
		final List<JsonNode> data = new ArrayList<>();
		final Deque<String> answers = new ArrayDeque<>();

		Memory(String domain) {
			this.domain = domain;
		}

		@Override
		public List<DomainEntity> entities() {
			List<DomainEntity> list = new ArrayList<>();
			json(domain).forEach(e -> list.add(DomainEntity.of(e)));
			return list;
		}

		@Override
		public JsonNode query(String query, Map<String, ?> data, Scope scope) {
			asked.add(query);
			this.data.add(Values.MAPPER.valueToTree(data));
			return json(answers.isEmpty() ? "[]" : answers.removeFirst());
		}

		@Override
		public JsonNode script(String script, ObjectNode data, Scope scope, Integer timeout) {
			asked.add(script);
			this.data.add(data);
			return json(answers.isEmpty() ? "[]" : answers.removeFirst());
		}
	}

	static JsonNode json(String text) {
		try {
			return Values.MAPPER.readTree(text);
		} catch (JsonProcessingException e) {
			throw new IllegalArgumentException(e);
		}
	}

	final Memory gateway = new Memory(DOMAIN);

	Session session() {
		List<Class<?>> classes = List.of(Customer.class, Address.class, SkuConverter.class, OrderLine.class, Shipment.class, Product.class,
			Category.class);
		return SessionFactory.create(gateway, new JakartaAnnotations(classes), classes, Scope.none()).open();
	}

	@Test
	void anEmbeddedValueIsFlattenedWithItsPrefixOrItsOverrides() {
		Session s = session();
		Customer c = new Customer();
		c.name = "Ada";
		c.status = Status.ACTIVE;
		c.sku = new Sku("42");
		c.vip = true;
		c.address = new Address();
		c.address.street = "Main 1";
		c.address.city = "Cordoba";
		c.address.geo = new Geo(-31.4, -64.2);
		c.billing = new Address();
		c.billing.street = "Bill 2";
		c.billing.geo = new Geo(1.5, 2.5);
		s.begin();
		s.persist(c);
		assertNotNull(c.id, "a UUID, given at persist");
		gateway.answers.add("[{}]");
		s.commit();
		JsonNode row = gateway.data.get(0).get("w0");
		assertEquals(c.id.toString(), row.get("id").asText());
		assertEquals("ACTIVE", row.get("status").asText());
		assertEquals("SKU-42", row.get("sku").asText(), "the converter with autoApply");
		assertEquals("Y", row.get("vip").asText(), "the converter of @Convert");
		assertEquals("Main 1", row.get("addressStreet").asText());
		assertEquals("Cordoba", row.get("addressCity").asText());
		assertEquals(-31.4, row.get("addressGeoLat").asDouble());
		assertEquals(-64.2, row.get("addressGeoLng").asDouble());
		assertEquals("Bill 2", row.get("billStreet").asText(), "@AttributeOverride");
		assertEquals(1.5, row.get("billLat").asDouble(), "@AttributeOverride of a nested one");
		assertEquals(2.5, row.get("billingGeoLng").asDouble());
		assertTrue(!row.has("billingCity"), "a null is not inserted");
		assertTrue(gateway.asked.get(0).contains("Customers.insert()"));
	}

	@Test
	void anEmbeddedValueIsReadBackRecordsToo() {
		UUID id = UUID.randomUUID();
		gateway.answers.add("[{\"id\":\"" + id + "\",\"name\":\"Ada\",\"status\":\"BLOCKED\",\"sku\":\"SKU-7\",\"vip\":\"N\","
			+ "\"addressStreet\":\"Main 1\",\"addressCity\":\"Cordoba\",\"addressGeoLat\":-31.4,\"addressGeoLng\":-64.2}]");
		Session s = session();
		Customer c = s.find(Customer.class, id);
		assertEquals(Status.BLOCKED, c.status);
		assertEquals(new Sku("7"), c.sku);
		assertEquals(false, c.vip);
		assertEquals("Main 1", c.address.street);
		assertEquals(new Geo(-31.4, -64.2), c.address.geo);
		assertNull(c.billing, "all its properties are null: the embedded value is null");
		assertSame(c, s.find(Customer.class, id), "the same key");
		// an id of another class is not the id (JPA: IllegalArgumentException)
		var e = org.junit.jupiter.api.Assertions.assertThrows(io.github.lambdaorm.gateway.jpa.core.domain.PersistenceError.class,
			() -> s.find(Customer.class, id.toString()));
		assertEquals(io.github.lambdaorm.gateway.jpa.core.domain.PersistenceError.Kind.ARGUMENT, e.kind());
		assertEquals("Customers.filter(p => p.id == key)", gateway.asked.get(0));
	}

	@Test
	void anUnchangedEmbeddedValueIsNotWritten() {
		UUID id = UUID.randomUUID();
		gateway.answers.add("[{\"id\":\"" + id + "\",\"name\":\"Ada\",\"addressStreet\":\"Main 1\",\"addressGeoLat\":1.0,\"addressGeoLng\":2.0}]");
		Session s = session();
		Customer c = s.find(Customer.class, id);
		s.begin();
		s.commit();
		assertEquals(1, gateway.asked.size(), "nothing changed: no script");
		s.begin();
		c.address.geo = new Geo(1.0, 3.0);
		gateway.answers.add("[1]");
		s.commit();
		assertEquals(3.0, gateway.data.get(1).get("w0").get("addressGeoLng").asDouble());
		assertTrue(gateway.asked.get(1).contains("Customers.update()"));
	}

	@Test
	void anEmbeddedIdIsAKeyOfSeveralProperties() {
		gateway.answers.add("[{\"orderId\":10,\"lineNo\":1,\"product\":\"tea\"}]");
		Session s = session();
		OrderLine line = s.find(OrderLine.class, new LineId(10L, 1));
		assertEquals("tea", line.product);
		assertEquals(new LineId(10L, 1), line.id);
		assertEquals("OrderLines.filter(p => p.orderId == key0 && p.lineNo == key1)", gateway.asked.get(0));
		assertEquals(10, gateway.data.get(0).get("key0").asInt());
		assertEquals(1, gateway.data.get(0).get("key1").asInt());
		assertSame(line, s.find(OrderLine.class, new LineId(10L, 1)), "another instance of the same id: the identity map");
		assertEquals(1, gateway.asked.size());
		assertThrows(PersistenceError.class, () -> s.find(OrderLine.class, 10L), "not an id of OrderLine");
	}

	@Test
	void anIdClassAndARelationOfACompositeKey() {
		gateway.answers.add("[{\"orderId\":10,\"lineNo\":1,\"product\":\"tea\"}]");
		Session s = session();
		OrderLine line = s.find(OrderLine.class, new LineId(10L, 1));
		Shipment sh = new Shipment();
		sh.orderId = 10L;
		sh.lineNo = 1;
		sh.seq = 3;
		sh.carrier = "post";
		sh.line = line;
		s.begin();
		s.persist(sh);
		gateway.answers.add("[{}]");
		s.commit();
		JsonNode row = gateway.data.get(1).get("w0");
		assertEquals(10, row.get("orderId").asInt());
		assertEquals(1, row.get("lineNo").asInt());
		assertEquals(3, row.get("seq").asInt());
		Object id = s.idOf(sh);
		assertTrue(id instanceof ShipmentId i && i.orderId == 10L && i.lineNo == 1 && i.seq == 3, "an instance of the @IdClass");
		assertSame(sh, s.find(Shipment.class, new ShipmentId(10L, 1, 3)));
	}

	@Test
	void aPropertyTheDomainDoesNotHaveIsAnErrorAtTheStart() {
		Memory wrong = new Memory(DOMAIN.replace("{\"name\":\"billLat\",\"type\":\"number\"},", ""));
		List<Class<?>> classes = List.of(Customer.class);
		PersistenceError e = assertThrows(PersistenceError.class,
			() -> SessionFactory.create(wrong, new JakartaAnnotations(classes), classes, Scope.none()));
		assertTrue(e.getMessage().contains("billLat"), e.getMessage());
	}

	@Test
	void aManyToManyWritesItsLinksAfterBothSides() {
		Session s = session();
		Product tea = new Product();
		tea.name = "tea";
		Category drinks = new Category();
		drinks.name = "drinks";
		tea.categories.add(drinks);
		s.begin();
		s.persist(tea);
		gateway.answers.add("[{\"id\":1,\"name\":\"tea\"},{\"id\":5,\"name\":\"drinks\"},{\"id\":9,\"productId\":1,\"categoryId\":5}]");
		s.commit();
		String script = gateway.asked.get(0);
		assertTrue(script.contains("r0 = orm.execute(\"Products.insert()\", w0)"), script);
		assertTrue(script.contains("r1 = orm.execute(\"Categories.insert()\", w1)"), script);
		assertTrue(script.contains("w2.productId = r0.id;"), script);
		assertTrue(script.contains("w2.categoryId = r1.id;"), script);
		assertTrue(script.contains("r2 = orm.execute(\"ProductCategories.insert()\", w2)"), script);
		// taken out: the delete of its link, by the row of the link the insert gave
		s.begin();
		tea.categories.clear();
		gateway.answers.add("[1]");
		s.commit();
		assertTrue(gateway.asked.get(1).contains("ProductCategories.delete()"), gateway.asked.get(1));
		assertEquals(9, gateway.data.get(1).get("w0").get("id").asInt());
	}

	@Test
	void theInverseSideOfAManyToManyIsReadNotWritten() {
		gateway.answers.add("[{\"id\":5,\"name\":\"drinks\",\"productCategories\":[{\"id\":9,\"productId\":1,\"categoryId\":5,"
			+ "\"product\":{\"id\":1,\"name\":\"tea\"}}]}]");
		Session s = session();
		Category drinks = s.find(Category.class, 5L);
		assertEquals("Categories.filter(p => p.id == key).include(p => p.productCategories.include(p1 => p1.product))", gateway.asked.get(0));
		assertEquals("tea", drinks.products.get(0).name);
		s.begin();
		drinks.products.clear();
		s.commit();
		assertEquals(1, gateway.asked.size(), "mappedBy: the other side writes the links");
	}

	@Test
	void theSideOfMappedByTakesTheEntityOfLinksOfItsOwner() {
		Memory featured = new Memory(DOMAIN.replace("{\"name\":\"category\",\"from\":\"categoryId\",\"entity\":\"Categories\",\"to\":\"id\"}]}]",
			"{\"name\":\"category\",\"from\":\"categoryId\",\"entity\":\"Categories\",\"to\":\"id\"}]},"
				+ "{\"name\":\"FeaturedCategories\",\"intermediate\":true,\"primaryKey\":[\"id\"],"
				+ "\"properties\":[{\"name\":\"id\",\"autoIncrement\":true},{\"name\":\"productId\"},{\"name\":\"categoryId\"}],"
				+ "\"relations\":[{\"name\":\"product\",\"from\":\"productId\",\"entity\":\"Products\",\"to\":\"id\"},"
				+ "{\"name\":\"category\",\"from\":\"categoryId\",\"entity\":\"Categories\",\"to\":\"id\"}]}]")
			.replace("\"to\":\"categoryId\"}]}", "\"to\":\"categoryId\"},{\"name\":\"featuredCategories\",\"type\":\"manyToOne\",\"from\":\"id\","
				+ "\"entity\":\"FeaturedCategories\",\"to\":\"categoryId\"}]}")
			.replace("\"to\":\"productId\"}]}", "\"to\":\"productId\"},{\"name\":\"featuredCategories\",\"type\":\"manyToOne\",\"from\":\"id\","
				+ "\"entity\":\"FeaturedCategories\",\"to\":\"productId\"}]}"));
		List<Class<?>> classes = List.of(FeaturedProduct.class, FeaturedCategory.class, NotAnEntity.class);
		Session s = SessionFactory.create(featured, new JakartaAnnotations(classes), classes, Scope.none()).open();
		featured.answers.add("[{\"id\":5,\"name\":\"drinks\"}]");
		featured.answers.add("[{\"id\":5,\"featuredCategories\":[{\"id\":9,\"productId\":1,\"categoryId\":5,"
			+ "\"product\":{\"id\":1,\"name\":\"tea\"}}]}]");
		FeaturedCategory drinks = s.find(FeaturedCategory.class, 5L);
		assertEquals("tea", drinks.products.get(0).name);
		assertTrue(featured.asked.get(1).contains("featuredCategories"), featured.asked.toString());
	}

	@Test
	void aManyToManyMapIsOfItsEntitiesByTheFieldOfItsMapKey() {
		List<Class<?>> classes = List.of(Shelf.class, ShelfCategory.class);
		Session s = SessionFactory.create(gateway, new JakartaAnnotations(classes), classes, Scope.none()).open();
		gateway.answers.add("[{\"id\":1,\"name\":\"tea\"}]");
		gateway.answers.add("[{\"id\":1,\"productCategories\":[{\"id\":9,\"productId\":1,\"categoryId\":5,"
			+ "\"category\":{\"id\":5,\"name\":\"drinks\"}}]}]");
		Shelf tea = s.find(Shelf.class, 1L);
		assertEquals(1, gateway.asked.size(), "LAZY: not read yet");
		assertEquals(5L, tea.categories.get("drinks").id);
		assertTrue(gateway.asked.get(1).contains("productCategories"), gateway.asked.get(1));
		// a new entity put in it: its link written; one taken out: its link deleted
		ShelfCategory hot = new ShelfCategory();
		hot.name = "hot";
		s.begin();
		s.persist(hot);
		tea.categories.put(hot.name, hot);
		tea.categories.remove("drinks");
		gateway.answers.add("[{\"id\":6,\"name\":\"hot\"},{\"id\":10,\"productId\":1,\"categoryId\":6},1]");
		s.commit();
		String script = gateway.asked.get(2);
		assertTrue(script.contains("ProductCategories.insert()"), script);
		assertTrue(script.contains("ProductCategories.delete()"), script);
	}

	@Test
	void aOneToManyMapIsOfItsEntitiesByTheirId() {
		List<Class<?>> classes = List.of(Rack.class, RackLink.class);
		Session s = SessionFactory.create(gateway, new JakartaAnnotations(classes), classes, Scope.none()).open();
		gateway.answers.add("[{\"id\":1,\"name\":\"tea\"}]");
		gateway.answers.add("[{\"id\":1,\"productCategories\":[{\"id\":9,\"productId\":1,\"categoryId\":5},"
			+ "{\"id\":11,\"productId\":1,\"categoryId\":7}]}]");
		Rack tea = s.find(Rack.class, 1L);
		assertEquals(java.util.Set.of(9L, 11L), tea.productCategories.keySet());
		assertEquals(7L, tea.productCategories.get(11L).categoryId);
		assertSame(tea.productCategories.get(9L), s.find(RackLink.class, 9L), "the entities of the Map are those of the context");
	}

	@Test
	void aVersionIsGivenAtTheInsertAndCheckedAtEachWrite() {
		Session s = session();
		Customer c = new Customer();
		c.name = "Ada";
		s.begin();
		s.persist(c);
		gateway.answers.add("[{}]");
		s.commit();
		assertEquals(0L, c.version);
		assertEquals(0, gateway.data.get(0).get("w0").get("version").asInt());
		s.begin();
		c.name = "Ada L.";
		gateway.answers.add("[1]");
		s.commit();
		String script = gateway.asked.get(1);
		assertTrue(script.contains("r0 = orm.execute(\"Customers.update().filter(p => p.id == id && p.version == readVersion)\", w0);"), script);
		assertTrue(script.contains("if (r0 == 0) { throw {status: 409, name: \"OptimisticLockError\", index: 0}; }"), script);
		assertEquals(0, gateway.data.get(1).get("w0").get("readVersion").asInt());
		assertEquals(1, gateway.data.get(1).get("w0").get("version").asInt());
		assertEquals(1L, c.version, "the version written, in the entity");
		s.begin();
		s.lock(c, true);
		gateway.answers.add("[1]");
		s.commit();
		assertTrue(gateway.asked.get(2).contains("Customers.update().filter(p => p.id == id && p.version == readVersion)"), gateway.asked.get(2));
		assertEquals(2, gateway.data.get(2).get("w0").get("version").asInt());
		assertEquals(2L, c.version, "OPTIMISTIC_FORCE_INCREMENT");
	}

	@Test
	void aMergeOfACopyOfAnotherVersionIsAConflict() {
		Session s = session();
		Customer stale = new Customer();
		stale.id = java.util.UUID.fromString("00000000-0000-0000-0000-000000000001");
		stale.name = "Ada";
		stale.version = 3L;
		// the entity is at the version 4: another transaction changed it after the copy was read
		gateway.answers.add("[{\"id\":\"00000000-0000-0000-0000-000000000001\",\"name\":\"Ada\",\"version\":4}]");
		s.begin();
		PersistenceError e = assertThrows(PersistenceError.class, () -> s.merge(stale));
		assertEquals(PersistenceError.Kind.OPTIMISTIC_LOCK, e.kind());
		s.rollback();
		stale.version = 4L;
		gateway.answers.add("[{\"id\":\"00000000-0000-0000-0000-000000000001\",\"name\":\"Ada\",\"version\":4}]");
		s.begin();
		assertEquals(4L, s.merge(stale).version);
		s.rollback();
	}

	@Test
	void whatTheInsertGivesFillsWhatTheEntityLeftNull() {
		Session s = session();
		Customer c = new Customer();
		c.name = "Ada";
		s.begin();
		s.persist(c);
		gateway.answers.add("[{\"id\":\"" + c.id + "\",\"name\":\"Ada\",\"status\":\"ACTIVE\",\"version\":0}]");
		s.commit();
		assertEquals(Status.ACTIVE, c.status, "the default of the schema, in the entity");
		s.begin();
		s.commit();
		assertEquals(1, gateway.asked.size(), "and in its snapshot: nothing to update");
	}
}
