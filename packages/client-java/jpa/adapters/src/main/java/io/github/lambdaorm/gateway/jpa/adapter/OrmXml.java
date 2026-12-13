package io.github.lambdaorm.gateway.jpa.adapter;

import io.github.lambdaorm.gateway.jpa.core.domain.Callback.Event;
import io.github.lambdaorm.gateway.jpa.core.domain.PersistenceError;
import jakarta.persistence.Access;
import jakarta.persistence.AttributeOverride;
import jakarta.persistence.AttributeOverrides;
import jakarta.persistence.Basic;
import jakarta.persistence.Cacheable;
import jakarta.persistence.CascadeType;
import jakarta.persistence.CollectionTable;
import jakarta.persistence.Column;
import jakarta.persistence.Convert;
import jakarta.persistence.Converter;
import jakarta.persistence.DiscriminatorColumn;
import jakarta.persistence.DiscriminatorValue;
import jakarta.persistence.ElementCollection;
import jakarta.persistence.Embeddable;
import jakarta.persistence.Embedded;
import jakarta.persistence.EmbeddedId;
import jakarta.persistence.Entity;
import jakarta.persistence.Enumerated;
import jakarta.persistence.ExcludeDefaultListeners;
import jakarta.persistence.ExcludeSuperclassListeners;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.Id;
import jakarta.persistence.IdClass;
import jakarta.persistence.Inheritance;
import jakarta.persistence.JoinColumn;
import jakarta.persistence.JoinColumns;
import jakarta.persistence.JoinTable;
import jakarta.persistence.Lob;
import jakarta.persistence.ManyToMany;
import jakarta.persistence.ManyToOne;
import jakarta.persistence.MapKey;
import jakarta.persistence.MapKeyColumn;
import jakarta.persistence.MappedSuperclass;
import jakarta.persistence.NamedStoredProcedureQuery;
import jakarta.persistence.OneToMany;
import jakarta.persistence.OneToOne;
import jakarta.persistence.OrderBy;
import jakarta.persistence.OrderColumn;
import jakarta.persistence.QueryHint;
import jakarta.persistence.SequenceGenerator;
import jakarta.persistence.StoredProcedureParameter;
import jakarta.persistence.Table;
import jakarta.persistence.TableGenerator;
import jakarta.persistence.Temporal;
import jakarta.persistence.Transient;
import jakarta.persistence.Version;
import java.io.InputStream;
import java.lang.annotation.Annotation;
import java.net.URL;
import java.net.URLConnection;
import java.util.ArrayList;
import java.util.EnumMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import javax.xml.XMLConstants;
import javax.xml.parsers.DocumentBuilderFactory;
import org.w3c.dom.Document;
import org.w3c.dom.Element;
import org.w3c.dom.NamedNodeMap;
import org.w3c.dom.Node;

/**
 * The orm.xml of a unit (P12, §3.6 of the analysis): {@code META-INF/orm.xml} and the {@code <mapping-file>} of the
 * unit, versions 2.2 to 3.2. What they declare of a class or of one of its attributes is read as its annotations, over
 * those of the class ({@code metadata-complete}: instead of them; {@code xml-mapping-metadata-complete}: for every class);
 * besides, the classes they declare (without {@code @Entity}), the defaults of the unit (its access, cascade-persist,
 * its default listeners), the listeners and callbacks of each class and the named queries.
 */
final class OrmXml {
	/** What an orm.xml says of a class */
	static final class Declared {
		final String kind;
		final boolean metadataComplete;
		final Map<Class<? extends Annotation>, Annotation> annotations = new LinkedHashMap<>();
		final Map<String, Map<Class<? extends Annotation>, Annotation>> attributes = new LinkedHashMap<>();
		/** its listeners ({@code <entity-listeners>}), null when it doesn't declare them */
		List<Listener> listeners;
		/** its callback methods ({@code <pre-persist method-name>}…) */
		final Map<Event, String> callbacks = new EnumMap<>(Event.class);

		Declared(String kind, boolean metadataComplete) {
			this.kind = kind;
			this.metadataComplete = metadataComplete;
		}
	}

