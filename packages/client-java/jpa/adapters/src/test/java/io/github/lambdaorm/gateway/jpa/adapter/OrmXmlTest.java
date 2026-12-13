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

	/** an entity whose converter, sequence and named call of a procedure are in the orm.xml */
	public static class Coded {
		Integer id;
		Boolean active;
	}

	/** a converter without @Converter: the orm.xml declares it, auto-apply */
	public static class YesNo implements jakarta.persistence.AttributeConverter<Boolean, String> {
		@Override
		public String convertToDatabaseColumn(Boolean value) {
			return value == null ? null : value ? "Y" : "N";
		}

		@Override
		public Boolean convertToEntityAttribute(String value) {
			return value == null ? null : "Y".equals(value);
		}
	}

	private static final String MORE = """
		<entity-mappings xmlns="https://jakarta.ee/xml/ns/persistence/orm" version="3.2">
		  <package>io.github.lambdaorm.gateway.jpa.adapter</package>
		  <sequence-generator name="coded" sequence-name="CODED_SEQ"/>
		  <named-stored-procedure-query name="coded.raise" procedure-name="sp_raise">
		    <parameter mode="IN" class="java.lang.Integer"/>
		    <parameter mode="OUT" class="java.lang.String"/>
		    <result-class>OrmXmlTest$Coded</result-class>
		  </named-stored-procedure-query>
		  <converter class="OrmXmlTest$YesNo" auto-apply="true"/>
		  <entity class="OrmXmlTest$Coded">
		    <attributes>
		      <id name="id"><generated-value strategy="SEQUENCE" generator="coded"/></id>
		      <basic name="active"/>
		    </attributes>
		  </entity>
		</entity-mappings>
		""";

	@Test
	void itsConvertersSequencesAndProcedures() throws Exception {
		Path file = Files.createTempFile("orm", ".xml");
		Files.writeString(file, MORE);
		OrmXml xml = OrmXml.read(List.of(file.toUri().toURL()));
		assertTrue(xml.classNames().contains(YesNo.class.getName()), xml.classNames().toString());
		JakartaAnnotations annotations = new JakartaAnnotations(List.of(Coded.class, YesNo.class)).xml(xml);
		EntityDescriptor coded = annotations.describe(Coded.class);
		FieldDescriptor id = coded.fields().stream().filter(f -> f.name().equals("id")).findFirst().orElseThrow();
		assertEquals("CODED_SEQ", id.mapping().sequence());
		FieldDescriptor active = coded.fields().stream().filter(f -> f.name().equals("active")).findFirst().orElseThrow();
		assertNotNull(active.value().converter(), "the converter of the orm.xml applies to its type");
		jakarta.persistence.NamedStoredProcedureQuery raise = xml.procedures.get(0);
		assertEquals("sp_raise", raise.procedureName());
		assertEquals(Integer.class, raise.parameters()[0].type());
		assertEquals(jakarta.persistence.ParameterMode.OUT, raise.parameters()[1].mode());
		assertEquals(Coded.class, raise.resultClasses()[0]);
	}

	@Test
	void itsNamedQueries() throws IOException {
		OrmXml xml = xml();
		assertEquals("plain.all", xml.queries.get(0).name());
		assertEquals("SELECT p FROM OrmXmlTest$Plain p", xml.queries.get(0).query());
	}
}
