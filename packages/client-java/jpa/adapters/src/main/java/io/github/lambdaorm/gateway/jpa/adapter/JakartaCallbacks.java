package io.github.lambdaorm.gateway.jpa.adapter;

import io.github.lambdaorm.gateway.jpa.core.domain.Accessor;
import io.github.lambdaorm.gateway.jpa.core.domain.Callback;
import io.github.lambdaorm.gateway.jpa.core.domain.Callback.Event;
import jakarta.persistence.EntityListeners;
import jakarta.persistence.ExcludeSuperclassListeners;
import jakarta.persistence.PostLoad;
import jakarta.persistence.PostPersist;
import jakarta.persistence.PostRemove;
import jakarta.persistence.PostUpdate;
import jakarta.persistence.PrePersist;
import jakarta.persistence.PreRemove;
import jakarta.persistence.PreUpdate;
import java.lang.annotation.Annotation;
import java.lang.invoke.MethodHandle;
import java.lang.reflect.Method;
import java.lang.reflect.Modifier;
import java.util.ArrayList;
import java.util.EnumMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.function.Function;

/**
 * The callbacks of an entity class from its annotations, in the order of the specification (3.5): the methods of its
 * {@code @EntityListeners}, from the most general class to it (a class with {@code @ExcludeSuperclassListeners} drops
 * those above it), then its own methods ({@code @PrePersist}…), from the most general class to it; a method that a
 * subclass overrides runs once (the override). A listener is one instance per unit, by its constructor without
 * arguments, or by the factory of the unit ({@code lambdaorm.gateway.listeners}: a {@code Function<Class<?>, Object>},
 * as Spring gives its beans). Then, for PRE_PERSIST, PRE_UPDATE and PRE_REMOVE, the validation, if there is one.
 */
final class JakartaCallbacks {
	/** the property of the factory of the listeners: a {@code Function<Class<?>, Object>} */
	static final String LISTENERS = "lambdaorm.gateway.listeners";

	private static final Map<Event, Class<? extends Annotation>> ANNOTATIONS = Map.of(Event.PRE_PERSIST, PrePersist.class, Event.POST_PERSIST,
		PostPersist.class, Event.PRE_REMOVE, PreRemove.class, Event.POST_REMOVE, PostRemove.class, Event.PRE_UPDATE, PreUpdate.class, Event.POST_UPDATE,
		PostUpdate.class, Event.POST_LOAD, PostLoad.class);

	private final Function<Class<?>, Object> factory;
	private final Map<Class<?>, Object> listeners = new ConcurrentHashMap<>();
	private final Map<Event, Callback> validation;

	/**
	 * @param factory the factory of the listeners, or null (their constructor)
	 * @param validation the validation of each event, or empty
	 */
	JakartaCallbacks(Function<Class<?>, Object> factory, Map<Event, Callback> validation) {
		this.factory = factory;
		this.validation = validation;
	}

	Map<Event, List<Callback>> of(Class<?> type) {
		List<Class<?>> chain = new ArrayList<>();
		for (Class<?> c = type; c != null && c != Object.class; c = c.getSuperclass()) chain.add(0, c);
		// the listeners: from the most general class; one that excludes those of its superclasses starts again
		List<Class<?>> listenerClasses = new ArrayList<>();
		for (Class<?> c : chain) {
			if (c.isAnnotationPresent(ExcludeSuperclassListeners.class)) listenerClasses.clear();
			EntityListeners el = c.getAnnotation(EntityListeners.class);
			if (el != null) {
				for (Class<?> l : el.value()) {
					if (!listenerClasses.contains(l)) listenerClasses.add(l);
				}
			}
		}
		Map<Event, List<Callback>> callbacks = new EnumMap<>(Event.class);
		for (Event event : Event.values()) {
			List<Callback> list = new ArrayList<>();
			for (Class<?> l : listenerClasses) {
				for (Method m : methods(l, ANNOTATIONS.get(event), 1)) {
					MethodHandle h = Accessor.method(m);
					list.add(entity -> invoke(h, listener(l), entity, m));
				}
			}
			for (Method m : methods(type, ANNOTATIONS.get(event), 0)) {
				MethodHandle h = Accessor.method(m);
				list.add(entity -> invoke(h, entity, null, m));
			}
			Callback v = validation.get(event);
			if (v != null) list.add(v);
			if (!list.isEmpty()) callbacks.put(event, List.copyOf(list));
		}
		return callbacks;
	}

	/** The methods of a class and its superclasses with an annotation, the most general first, an override once */
	private static List<Method> methods(Class<?> type, Class<? extends Annotation> annotation, int parameters) {
		List<Class<?>> chain = new ArrayList<>();
		for (Class<?> c = type; c != null && c != Object.class; c = c.getSuperclass()) chain.add(0, c);
		Map<String, Method> found = new LinkedHashMap<>();
		for (Class<?> c : chain) {
			for (Method m : c.getDeclaredMethods()) {
				if (Modifier.isStatic(m.getModifiers()) || m.isSynthetic() || m.getParameterCount() != parameters) continue;
				String key = Modifier.isPrivate(m.getModifiers()) ? c.getName() + "#" + m.getName() : m.getName();
				if (m.isAnnotationPresent(annotation) && !found.containsKey(key)) found.put(key, m);
			}
		}
		return new ArrayList<>(found.values());
	}

	private Object listener(Class<?> type) {
		return listeners.computeIfAbsent(type, t -> {
			if (factory != null) {
				Object made = factory.apply(t);
				if (made != null) return made;
			}
			try {
				return Accessor.creator(t.getDeclaredConstructor()).invoke();
			} catch (RuntimeException e) {
				throw e;
			} catch (Throwable e) {
				throw new IllegalStateException("the listener " + t.getName() + " can't be created (a constructor without arguments?): " + e, e);
			}
		});
	}

	/** A callback method on its instance (an entity, or a listener with the entity) */
	private static void invoke(MethodHandle h, Object target, Object entity, Method m) {
		try {
			if (m.getParameterCount() == 0) {
				h.invoke(target);
			} else {
				h.invoke(target, entity);
			}
		} catch (RuntimeException | Error e) {
			throw e;
		} catch (Throwable e) {
			throw new IllegalStateException(m + " failed: " + e, e);
		}
	}
}
