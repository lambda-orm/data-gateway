package io.github.lambdaorm.gateway.jpa.adapter;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertSame;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import io.github.lambdaorm.gateway.jpa.core.application.SessionFactory;
import io.github.lambdaorm.gateway.jpa.core.domain.Scope;
import jakarta.persistence.metamodel.Attribute.PersistentAttributeType;
import jakarta.persistence.metamodel.EntityType;
import jakarta.persistence.metamodel.ListAttribute;
import jakarta.persistence.metamodel.Metamodel;
import jakarta.persistence.metamodel.PluralAttribute;
import jakarta.persistence.metamodel.SingularAttribute;
import jakarta.persistence.metamodel.Type.PersistenceType;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.Test;

/** The Metamodel (§3.3 of the analysis): the model of JPA of the unit, as Spring Data and Criteria read it */
class MetamodelTest {
	static Metamodel metamodel() {
		List<Class<?>> classes = List.of(MappingTest.Customer.class, MappingTest.Address.class, MappingTest.SkuConverter.class, MappingTest.OrderLine.class,
			MappingTest.Shipment.class, MappingTest.Product.class, MappingTest.Category.class);
		SessionFactory sessions = SessionFactory.create(new MappingTest.Memory(MappingTest.DOMAIN), new JakartaAnnotations(classes), classes, Scope.none());
		return new GatewayMetamodel(sessions.entityModel());
	}

	@Test
	void theIdsAsSpringDataReadsThem() {
		Metamodel m = metamodel();
		EntityType<MappingTest.Customer> customer = m.entity(MappingTest.Customer.class);
		assertEquals("Customers", customer.getName());
		assertTrue(customer.hasSingleIdAttribute());
		assertEquals(UUID.class, customer.getIdType().getJavaType());
		SingularAttribute<? super MappingTest.Customer, UUID> id = customer.getId(UUID.class);
		assertTrue(id.isId());
		assertTrue(customer.hasVersionAttribute());
		assertTrue(customer.getVersion(Long.class).isVersion());

		EntityType<MappingTest.OrderLine> line = m.entity(MappingTest.OrderLine.class);
		assertTrue(line.hasSingleIdAttribute(), "an @EmbeddedId is one attribute");
		assertEquals(PersistenceType.EMBEDDABLE, line.getIdType().getPersistenceType());
		assertEquals(MappingTest.LineId.class, line.getIdType().getJavaType());

		EntityType<MappingTest.Shipment> shipment = m.entity(MappingTest.Shipment.class);
		assertFalse(shipment.hasSingleIdAttribute(), "an @IdClass");
		assertEquals(3, shipment.getIdClassAttributes().size());
		assertEquals(MappingTest.ShipmentId.class, shipment.getIdType().getJavaType());
		assertThrows(IllegalArgumentException.class, () -> shipment.getId(Long.class));
	}

	@Test
	void theAttributesAndTheirKinds() {
		Metamodel m = metamodel();
		EntityType<MappingTest.Customer> customer = m.entity(MappingTest.Customer.class);
		assertEquals(PersistentAttributeType.EMBEDDED, customer.getAttribute("address").getPersistentAttributeType());
		assertEquals(PersistenceType.EMBEDDABLE, m.embeddable(MappingTest.Address.class).getPersistenceType());
		assertEquals(PersistenceType.EMBEDDABLE, m.embeddable(MappingTest.Geo.class).getPersistenceType(), "a record inside an embeddable");
		assertEquals(PersistentAttributeType.BASIC, customer.getAttribute("sku").getPersistentAttributeType());

		EntityType<MappingTest.Product> product = m.entity(MappingTest.Product.class);
		ListAttribute<? super MappingTest.Product, MappingTest.Category> categories = product.getList("categories", MappingTest.Category.class);
		assertEquals(PersistentAttributeType.MANY_TO_MANY, categories.getPersistentAttributeType());
		assertEquals(PluralAttribute.CollectionType.LIST, categories.getCollectionType());
		assertSame(m.entity(MappingTest.Category.class), categories.getElementType());
		assertTrue(categories.isAssociation() && categories.isCollection());

		EntityType<MappingTest.Shipment> shipment = m.entity(MappingTest.Shipment.class);
		assertEquals(PersistentAttributeType.MANY_TO_ONE, shipment.getAttribute("line").getPersistentAttributeType());
		assertSame(m.entity(MappingTest.OrderLine.class), shipment.getSingularAttribute("line").getType());
		assertThrows(IllegalArgumentException.class, () -> customer.getAttribute("nothing"));
		assertThrows(IllegalArgumentException.class, () -> m.entity(MappingTest.Address.class), "an embeddable is not an entity");
	}

	@Test
	void theStaticMetamodelIsFilled() {
		GatewayMetamodel m = (GatewayMetamodel) metamodel();
		m.populateStatic();
		assertSame(m.entity(MappingTest.Customer.class).getAttribute("id"), MappingTest.Customer_.id);
		assertEquals(PersistentAttributeType.EMBEDDED, MappingTest.Customer_.address.getPersistentAttributeType());
	}
}