	/** A listener the XML declares: its class and its callback methods there (others by their annotations) */
	record Listener(Class<?> type, Map<Event, String> methods) {
	}

	/** A named query of the XML */
	record Query(String name, String query, Map<String, Object> hints, String lockMode) {
	}

	final Map<String, Declared> classes = new LinkedHashMap<>();
	final List<Listener> defaultListeners = new ArrayList<>();
	final List<Query> queries = new ArrayList<>();
	/** the named calls of procedures ({@code <named-stored-procedure-query>}, of the unit or of a class) */
	final List<NamedStoredProcedureQuery> procedures = new ArrayList<>();
	/** the sequence generators of the unit ({@code <sequence-generator>} of the root) */
	final List<SequenceGenerator> sequenceGenerators = new ArrayList<>();
	boolean complete;
	String access;
	boolean cascadePersist;

	private static final Map<String, Event> EVENTS = Map.of("pre-persist", Event.PRE_PERSIST, "post-persist", Event.POST_PERSIST, "pre-remove",
		Event.PRE_REMOVE, "post-remove", Event.POST_REMOVE, "pre-update", Event.PRE_UPDATE, "post-update", Event.POST_UPDATE, "post-load",
		Event.POST_LOAD);

	/** @return whether it declares nothing */
	boolean empty() {
		return classes.isEmpty() && defaultListeners.isEmpty() && queries.isEmpty() && procedures.isEmpty() && sequenceGenerators.isEmpty() && !complete
			&& access == null && !cascadePersist;
	}

	/**
	 * The orm.xml of a unit: the {@code META-INF/orm.xml} of the place of its persistence.xml (its jar, or its folder),
	 * then its mapping files, at the root of that place or in the class path.
	 *
	 * @param root the root of the unit (the jar or the folder that has META-INF/persistence.xml), or null
	 * @param mappingFiles its {@code <mapping-file>}
	 * @param loader the class loader of the unit
	 * @return the files there are
	 */
	static List<URL> files(URL root, List<String> mappingFiles, ClassLoader loader) {
		List<URL> files = new ArrayList<>();
		List<String> names = new ArrayList<>();
		names.add("META-INF/orm.xml");
		for (String m : mappingFiles) {
			if (!names.contains(m)) names.add(m);
		}
		for (String name : names) {
			URL found = null;
			if (root != null) {
				try {
					URL candidate = java.net.URI.create(root.toString() + name).toURL();
					URLConnection c = candidate.openConnection();
					c.setUseCaches(false);
					c.getInputStream().close();
					found = candidate;
				} catch (Exception e) {
					found = null;
				}
			}
			if (found == null && !name.equals("META-INF/orm.xml")) found = loader.getResource(name);
			if (found != null) files.add(found);
		}
		return files;
	}

	/**
	 * @param persistenceXml the URL of a META-INF/persistence.xml
	 * @return the root of its unit (the place that has its META-INF)
	 */
	static URL root(URL persistenceXml) {
		if (persistenceXml == null) return null;
		try {
			String text = persistenceXml.toString();
			int i = text.lastIndexOf("META-INF/persistence.xml");
			return i < 0 ? null : java.net.URI.create(text.substring(0, i)).toURL();
		} catch (Exception e) {
			return null;
		}
	}

	/** @return the classes it declares (entities, mapped superclasses, embeddables) */
	List<String> classNames() {
		return new ArrayList<>(classes.keySet());
	}

	/**
	 * @param files the orm.xml of a unit, in order
	 * @return what they declare
	 */
	static OrmXml read(List<URL> files) {
		OrmXml xml = new OrmXml();
		for (URL file : files) {
			try {
				xml.add(parse(file));
			} catch (PersistenceError e) {
				throw e;
			} catch (Exception e) {
				throw new PersistenceError(PersistenceError.Kind.MODEL, "the mapping file " + file + " can't be read: " + e.getMessage(), 0, e);
			}
		}
		return xml;
	}

