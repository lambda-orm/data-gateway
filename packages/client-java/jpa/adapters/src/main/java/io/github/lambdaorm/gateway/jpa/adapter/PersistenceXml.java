package io.github.lambdaorm.gateway.jpa.adapter;

import io.github.lambdaorm.gateway.jpa.core.domain.PersistenceError;
import java.io.InputStream;
import java.net.URL;
import java.net.URLConnection;
import java.util.ArrayList;
import java.util.Enumeration;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import javax.xml.XMLConstants;
import javax.xml.parsers.DocumentBuilder;
import javax.xml.parsers.DocumentBuilderFactory;
import org.w3c.dom.Document;
import org.w3c.dom.Element;
import org.w3c.dom.Node;
import org.w3c.dom.NodeList;

/** The persistence units of the META-INF/persistence.xml of the class path */
public final class PersistenceXml {
	/**
	 * A persistence unit.
	 *
	 * @param name its name
	 * @param provider the class of its provider, or null
	 * @param classes its entity classes
	 * @param properties its properties
	 * @param mappingFiles its {@code <mapping-file>} (orm.xml, P12)
	 * @param file the persistence.xml it is in: its META-INF/orm.xml is next to it
	 */
	public record Unit(String name, String provider, List<String> classes, Map<String, Object> properties, List<String> mappingFiles, URL file) {
	}

	private PersistenceXml() {
	}

	/**
	 * @param name a persistence unit
	 * @param loader where its META-INF/persistence.xml are
	 * @return the unit, or null
	 */
	public static Unit find(String name, ClassLoader loader) {
		try {
			Enumeration<URL> files = loader.getResources("META-INF/persistence.xml");
			while (files.hasMoreElements()) {
				URL file = files.nextElement();
				for (Unit unit : read(file)) {
					if (unit.name().equals(name)) return unit;
				}
			}
			return null;
		} catch (PersistenceError e) {
			throw e;
		} catch (Exception e) {
			throw new PersistenceError(PersistenceError.Kind.MODEL, "META-INF/persistence.xml can't be read: " + e.getMessage(), 0, e);
		}
	}

	static List<Unit> read(URL file) throws Exception {
		DocumentBuilderFactory factory = DocumentBuilderFactory.newInstance();
		factory.setNamespaceAware(true);
		factory.setFeature(XMLConstants.FEATURE_SECURE_PROCESSING, true);
		factory.setFeature("http://apache.org/xml/features/disallow-doctype-decl", true);
		factory.setExpandEntityReferences(false);
		DocumentBuilder builder = factory.newDocumentBuilder();
		Document document;
		// without the cache of jar files: a jar rewritten at the same path (a test, a redeploy) would be read from the one
		// closed before ("invalid LOC header")
		URLConnection connection = file.openConnection();
		connection.setUseCaches(false);
		try (InputStream in = connection.getInputStream()) {
			document = builder.parse(in);
		}
		List<Unit> units = new ArrayList<>();
		NodeList nodes = document.getElementsByTagNameNS("*", "persistence-unit");
		for (int i = 0; i < nodes.getLength(); i++) {
			Element unit = (Element) nodes.item(i);
			String provider = null;
			List<String> classes = new ArrayList<>();
			List<String> mappingFiles = new ArrayList<>();
			Map<String, Object> properties = new LinkedHashMap<>();
			for (Node child = unit.getFirstChild(); child != null; child = child.getNextSibling()) {
				if (!(child instanceof Element e)) continue;
				switch (e.getLocalName()) {
					case "provider" -> provider = e.getTextContent().trim();
					case "class" -> classes.add(e.getTextContent().trim());
					case "mapping-file" -> mappingFiles.add(e.getTextContent().trim());
					// the mode of Bean Validation; a property of the same name wins
					case "validation-mode" -> properties.putIfAbsent("jakarta.persistence.validation.mode", e.getTextContent().trim());
					case "properties" -> {
						NodeList list = e.getElementsByTagNameNS("*", "property");
						for (int j = 0; j < list.getLength(); j++) {
							Element p = (Element) list.item(j);
							properties.put(p.getAttribute("name"), p.getAttribute("value"));
						}
					}
					default -> {
					}
				}
			}
			units.add(new Unit(unit.getAttribute("name"), provider, classes, properties, mappingFiles, file));
		}
		return units;
	}
}
