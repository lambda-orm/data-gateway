package io.github.lambdaorm.gateway.jpa.adapter.criteria;

import jakarta.persistence.criteria.CompoundSelection;
import jakarta.persistence.criteria.Selection;
import java.util.ArrayList;
import java.util.List;

/**
 * A compound selection: a tuple, an array, or a constructor ({@code NEW}).
 *
 * @param <X> the class of a row
 */
final class Compound<X> extends Node<X> implements CompoundSelection<X> {
	private final List<Selection<?>> items;
	private final String constructor;

	Compound(Class<X> type, List<Selection<?>> items, String constructor) {
		super(type);
		// a tuple, an array or a constructor has no tuple nor array among its items
		for (Selection<?> item : items) {
			if (item instanceof Compound<?> c && (c.getJavaType() == jakarta.persistence.Tuple.class || c.getJavaType() == Object[].class)) {
				throw new IllegalArgumentException("a tuple or an array is not an item of a selection of several");
			}
		}
		this.items = List.copyOf(items);
		this.constructor = constructor;
	}

	@Override
	String jpql(Render r) {
		List<String> parts = new ArrayList<>();
		for (Selection<?> s : items) {
			if (!(s instanceof Node<?> n)) throw new IllegalArgumentException("a selection of another provider: " + s);
			parts.add(constructor == null ? n.selection(r) : n.jpql(r));
		}
		return constructor == null ? String.join(", ", parts) : "NEW " + constructor + "(" + String.join(", ", parts) + ")";
	}

	@Override
	public boolean isCompoundSelection() {
		return true;
	}

	@Override
	public List<Selection<?>> getCompoundSelectionItems() {
		return items;
	}
}