	private static Document parse(URL file) throws Exception {
		DocumentBuilderFactory factory = DocumentBuilderFactory.newInstance();
		factory.setNamespaceAware(true);
		factory.setFeature(XMLConstants.FEATURE_SECURE_PROCESSING, true);
		factory.setFeature("http://apache.org/xml/features/disallow-doctype-decl", true);
		factory.setExpandEntityReferences(false);
		URLConnection connection = file.openConnection();
		connection.setUseCaches(false);
		try (InputStream in = connection.getInputStream()) {
			return factory.newDocumentBuilder().parse(in);
		}
	}

	private static List<Element> children(Element e, String name) {
		List<Element> out = new ArrayList<>();
		for (Node n = e.getFirstChild(); n != null; n = n.getNextSibling()) {
			if (n instanceof Element c && (name == null || name.equals(c.getLocalName()))) out.add(c);
		}
		return out;
	}

	private static Element child(Element e, String name) {
		List<Element> list = children(e, name);
		return list.isEmpty() ? null : list.get(0);
	}

	private static String text(Element e, String name) {
		Element c = child(e, name);
		return c == null ? null : c.getTextContent().trim();
	}

	/** {@code referenced-column-name} → {@code referencedColumnName} */
	private static String camel(String xml) {
		StringBuilder out = new StringBuilder();
		boolean up = false;
		for (char c : xml.toCharArray()) {
			if (c == '-') {
				up = true;
			} else {
				out.append(up ? Character.toUpperCase(c) : c);
				up = false;
			}
		}
		return out.toString();
	}

	/** the attributes of an element, by the names of the methods of its annotation */
	private static Map<String, Object> attributes(Element e) {
		Map<String, Object> values = new LinkedHashMap<>();
		NamedNodeMap all = e.getAttributes();
		for (int i = 0; i < all.getLength(); i++) {
			Node a = all.item(i);
			if (a.getLocalName() != null && !a.getNodeName().startsWith("xmlns")) values.put(camel(a.getLocalName()), a.getNodeValue());
		}
		return values;
	}

	private static <A extends Annotation> A annotation(Class<A> type, Map<String, Object> values) {
		return XmlAnnotations.of(type, values);
	}

	private void add(Document document) {
		Element root = document.getDocumentElement();
		String pkg = text(root, "package");
		Element unit = child(root, "persistence-unit-metadata");
		if (unit != null) {
			if (child(unit, "xml-mapping-metadata-complete") != null) complete = true;
			Element defaults = child(unit, "persistence-unit-defaults");
			if (defaults != null) {
				String a = text(defaults, "access");
				if (a != null) access = a;
				if (child(defaults, "cascade-persist") != null) cascadePersist = true;
				Element listeners = child(defaults, "entity-listeners");
				if (listeners != null) defaultListeners.addAll(listeners(listeners, pkg));
			}
		}
		for (Element q : children(root, "named-query")) queries.add(query(q));
		for (Element q : children(root, "named-stored-procedure-query")) procedures.add(procedure(q, pkg));
		for (Element g : children(root, "sequence-generator")) sequenceGenerators.add(annotation(SequenceGenerator.class, attributes(g)));
		// a converter of the unit (auto-apply: to every attribute of its type): read as its @Converter
		for (Element c : children(root, "converter")) {
			Declared d = new Declared("converter", false);
			Map<String, Object> values = new LinkedHashMap<>();
			if (!c.getAttribute("auto-apply").isEmpty()) values.put("autoApply", c.getAttribute("auto-apply"));
			d.annotations.put(Converter.class, annotation(Converter.class, values));
			classes.put(qualified(c.getAttribute("class"), pkg), d);
		}
		for (String kind : List.of("mapped-superclass", "entity", "embeddable")) {
			for (Element e : children(root, kind)) declare(kind, e, pkg);
		}
	}

	private static String qualified(String name, String pkg) {
		if (name == null || name.isEmpty()) return name;
		return name.contains(".") || pkg == null || pkg.isEmpty() ? name : pkg + "." + name;
	}

	private static Class<?> load(String name) {
		try {
			return Class.forName(name, false, Thread.currentThread().getContextClassLoader());
		} catch (ClassNotFoundException e) {
			throw new PersistenceError(PersistenceError.Kind.MODEL, "orm.xml: the class " + name + " is not there");
		}
	}

