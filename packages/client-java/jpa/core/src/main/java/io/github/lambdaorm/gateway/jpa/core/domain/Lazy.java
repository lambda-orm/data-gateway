package io.github.lambdaorm.gateway.jpa.core.domain;

import java.util.AbstractList;
import java.util.AbstractMap;
import java.util.AbstractSet;
import java.util.ArrayList;
import java.util.Collection;
import java.util.Iterator;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.RandomAccess;
import java.util.Set;
import java.util.function.Function;

/**
 * A collection of an entity not read yet (LAZY, §5.3 of the analysis): the session reads it the first time it is used
 * (with those of the other entities of the context that have it to read, in one query). Until then it is not written:
 * no orphans, no links. Without proxies of entities: only the collections are lazy.
 */
public interface Lazy {
	/** @return it was read */
	boolean initialized();

	/**
	 * Gives it its items: it is read.
	 *
	 * @param items the items
	 */
	void fill(Collection<?> items);

	/**
	 * A List (or a Collection) to read.
	 *
	 * @param <E> the class of its items
	 */
	final class LazyList<E> extends AbstractList<E> implements Lazy, RandomAccess {
		private List<E> items;
		private final Runnable reader;

		/** @param reader what reads it (it calls fill) */
		public LazyList(Runnable reader) {
			this.reader = reader;
		}

		private List<E> items() {
			if (items == null) reader.run();
			if (items == null) throw new PersistenceError(PersistenceError.Kind.STATE, "the collection was not read");
			return items;
		}

		@Override
		public boolean initialized() {
			return items != null;
		}

		@Override
		@SuppressWarnings("unchecked")
		public void fill(Collection<?> values) {
			items = new ArrayList<>((Collection<E>) values);
		}

		@Override
		public E get(int index) {
			return items().get(index);
		}

		@Override
		public int size() {
			return items().size();
		}

		@Override
		public E set(int index, E element) {
			return items().set(index, element);
		}

		@Override
		public void add(int index, E element) {
			items().add(index, element);
		}

		@Override
		public E remove(int index) {
			return items().remove(index);
		}

		@Override
		public String toString() {
			return items == null ? "[not read]" : items.toString();
		}
	}

	/**
	 * A Set to read.
	 *
	 * @param <E> the class of its items
	 */
	final class LazySet<E> extends AbstractSet<E> implements Lazy {
		private Set<E> items;
		private final Runnable reader;

		/** @param reader what reads it (it calls fill) */
		public LazySet(Runnable reader) {
			this.reader = reader;
		}

		private Set<E> items() {
			if (items == null) reader.run();
			if (items == null) throw new PersistenceError(PersistenceError.Kind.STATE, "the collection was not read");
			return items;
		}

		@Override
		public boolean initialized() {
			return items != null;
		}

		@Override
		@SuppressWarnings("unchecked")
		public void fill(Collection<?> values) {
			items = new LinkedHashSet<>((Collection<E>) values);
		}

		@Override
		public Iterator<E> iterator() {
			return items().iterator();
		}

		@Override
		public int size() {
			return items().size();
		}

		@Override
		public boolean add(E e) {
			return items().add(e);
		}

		@Override
		public boolean remove(Object o) {
			return items().remove(o);
		}

		@Override
		public boolean contains(Object o) {
			return items().contains(o);
		}

		@Override
		public String toString() {
			return items == null ? "[not read]" : items.toString();
		}
	}

	/**
	 * A Map to read: its values the entities of the relation, by their key ({@code @MapKey}).
	 *
	 * @param <K> the class of its keys
	 * @param <V> the class of its values
	 */
	final class LazyMap<K, V> extends AbstractMap<K, V> implements Lazy {
		private Map<K, V> items;
		private final Runnable reader;
		private final Function<Object, Object> key;

		/**
		 * @param reader what reads it (it calls fill)
		 * @param key the key of an item
		 */
		public LazyMap(Runnable reader, Function<Object, Object> key) {
			this.reader = reader;
			this.key = key;
		}

		private Map<K, V> items() {
			if (items == null) reader.run();
			if (items == null) throw new PersistenceError(PersistenceError.Kind.STATE, "the collection was not read");
			return items;
		}

		@Override
		public boolean initialized() {
			return items != null;
		}

		@Override
		@SuppressWarnings("unchecked")
		public void fill(Collection<?> values) {
			Map<K, V> map = new LinkedHashMap<>();
			for (Object v : values) map.put((K) key.apply(v), (V) v);
			items = map;
		}

		/**
		 * @param map its entities by their keys, already known (a Map by a column of keys of its own,
		 *     {@code @MapKeyColumn})
		 */
		@SuppressWarnings("unchecked")
		public void fillMap(Map<?, ?> map) {
			items = new LinkedHashMap<>((Map<K, V>) map);
		}

		@Override
		public Set<Map.Entry<K, V>> entrySet() {
			return items().entrySet();
		}

		@Override
		public V put(K k, V v) {
			return items().put(k, v);
		}

		@Override
		public String toString() {
			return items == null ? "{not read}" : items.toString();
		}
	}
}
