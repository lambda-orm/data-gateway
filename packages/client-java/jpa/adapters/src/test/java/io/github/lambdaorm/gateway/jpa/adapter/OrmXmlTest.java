package io.github.lambdaorm.gateway.jpa.adapter;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import io.github.lambdaorm.gateway.jpa.core.domain.Callback.Event;
import io.github.lambdaorm.gateway.jpa.core.domain.EntityDescriptor;
import io.github.lambdaorm.gateway.jpa.core.domain.FieldDescriptor;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import org.junit.jupiter.api.Test;

/** orm.xml (P12): what it declares is read as the annotations of the classes */
class OrmXmlTest {
	/** a class without annotations: its orm.xml makes it an entity */
	public static class Plain {
		Integer code;
		String label;
		String cache;
		final List<String> seen = new ArrayList<>();

		void touched() {
			seen.add("touched");
		}
	}

	/** a default listener of the orm.xml */
	public static class Audit {
		static final List<String> SEEN = new ArrayList<>();

		public void before(Object entity) {
			SEEN.add("before " + entity.getClass().getSimpleName());
		}
	}

	/** an entity with annotations the orm.xml changes (its table) or ignores (metadata-complete) */
	@jakarta.persistence.Entity
	@jakarta.persistence.Table(name = "annotated")
	public static class Annotated {
		@jakarta.persistence.Id
		Integer id;
		@jakarta.persistence.Column(name = "by_annotation")
		String name;
	}

	private static final String XML = """
		<entity-mappings xmlns="https://jakarta.ee/xml/ns/persistence/orm" version="3.1">
		  <package>io.github.lambdaorm.gateway.jpa.adapter</package>
		  <persistence-unit-metadata>
		    <persistence-unit-defaults>
		      <entity-listeners>
		        <entity-listener class="OrmXmlTest$Audit"><pre-persist method-name="before"/></entity-listener>
		      </entity-listeners>
		    </persistence-unit-defaults>
		  </persistence-unit-metadata>
		  <named-query name="plain.all"><query>SELECT p FROM OrmXmlTest$Plain p</query></named-query>
		  <entity class="OrmXmlTest$Plain" name="Plain">
		    <table name="T_PLAIN"/>
		    <pre-persist method-name="touched"/>
		    <attributes>
		      <id name="code"><column name="CODE"/></id>
		      <basic name="label"><column name="LABEL_TEXT" length="40"/></basic>
		      <transient name="cache"/>
		    </attributes>
		  </entity>
		  <entity class="OrmXmlTest$Annotated" metadata-complete="true">
		    <table name="T_ANNOTATED"/>
		    <attributes><id name="id"/></attributes>
		  </entity>
		</entity-mappings>
		""";

	private static OrmXml xml() throws IOException {
		Path file = Files.createTempFile("orm", ".xml");
		Files.writeString(file, XML);
		return OrmXml.read(List.of(file.toUri().toURL()));
	}

	@Test
	void aClassWithoutAnnotationsIsTheEntityItsXmlSays() throws IOException {
		OrmXml xml = xml();
		assertEquals(List.of(Plain.class.getName(), Annotated.class.getName()), xml.classNames());
		JakartaAnnotations annotations = new JakartaAnnotations(List.of(Plain.class, Annotated.class)).xml(xml);
		EntityDescriptor plain = annotations.describe(Plain.class);
		assertNotNull(plain);
		assertEquals("Plain", plain.name());
		assertEquals("T_PLAIN", plain.table().table());
		List<String> names = plain.fields().stream().map(FieldDescriptor::name).toList();
		assertTrue(names.contains("code") && names.contains("label"), names.toString());
		assertFalse(names.contains("cache"), names.toString());
		FieldDescriptor label = plain.fields().stream().filter(f -> f.name().equals("label")).findFirst().orElseThrow();
		assertEquals("LABEL_TEXT", label.mapping().column());
		assertEquals(40, label.mapping().length());
	}

	@Test
	void metadataCompleteIgnoresTheAnnotationsOfTheClass() throws IOException {
		JakartaAnnotations annotations = new JakartaAnnotations(List.of(Annotated.class)).xml(xml());
		EntityDescriptor annotated = annotations.describe(Annotated.class);
		assertEquals("T_ANNOTATED", annotated.table().table());
		FieldDescriptor name = annotated.fields().stream().filter(f -> f.name().equals("name")).findFirst().orElseThrow();
		assertNull(name.mapping().column(), "the @Column of the class doesn't count");
	}

	@Test
	void theDefaultListenersAndTheCallbacksTheXmlNames() throws Exception {
		JakartaAnnotations annotations = new JakartaAnnotations(List.of(Plain.class)).xml(xml());
		var callbacks = annotations.callbacks(Plain.class).get(Event.PRE_PERSIST);
		assertEquals(2, callbacks.size());
		Plain p = new Plain();
		Audit.SEEN.clear();
		for (var c : callbacks) c.invoke(p);
		assertEquals(List.of("before Plain"), Audit.SEEN);
		assertEquals(List.of("touched"), p.seen);
	}

	@Test
	void itsNamedQueries() throws IOException {
		OrmXml xml = xml();
		assertEquals("plain.all", xml.queries.get(0).name());
		assertEquals("SELECT p FROM OrmXmlTest$Plain p", xml.queries.get(0).query());
	}
}