	private List<Listener> listeners(Element listeners, String pkg) {
		List<Listener> out = new ArrayList<>();
		for (Element l : children(listeners, "entity-listener")) out.add(new Listener(load(qualified(l.getAttribute("class"), pkg)), callbacks(l)));
		return out;
	}

	private static Map<Event, String> callbacks(Element e) {
		Map<Event, String> methods = new EnumMap<>(Event.class);
		EVENTS.forEach((element, event) -> {
			Element c = child(e, element);
			if (c != null) methods.put(event, c.getAttribute("method-name"));
		});
		return methods;
	}

	private static Query query(Element q) {
		Map<String, Object> hints = new LinkedHashMap<>();
		for (Element h : children(q, "hint")) hints.put(h.getAttribute("name"), h.getAttribute("value"));
		return new Query(q.getAttribute("name"), text(q, "query"), hints, text(q, "lock-mode"));
	}

	/** A {@code <named-stored-procedure-query>} as its annotation: its parameters ({@code class} is their type) */
	private static NamedStoredProcedureQuery procedure(Element q, String pkg) {
		Map<String, Object> values = new LinkedHashMap<>();
		values.put("name", q.getAttribute("name"));
		values.put("procedureName", q.getAttribute("procedure-name"));
		List<StoredProcedureParameter> parameters = new ArrayList<>();
		for (Element p : children(q, "parameter")) {
			Map<String, Object> v = new LinkedHashMap<>();
			if (!p.getAttribute("name").isEmpty()) v.put("name", p.getAttribute("name"));
			if (!p.getAttribute("mode").isEmpty()) v.put("mode", p.getAttribute("mode"));
			if (!p.getAttribute("class").isEmpty()) v.put("type", qualified(p.getAttribute("class"), pkg));
			parameters.add(annotation(StoredProcedureParameter.class, v));
		}
		values.put("parameters", parameters);
		List<String> resultClasses = new ArrayList<>();
		for (Element r : children(q, "result-class")) resultClasses.add(qualified(r.getTextContent().trim(), pkg));
		values.put("resultClasses", resultClasses);
		List<String> mappings = new ArrayList<>();
		for (Element r : children(q, "result-set-mapping")) mappings.add(r.getTextContent().trim());
		values.put("resultSetMappings", mappings);
		List<QueryHint> hints = new ArrayList<>();
		for (Element h : children(q, "hint")) hints.add(annotation(QueryHint.class, Map.of("name", h.getAttribute("name"), "value", h.getAttribute("value"))));
		values.put("hints", hints);
		return annotation(NamedStoredProcedureQuery.class, values);
	}

