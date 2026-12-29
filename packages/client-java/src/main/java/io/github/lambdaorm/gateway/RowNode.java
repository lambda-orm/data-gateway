package io.github.lambdaorm.gateway;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.JsonNodeFactory;
import com.fasterxml.jackson.databind.node.ObjectNode;
import java.util.AbstractMap;
import java.util.AbstractSet;
import java.util.Iterator;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.NoSuchElementException;
import java.util.Set;

/**
 * An object of a row: an {@link ObjectNode} whose names are those of all the rows like it, and only its values are its own.
 * It takes a third of the memory of one with a map; when its properties change, it becomes one of those.
 */
@SuppressWarnings("unchecked") // deepCopy, as ObjectNode
final class RowNode extends ObjectNode {
	private static final long serialVersionUID = 1L;

	/** The names of the objects of a shape, and those asked for that it doesn't have: a class asks each row for the same ones */
	static final class Names {
		final String[] names;
		private final String[] absent = new String[8];
		private int next;

		Names(String[] names) {
			this.names = names;
		}

		int index(Object name) {
			// the names are interned, and almost always the one asked for is too
			for (int i = 0; i < names.length; i++) if (names[i] == name) return i;
			// (two threads at once only forget one: it is looked for again)
			for (String known : absent) if (known == name && name != null) return -1;
			for (int i = 0; i < names.length; i++) if (names[i].equals(name)) return i;
			if (name instanceof String text) absent[next++ & 7] = text;
			return -1;
		}
	}

	RowNode(Names names, JsonNode[] values) {
		super(JsonNodeFactory.instance, new Columns(names, values));
	}

	@Override
	public ObjectNode deepCopy() {
		return _children instanceof Columns c && c.changed == null ? c.copy() : super.deepCopy();
	}

	/** The properties: two arrays, until one is added or taken out */
	private static final class Columns extends AbstractMap<String, JsonNode> implements java.io.Serializable {
		private static final long serialVersionUID = 1L;
		private final transient Names shape;
		private final String[] names;
		@SuppressWarnings("serial") // the nodes write themselves
		private final JsonNode[] values;
		private LinkedHashMap<String, JsonNode> changed;

		Columns(Names shape, JsonNode[] values) {
			this.shape = shape;
			this.names = shape.names;
			this.values = values;
		}

		RowNode copy() {
			JsonNode[] copies = new JsonNode[values.length];
			for (int i = 0; i < copies.length; i++) copies[i] = values[i].deepCopy();
			return new RowNode(shape, copies);
		}

		private int index(Object name) {
			return shape.index(name);
		}

		private LinkedHashMap<String, JsonNode> change() {
			if (changed == null) {
				LinkedHashMap<String, JsonNode> map = new LinkedHashMap<>(names.length * 2);
				for (int i = 0; i < names.length; i++) map.put(names[i], values[i]);
				changed = map;
			}
			return changed;
		}

		@Override
		public JsonNode get(Object name) {
			if (changed != null) return changed.get(name);
			int i = index(name);
			return i < 0 ? null : values[i];
		}

		@Override
		public boolean containsKey(Object name) {
			return changed != null ? changed.containsKey(name) : index(name) >= 0;
		}

		@Override
		public int size() {
			return changed != null ? changed.size() : names.length;
		}

		@Override
		public JsonNode put(String name, JsonNode value) {
			int i = changed == null ? index(name) : -1;
			if (i < 0) return change().put(name, value);
			JsonNode before = values[i];
			values[i] = value;
			return before;
		}

		@Override
		public JsonNode remove(Object name) {
			return containsKey(name) ? change().remove(name) : null;
		}

		@Override
		public void clear() {
			change().clear();
		}

		@Override
		public Set<Map.Entry<String, JsonNode>> entrySet() {
			if (changed != null) return changed.entrySet();
			return new AbstractSet<>() {
				@Override
				public int size() {
					return Columns.this.size();
				}

				@Override
				public Iterator<Map.Entry<String, JsonNode>> iterator() {
					return changed != null ? changed.entrySet().iterator() : new Entries();
				}
			};
		}

		/** The entries in their order; taking one out goes on over the map of the ones that change */
		private final class Entries implements Iterator<Map.Entry<String, JsonNode>> {
			private int next;
			private Iterator<Map.Entry<String, JsonNode>> rest;

			@Override
			public boolean hasNext() {
				return rest != null ? rest.hasNext() : next < names.length;
			}

			@Override
			public Map.Entry<String, JsonNode> next() {
				if (rest != null) return rest.next();
				if (next >= names.length) throw new NoSuchElementException();
				int i = next++;
				return new SimpleEntry<>(names[i], values[i]) {
					private static final long serialVersionUID = 1L;

					@Override
					public JsonNode setValue(JsonNode value) {
						Columns.this.put(getKey(), value);
						return super.setValue(value);
					}
				};
			}

			@Override
			public void remove() {
				if (rest == null) {
					if (next == 0) throw new IllegalStateException();
					rest = change().entrySet().iterator();
					for (int i = 0; i < next; i++) rest.next();
				}
				rest.remove();
			}
		}
	}
}
