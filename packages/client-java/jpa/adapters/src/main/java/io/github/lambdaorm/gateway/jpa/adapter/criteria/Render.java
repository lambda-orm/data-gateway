package io.github.lambdaorm.gateway.jpa.adapter.criteria;

import java.util.IdentityHashMap;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.Map;
import java.util.Set;

/**
 * The writing of a query of Criteria as JPQL: the variables of its roots and joins, and its values as parameters
 * ({@code :cbp0}…: nothing to escape, each converted by the planner as the attribute it is compared with).
 */
final class Render {
	private final Map<Object, String> variables = new IdentityHashMap<>();
	private final Map<String, Object> values = new LinkedHashMap<>();
	private final Set<Param<?>> parameters = new LinkedHashSet<>();

	/** @return the variable of a root, a join or a fetch */
	String variable(Object from) {
		return variables.computeIfAbsent(from, f -> "generatedAlias" + variables.size());
	}

	/** @return the parameter of a value */
	String value(Object value) {
		String name = "cbp" + values.size();
		values.put(name, value);
		return ":" + name;
	}

	/** @return the name of a parameter expression */
	String parameter(Param<?> p) {
		parameters.add(p);
		return ":" + p.getName();
	}

	/** @return the values of the query, by the names of their parameters */
	Map<String, Object> values() {
		return values;
	}

	/** @return the parameter expressions of the query */
	Set<Param<?>> parameters() {
		return parameters;
	}
}
