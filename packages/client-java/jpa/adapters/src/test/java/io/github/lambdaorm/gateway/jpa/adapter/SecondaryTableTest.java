package io.github.lambdaorm.gateway.jpa.adapter;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

import io.github.lambdaorm.gateway.jpa.core.application.Session;
import io.github.lambdaorm.gateway.jpa.core.application.SessionFactory;
import io.github.lambdaorm.gateway.jpa.core.domain.EntityDescriptor;
import io.github.lambdaorm.gateway.jpa.core.domain.EntityModel;
import io.github.lambdaorm.gateway.jpa.core.domain.Scope;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.Id;
import jakarta.persistence.PrimaryKeyJoinColumn;
import jakarta.persistence.SecondaryTable;
import java.util.List;
import org.junit.jupiter.api.Test;

/** A secondary table: some fields in another entity of λORM, a row per entity by its key, read and written with it */
class SecondaryTableTest {
	@Entity(name = "Items")
	@SecondaryTable(name = "ItemDetails", pkJoinColumns = @PrimaryKeyJoinColumn(name = "ITEM_ID"))
	public static class Item {
		@Id
		@GeneratedValue
		Long id;
		String name;
		@Column(table = "ItemDetails")
		String whouse;
	}

	static final String DOMAIN = """
		[{"name":"Items","primaryKey":["id"],"properties":[{"name":"id","type":"integer","autoIncrement":true},{"name":"name"}],
		  "relations":[{"name":"itemDetails","type":"oneToOne","from":"id","entity":"ItemDetails","to":"id"}]},
		 {"name":"ItemDetails","primaryKey":["id"],"properties":[{"name":"id","type":"integer"},{"name":"whouse"}],
		  "relations":[{"name":"item","type":"oneToOne","from":"id","entity":"Items","to":"id"}]}]
		""";

	final MappingTest.Memory gateway = new MappingTest.Memory(DOMAIN);

	Session session() {
		List<Class<?>> classes = List.of(Item.class);
		return SessionFactory.create(gateway, new JakartaAnnotations(classes), classes, Scope.none()).open();
	}

	@Test
	void itsRowIsInsertedAfterTheEntityWithItsKey() {
		Session s = session();
		Item tea = new Item();
		tea.name = "tea";
		tea.whouse = "north";
		s.begin();
		s.persist(tea);
		gateway.answers.add("[{\"id\":1,\"name\":\"tea\"},{\"id\":1,\"whouse\":\"north\"}]");
		s.commit();
		String script = gateway.asked.get(0);
		assertTrue(script.indexOf("Items.insert()") < script.indexOf("ItemDetails.insert()"), script);
		assertTrue(script.contains("w1.id = r0.id;"), script);
		assertFalse(gateway.data.get(0).get("w0").has("whouse"), gateway.data.get(0).toString());
		assertEquals("north", gateway.data.get(0).get("w1").get("whouse").asText());
	}

	@Test
	void itIsReadWithTheEntityAndWrittenAgainWhenItChanges() {
		gateway.answers.add("[{\"id\":1,\"name\":\"tea\",\"itemDetails\":{\"id\":1,\"whouse\":\"north\"}}]");
		Session s = session();
		Item tea = s.find(Item.class, 1L);
		assertEquals("Items.filter(p => p.id == key).include(p => p.itemDetails)", gateway.asked.get(0));
		assertEquals("north", tea.whouse);
		// unchanged: nothing written
		s.begin();
		s.commit();
		assertEquals(1, gateway.asked.size(), gateway.asked.toString());
		s.begin();
		tea.whouse = "south";
		gateway.answers.add("[1,1,{\"id\":1,\"whouse\":\"south\"}]");
		s.commit();
		String script = gateway.asked.get(1);
		assertTrue(script.contains("ItemDetails.delete().filter(p => p.id == k0)"), script);
		assertTrue(script.contains("ItemDetails.insert()"), script);
		assertFalse(gateway.data.get(1).toString().contains("\"whouse\":\"south\",\"name\""), gateway.data.get(1).toString());
	}

	@Test
	void theSchemaHasItsEntityWithTheKeyOfTheEntity() {
		var g = SchemaGeneration.generate(List.of(Item.class), "default");
		assertTrue(g.notes().isEmpty(), String.join("\n", g.notes()));
		String yaml = g.yaml();
		assertTrue(yaml.contains("name: ItemDetails"), yaml);
		assertTrue(yaml.contains("type: oneToOne"), yaml);
		assertTrue(yaml.contains("mapping: ITEM_ID"), yaml);
		// the model of the classes on the schema generated (λORM completes the relation back)
		JakartaAnnotations annotations = new JakartaAnnotations(List.of(Item.class));
		EntityDescriptor d = annotations.describe(Item.class);
		EntityModel model = EntityModel.of(List.of(d), SchemaGenerationTest.domain(g.schema()));
		assertEquals(1, model.get(Item.class).secondaries().size());
	}
}