	private void declare(String kind, Element e, String pkg) {
		String name = qualified(e.getAttribute("class"), pkg);
		Declared d = new Declared(kind, "true".equals(e.getAttribute("metadata-complete")));
		Map<Class<? extends Annotation>, Annotation> a = d.annotations;
		switch (kind) {
			case "entity" -> {
				Map<String, Object> values = new LinkedHashMap<>();
				if (!e.getAttribute("name").isEmpty()) values.put("name", e.getAttribute("name"));
				a.put(Entity.class, annotation(Entity.class, values));
			}
			case "mapped-superclass" -> a.put(MappedSuperclass.class, annotation(MappedSuperclass.class, Map.of()));
			default -> a.put(Embeddable.class, annotation(Embeddable.class, Map.of()));
		}
		if (!e.getAttribute("access").isEmpty()) a.put(Access.class, annotation(Access.class, Map.of("value", e.getAttribute("access"))));
		if (!e.getAttribute("cacheable").isEmpty()) a.put(Cacheable.class, annotation(Cacheable.class, Map.of("value", e.getAttribute("cacheable"))));
		Element table = child(e, "table");
		if (table != null) a.put(Table.class, annotation(Table.class, attributes(table)));
		Element idClass = child(e, "id-class");
		if (idClass != null) a.put(IdClass.class, annotation(IdClass.class, Map.of("value", qualified(idClass.getAttribute("class"), pkg))));
		Element inheritance = child(e, "inheritance");
		if (inheritance != null) a.put(Inheritance.class, annotation(Inheritance.class, attributes(inheritance)));
		String discriminatorValue = text(e, "discriminator-value");
		if (discriminatorValue != null) a.put(DiscriminatorValue.class, annotation(DiscriminatorValue.class, Map.of("value", discriminatorValue)));
		Element discriminator = child(e, "discriminator-column");
		if (discriminator != null) a.put(DiscriminatorColumn.class, annotation(DiscriminatorColumn.class, attributes(discriminator)));
		if (child(e, "exclude-default-listeners") != null) a.put(ExcludeDefaultListeners.class, annotation(ExcludeDefaultListeners.class, Map.of()));
		if (child(e, "exclude-superclass-listeners") != null) {
			a.put(ExcludeSuperclassListeners.class, annotation(ExcludeSuperclassListeners.class, Map.of()));
		}
		List<AttributeOverride> overrides = new ArrayList<>();
		for (Element o : children(e, "attribute-override")) overrides.add(override(o));
		if (!overrides.isEmpty()) a.put(AttributeOverrides.class, annotation(AttributeOverrides.class, Map.of("value", overrides)));
		Element listeners = child(e, "entity-listeners");
		if (listeners != null) d.listeners = listeners(listeners, pkg);
		d.callbacks.putAll(callbacks(e));
		for (Element q : children(e, "named-query")) queries.add(query(q));
		for (Element q : children(e, "named-stored-procedure-query")) procedures.add(procedure(q, pkg));
		Element sequence = child(e, "sequence-generator");
		if (sequence != null) a.put(SequenceGenerator.class, annotation(SequenceGenerator.class, attributes(sequence)));
		Element tableGenerator = child(e, "table-generator");
		if (tableGenerator != null) a.put(TableGenerator.class, annotation(TableGenerator.class, attributes(tableGenerator)));
		Element attributes = child(e, "attributes");
		if (attributes != null) {
			for (Element at : children(attributes, null)) attribute(d, at, pkg);
		}
		classes.put(name, d);
	}

	private static AttributeOverride override(Element o) {
		Map<String, Object> values = new LinkedHashMap<>();
		values.put("name", o.getAttribute("name"));
		Element column = child(o, "column");
		if (column != null) values.put("column", annotation(Column.class, attributes(column)));
		return annotation(AttributeOverride.class, values);
	}

	private static List<JoinColumn> joinColumns(Element e, String name) {
		List<JoinColumn> out = new ArrayList<>();
		for (Element j : children(e, name)) out.add(annotation(JoinColumn.class, attributes(j)));
		return out;
	}

	private static List<String> cascade(Element e) {
		Element c = child(e, "cascade");
		List<String> out = new ArrayList<>();
		if (c == null) return out;
		for (Element t : children(c, null)) {
			String type = t.getLocalName().substring("cascade-".length()).toUpperCase(Locale.ROOT);
			out.add(CascadeType.valueOf(type).name());
		}
		return out;
	}

