package io.github.lambdaorm.gateway.jpa.adapter;

import io.github.lambdaorm.gateway.jpa.core.domain.Callback;
import io.github.lambdaorm.gateway.jpa.core.domain.Callback.Event;
import jakarta.validation.ConstraintViolation;
import jakarta.validation.ConstraintViolationException;
import jakarta.validation.Validation;
import jakarta.validation.ValidatorFactory;
import jakarta.validation.groups.Default;
import java.util.ArrayList;
import java.util.EnumMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * Bean Validation of the entities (specification 3.6), an optional dependency: this class is loaded only when
 * {@code jakarta.validation} is in the classpath. {@code jakarta.persistence.validation.mode}: {@code AUTO} (the
 * default: if there is a provider), {@code CALLBACK} (there has to be one), {@code NONE}. The ValidatorFactory of
 * {@code jakarta.persistence.validation.factory}, else the default one. After the callbacks of PRE_PERSIST and
 * PRE_UPDATE (the group Default) and of PRE_REMOVE (none), or the groups of
 * {@code jakarta.persistence.validation.group.pre-persist}, {@code …pre-update}, {@code …pre-remove}; a violation is a
 * {@code ConstraintViolationException}.
 */
final class BeanValidation {
	static final String MODE = "jakarta.persistence.validation.mode";
	static final String FACTORY = "jakarta.persistence.validation.factory";
	static final String GROUP = "jakarta.persistence.validation.group.";

	private BeanValidation() {
	}

	/**
	 * @param properties the properties of the unit
	 * @return the validation of each event; empty when it doesn't apply
	 * @throws IllegalStateException when the mode is CALLBACK and there is no provider
	 */
	static Map<Event, Callback> of(Map<String, ?> properties) {
		Object given = properties.get(MODE);
		String mode = given == null ? "AUTO" : given.toString().toUpperCase();
		if (mode.equals("NONE")) return Map.of();
		ValidatorFactory factory;
		if (properties.get(FACTORY) instanceof ValidatorFactory f) {
			factory = f;
		} else {
			try {
				factory = Validation.buildDefaultValidatorFactory();
			} catch (RuntimeException e) {
				if (mode.equals("CALLBACK")) throw new IllegalStateException("validation mode CALLBACK, but no provider of Bean Validation: " + e.getMessage(), e);
				return Map.of();
			}
		}
		jakarta.validation.Validator validator = factory.getValidator();
		Map<Event, Callback> callbacks = new EnumMap<>(Event.class);
		put(callbacks, Event.PRE_PERSIST, groups(properties.get(GROUP + "pre-persist"), true), validator);
		put(callbacks, Event.PRE_UPDATE, groups(properties.get(GROUP + "pre-update"), true), validator);
		put(callbacks, Event.PRE_REMOVE, groups(properties.get(GROUP + "pre-remove"), false), validator);
		return callbacks;
	}

	private static void put(Map<Event, Callback> callbacks, Event event, Class<?>[] groups, jakarta.validation.Validator validator) {
		if (groups.length == 0) return;
		callbacks.put(event, entity -> {
			Set<ConstraintViolation<Object>> violations = validator.validate(entity, groups);
			if (!violations.isEmpty()) {
				List<String> what = new ArrayList<>();
				for (ConstraintViolation<Object> v : violations) what.add(v.getPropertyPath() + " " + v.getMessage());
				throw new ConstraintViolationException("the validation of " + entity.getClass().getSimpleName() + " failed (" + event + "): "
					+ String.join(", ", what), violations);
			}
		});
	}

	/** The groups of a property: classes, or their names separated by commas; by default Default (or none) */
	private static Class<?>[] groups(Object value, boolean byDefault) {
		if (value == null) return byDefault ? new Class<?>[] { Default.class } : new Class<?>[0];
		if (value instanceof Class<?>[] classes) return classes;
		List<Class<?>> list = new ArrayList<>();
		for (String name : value.toString().split(",")) {
			if (name.isBlank()) continue;
			try {
				list.add(Class.forName(name.trim(), true, Thread.currentThread().getContextClassLoader()));
			} catch (ClassNotFoundException e) {
				throw new IllegalArgumentException("the group " + name.trim() + " of the validation is not there", e);
			}
		}
		return list.toArray(new Class<?>[0]);
	}
}
