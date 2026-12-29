package io.github.lambdaorm.gateway.jpa.core.application;

import java.util.Arrays;

/**
 * What an entity of the context has of its relations, by their names: a class has a few, and a read may bring a hundred
 * thousand entities, each with its own. Two arrays, looked over; a map takes ten times the memory.
 *
 * @param <V> what it has of each one
 */
final class Names<V> {
	private static final Object[] NONE = {};
	/** a name and its value, one after the other */
	private Object[] entries = NONE;

	private int index(String name) {
		// the names of the relations are interned: almost always it is the same object
		for (int i = 0; i < entries.length; i += 2) if (entries[i] == name) return i;
		for (int i = 0; i < entries.length; i += 2) if (name.equals(entries[i])) return i;
		return -1;
	}

	boolean contains(String name) {
		return index(name) >= 0;
	}

	@SuppressWarnings("unchecked") // only put writes the values
	V get(String name) {
		int i = index(name);
		return i < 0 ? null : (V) entries[i + 1];
	}

	V get(String name, V other) {
		V value = get(name);
		return value == null ? other : value;
	}

	void put(String name, V value) {
		int i = index(name);
		if (i < 0) {
			i = entries.length;
			entries = Arrays.copyOf(entries, i + 2);
			entries[i] = name;
		}
		entries[i + 1] = value;
	}

	void add(String name) {
		if (index(name) < 0) put(name, null);
	}

	void remove(String name) {
		int i = index(name);
		if (i < 0) return;
		Object[] left = new Object[entries.length - 2];
		System.arraycopy(entries, 0, left, 0, i);
		System.arraycopy(entries, i + 2, left, i, left.length - i);
		entries = left;
	}
}