	private void attribute(Declared d, Element at, String pkg) {
		String kind = at.getLocalName();
		String name = at.getAttribute("name");
		Map<Class<? extends Annotation>, Annotation> a = d.attributes.computeIfAbsent(name, k -> new LinkedHashMap<>());
		Map<String, Object> own = attributes(at);
		own.remove("name");
		if (own.containsKey("targetEntity")) own.put("targetEntity", qualified((String) own.get("targetEntity"), pkg));
		if (own.containsKey("targetClass")) own.put("targetClass", qualified((String) own.get("targetClass"), pkg));
		own.remove("access");
		switch (kind) {
			case "id" -> a.put(Id.class, annotation(Id.class, Map.of()));
			case "embedded-id" -> a.put(EmbeddedId.class, annotation(EmbeddedId.class, Map.of()));
			case "basic" -> a.put(Basic.class, annotation(Basic.class, own));
			case "version" -> a.put(Version.class, annotation(Version.class, Map.of()));
			case "transient" -> a.put(Transient.class, annotation(Transient.class, Map.of()));
			case "embedded" -> a.put(Embedded.class, annotation(Embedded.class, Map.of()));
			case "many-to-one" -> {
				own.put("cascade", cascade(at));
				a.put(ManyToOne.class, annotation(ManyToOne.class, own));
			}
			case "one-to-one" -> {
				own.put("cascade", cascade(at));
				a.put(OneToOne.class, annotation(OneToOne.class, own));
			}
			case "one-to-many" -> {
				own.put("cascade", cascade(at));
				a.put(OneToMany.class, annotation(OneToMany.class, own));
			}
			case "many-to-many" -> {
				own.put("cascade", cascade(at));
				a.put(ManyToMany.class, annotation(ManyToMany.class, own));
			}
			case "element-collection" -> a.put(ElementCollection.class, annotation(ElementCollection.class, own));
			default -> {
				return;
			}
		}
		Element column = child(at, "column");
		if (column != null) a.put(Column.class, annotation(Column.class, attributes(column)));
		String temporal = text(at, "temporal");
		if (temporal != null) a.put(Temporal.class, annotation(Temporal.class, Map.of("value", temporal)));
		String enumerated = text(at, "enumerated");
		if (enumerated != null) a.put(Enumerated.class, annotation(Enumerated.class, Map.of("value", enumerated)));
		if (child(at, "lob") != null) a.put(Lob.class, annotation(Lob.class, Map.of()));
		Element generated = child(at, "generated-value");
		if (generated != null) a.put(GeneratedValue.class, annotation(GeneratedValue.class, attributes(generated)));
		Element sequence = child(at, "sequence-generator");
		if (sequence != null) a.put(SequenceGenerator.class, annotation(SequenceGenerator.class, attributes(sequence)));
		Element tableGenerator = child(at, "table-generator");
		if (tableGenerator != null) a.put(TableGenerator.class, annotation(TableGenerator.class, attributes(tableGenerator)));
		Element convert = child(at, "convert");
		if (convert != null) {
			Map<String, Object> values = attributes(convert);
			if (values.containsKey("converter")) values.put("converter", qualified((String) values.get("converter"), pkg));
			a.put(Convert.class, annotation(Convert.class, values));
		}
		List<JoinColumn> joins = joinColumns(at, "join-column");
		if (joins.size() == 1) a.put(JoinColumn.class, joins.get(0));
		if (joins.size() > 1) a.put(JoinColumns.class, annotation(JoinColumns.class, Map.of("value", joins)));
		Element joinTable = child(at, "join-table");
		if (joinTable != null) {
			Map<String, Object> values = attributes(joinTable);
			values.put("joinColumns", joinColumns(joinTable, "join-column"));
			values.put("inverseJoinColumns", joinColumns(joinTable, "inverse-join-column"));
			a.put(JoinTable.class, annotation(JoinTable.class, values));
		}
		Element collectionTable = child(at, "collection-table");
		if (collectionTable != null) {
			Map<String, Object> values = attributes(collectionTable);
			values.put("joinColumns", joinColumns(collectionTable, "join-column"));
			a.put(CollectionTable.class, annotation(CollectionTable.class, values));
		}
		Element orderBy = child(at, "order-by");
		if (orderBy != null) a.put(OrderBy.class, annotation(OrderBy.class, Map.of("value", orderBy.getTextContent().trim())));
		Element orderColumn = child(at, "order-column");
		if (orderColumn != null) a.put(OrderColumn.class, annotation(OrderColumn.class, attributes(orderColumn)));
		Element mapKey = child(at, "map-key");
		if (mapKey != null) a.put(MapKey.class, annotation(MapKey.class, attributes(mapKey)));
		Element mapKeyColumn = child(at, "map-key-column");
		if (mapKeyColumn != null) a.put(MapKeyColumn.class, annotation(MapKeyColumn.class, attributes(mapKeyColumn)));
		List<AttributeOverride> overrides = new ArrayList<>();
		for (Element o : children(at, "attribute-override")) overrides.add(override(o));
		if (!overrides.isEmpty()) a.put(AttributeOverrides.class, annotation(AttributeOverrides.class, Map.of("value", overrides)));
	}
}
