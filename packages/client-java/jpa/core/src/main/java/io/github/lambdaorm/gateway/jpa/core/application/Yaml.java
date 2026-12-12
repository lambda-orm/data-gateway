package io.github.lambdaorm.gateway.jpa.core.application;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import java.util.List;
import java.util.regex.Pattern;

/**
 * The YAML of a generated schema, in the style of the {@code lambdaORM.yaml} written by hand: blocks for the objects
 * and lists, a flow object for each property and relation (an object of scalars), a flow list for each key. Without a
 * library of YAML: the core depends on Jackson only.
 */
final class Yaml {
	private static final Pattern PLAIN = Pattern.compile("[A-Za-z_][A-Za-z0-9_]*");

	private Yaml() {
	}

	static String write(ObjectNode schema, List<String> notes) {
		StringBuilder out = new StringBuilder();
		out.append("# Generated from the annotations of JPA by the provider of the λORM Data Gateway (P1b): review it, add its\n");
		out.append("# sources and stages (infrastructure.sources, infrastructure.stages) and push it (dgw schema push, with its preview).\n");
		if (!notes.isEmpty()) {
			out.append("# Not generated:\n");
			for (String n : notes) out.append("#   - ").append(n.replace('\n', ' ')).append('\n');
		}
		object(out, schema, 0);
		return out.toString();
	}

	private static void object(StringBuilder out, JsonNode node, int indent) {
		node.fields().forEachRemaining(e -> {
			out.append(" ".repeat(indent)).append(scalar(e.getKey())).append(':');
			value(out, e.getValue(), indent);
		});
	}

	/** A value after its key (or after the dash of an item of a list) */
	private static void value(StringBuilder out, JsonNode v, int indent) {
		if (v.isObject()) {
			if (flat(v)) {
				out.append(' ').append(flow(v)).append('\n');
			} else {
				out.append('\n');
				object(out, v, indent + 2);
			}
		} else if (v.isArray()) {
			if (scalars(v)) {
				out.append(' ').append(flow(v)).append('\n');
			} else {
				out.append('\n');
				for (JsonNode item : v) {
					if (item.isObject() && !flat(item)) {
						// the first field after the dash, the others aligned with it
						StringBuilder inner = new StringBuilder();
						object(inner, item, indent + 4);
						String text = inner.toString();
						out.append(" ".repeat(indent + 2)).append("- ").append(text.substring(indent + 4));
					} else {
						out.append(" ".repeat(indent + 2)).append('-');
						value(out, item, indent + 2);
					}
				}
			}
		} else {
			out.append(' ').append(scalar(v)).append('\n');
		}
	}

	/** An object of scalars and lists of scalars: one line */
	private static boolean flat(JsonNode o) {
		for (JsonNode v : o) {
			if (v.isObject() || v.isArray() && !scalars(v)) return false;
		}
		return true;
	}

	private static boolean scalars(JsonNode a) {
		for (JsonNode v : a) {
			if (v.isContainerNode()) return false;
		}
		return true;
	}

	private static String flow(JsonNode v) {
		StringBuilder out = new StringBuilder();
		if (v.isObject()) {
			out.append("{ ");
			boolean first = true;
			for (var it = v.fields(); it.hasNext();) {
				var e = it.next();
				if (!first) out.append(", ");
				out.append(scalar(e.getKey())).append(": ").append(flow(e.getValue()));
				first = false;
			}
			return out.append(" }").toString();
		}
		if (v instanceof ArrayNode a) {
			out.append('[');
			for (int i = 0; i < a.size(); i++) {
				if (i > 0) out.append(", ");
				out.append(flow(a.get(i)));
			}
			return out.append(']').toString();
		}
		return scalar(v);
	}

	private static String scalar(JsonNode v) {
		if (v.isTextual()) return scalar(v.asText());
		return v.toString();
	}

	/** A text: plain when it is a name (and not a word YAML reads as another type), else quoted as in JSON */
	private static String scalar(String s) {
		if (PLAIN.matcher(s).matches() && !s.matches("(?i)true|false|null|yes|no|on|off|y|n|~")) return s;
		return com.fasterxml.jackson.databind.node.TextNode.valueOf(s).toString();
	}
}
