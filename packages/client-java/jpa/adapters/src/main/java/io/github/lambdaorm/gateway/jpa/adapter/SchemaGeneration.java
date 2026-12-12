package io.github.lambdaorm.gateway.jpa.adapter;

import io.github.lambdaorm.gateway.jpa.core.application.SchemaGenerator;
import io.github.lambdaorm.gateway.jpa.core.domain.EntityDescriptor;
import io.github.lambdaorm.gateway.jpa.core.domain.PersistenceError;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.Collection;
import java.util.List;
import java.util.Map;

/**
 * The {@code lambdaORM.yaml} of the entity classes of a unit, from their annotations of JPA (P1b of the analysis): its
 * domain and its mapping, to review and push ({@code dgw schema push}, with its preview). It does not touch the
 * gateway. Three ways: this API; {@code generateSchema} of the provider with {@code lambdaorm.gateway.schemaTarget} (the
 * file it writes); and its {@code main}:
 *
 * <pre>
 * java -cp &lt;the application and the provider&gt; io.github.lambdaorm.gateway.jpa.adapter.SchemaGeneration &lt;unit&gt; [file] [--mapping name]
 * </pre>
 */
public final class SchemaGeneration {
	/** the file the generation of the schema writes the lambdaORM.yaml to */
	public static final String TARGET = "lambdaorm.gateway.schemaTarget";
	/** the name of its mapping (default: {@code default}) */
	public static final String MAPPING = "lambdaorm.gateway.schemaMapping";

	private SchemaGeneration() {
	}

	/**
	 * @param classes the classes of the unit (its entities, embeddables, converters)
	 * @param mapping the name of the mapping
	 * @return the schema and what was not generated
	 */
	public static SchemaGenerator.Generated generate(Collection<Class<?>> classes, String mapping) {
		return generate(classes, mapping, (OrmXml) null);
	}

	/**
	 * The schema of some classes and their orm.xml (P12).
	 *
	 * @param classes the classes of the unit
	 * @param mapping the name of the mapping
	 * @param ormXml its orm.xml files (META-INF/orm.xml, its mapping files)
	 * @return the schema and what was not generated
	 */
	public static SchemaGenerator.Generated generate(Collection<Class<?>> classes, String mapping, List<java.net.URL> ormXml) {
		OrmXml xml = ormXml == null || ormXml.isEmpty() ? null : OrmXml.read(ormXml);
		List<Class<?>> all = new ArrayList<>(classes);
		if (xml != null) {
			for (String name : xml.classNames()) {
				if (all.stream().noneMatch(c -> c.getName().equals(name))) all.addAll(Bootstrap.load(List.of(name), Thread.currentThread().getContextClassLoader()));
			}
		}
		return generate(all, mapping, xml);
	}

	static SchemaGenerator.Generated generate(Collection<Class<?>> classes, String mapping, OrmXml xml) {
		JakartaAnnotations annotations = new JakartaAnnotations(classes).xml(xml);
		List<EntityDescriptor> descriptors = new ArrayList<>();
		for (Class<?> c : classes) descriptors.add(annotations.describe(c));
		return SchemaGenerator.generate(descriptors, mapping);
	}

	/**
	 * The schema of a unit of the META-INF/persistence.xml of the class path, written to its target.
	 *
	 * @param unit the name of the unit
	 * @param properties the properties given (they win over those of the unit)
	 * @return false when the unit is not there or has no target ({@code lambdaorm.gateway.schemaTarget})
	 */
	public static boolean toTarget(String unit, Map<?, ?> properties) {
		ClassLoader loader = Thread.currentThread().getContextClassLoader();
		if (loader == null) loader = SchemaGeneration.class.getClassLoader();
		PersistenceXml.Unit u = PersistenceXml.find(unit, loader);
		if (u == null) return false;
		Map<String, Object> all = new java.util.LinkedHashMap<>(u.properties());
		Bootstrap.putAll(all, properties);
		Object target = all.get(TARGET);
		if (target == null || target.toString().isBlank()) return false;
		Object mapping = all.getOrDefault(MAPPING, "default");
		write(generate(Bootstrap.load(u.classes(), loader), mapping.toString()), Path.of(target.toString()));
		return true;
	}

	private static void write(SchemaGenerator.Generated generated, Path file) {
		try {
			if (file.getParent() != null) Files.createDirectories(file.getParent());
			Files.writeString(file, generated.yaml(), StandardCharsets.UTF_8);
		} catch (IOException e) {
			throw new PersistenceError(PersistenceError.Kind.MODEL, "the schema can't be written to " + file + ": " + e.getMessage(), 0, e);
		}
	}

	/**
	 * @param args the unit, the file (else the standard output), {@code --mapping name}
	 */
	public static void main(String[] args) {
		String unit = null;
		String file = null;
		String mapping = "default";
		for (int i = 0; i < args.length; i++) {
			if (args[i].equals("--mapping") && i + 1 < args.length) {
				mapping = args[++i];
			} else if (unit == null) {
				unit = args[i];
			} else {
				file = args[i];
			}
		}
		if (unit == null) {
			System.err.println("usage: SchemaGeneration <unit> [file] [--mapping name]");
			System.exit(2);
		}
		ClassLoader loader = Thread.currentThread().getContextClassLoader();
		PersistenceXml.Unit u = PersistenceXml.find(unit, loader);
		if (u == null) {
			System.err.println("META-INF/persistence.xml has no unit " + unit);
			System.exit(2);
		}
		SchemaGenerator.Generated generated = generate(Bootstrap.load(u.classes(), loader), mapping);
		if (file == null) {
			System.out.print(generated.yaml());
		} else {
			write(generated, Path.of(file));
		}
		generated.notes().forEach(n -> System.err.println("not generated: " + n));
	}
}
