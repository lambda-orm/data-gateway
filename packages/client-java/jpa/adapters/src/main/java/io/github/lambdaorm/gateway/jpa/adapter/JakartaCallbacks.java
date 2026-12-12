package io.github.lambdaorm.gateway.jpa.adapter;

import io.github.lambdaorm.gateway.jpa.core.domain.Accessor;
import io.github.lambdaorm.gateway.jpa.core.domain.Callback;
import io.github.lambdaorm.gateway.jpa.core.domain.Callback.Event;
import jakarta.persistence.EntityListeners;
import jakarta.persistence.ExcludeDefaultListeners;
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

	/** the orm.xml of the unit, or null (P12) */
	private OrmXml xml;

	void xml(OrmXml xml) {
		this.xml = xml;
	}

	/** A listener and the methods its orm.xml names for its events (the others, by their annotations) */
	private record Listener(Class<?> type, Map<Event, String> methods) {
	}

	Map<Event, List<Callback>> of(Class<?> type) {
		List<Class<?>> chain = new ArrayList<>();
		for (Class<?> c = type; c != null && c != Object.class; c = c.getSuperclass()) chain.add(0, c);
		// the default listeners of the orm.xml, unless a class of the hierarchy excludes them
		List<Listener> listenerClasses = new ArrayList<>();
		boolean excludeDefaults = chain.stream().anyMatch(c -> Meta.has(c, ExcludeDefaultListeners.class));
		if (xml != null && !excludeDefaults) {
			for (OrmXml.Listener l : xml.defaultListeners) listenerClasses.add(new Listener(l.type(), l.methods()));
		}
		int defaults = listenerClasses.size();
		// the listeners: from the most general class; one that excludes those of its superclasses starts again (the
		// default ones stay); those an orm.xml declares for a class instead of its @EntityListeners
		for (Class<?> c : chain) {
			if (Meta.has(c, ExcludeSuperclassListeners.class)) listenerClasses.subList(defaults, listenerClasses.size()).clear();
			OrmXml.Declared d = Meta.declared(c);
			if (d != null && d.listeners != null) {
				for (OrmXml.Listener l : d.listeners) {
					if (listenerClasses.stream().noneMatch(x -> x.type() == l.type())) listenerClasses.add(new Listener(l.type(), l.methods()));
				}
				continue;
			}
			EntityListeners el = Meta.get(c, EntityListeners.class);
			if (el != null) {
				for (Class<?> l : el.value()) {
					if (listenerClasses.stream().noneMatch(x -> x.type() == l)) listenerClasses.add(new Listener(l, Map.of()));
				}
			}
		}
		Map<Event, List<Callback>> callbacks = new EnumMap<>(Event.class);
		for (Event event : Event.values()) {
			List<Callback> list = new ArrayList<>();
			for (Listener l : listenerClasses) {
				String named = l.methods().get(event);
				List<Method> found = named != null ? named(l.type(), named, 1) : methods(l.type(), ANNOTATIONS.get(event), 1);
				for (Method m : found) {
					MethodHandle h = Accessor.method(m);
					list.add(entity -> invoke(h, listener(l.type()), entity, m));
				}
			}
			for (Method m : entityMethods(chain, event)) {
				MethodHandle h = Accessor.method(m);
				list.add(entity -> invoke(h, entity, null, m));
			}
			Callback v = validation.get(event);
			if (v != null) list.add(v);
			if (!list.isEmpty()) callbacks.put(event, List.copyOf(list));
		}
		return callbacks;
	}

	/** A method of a class or its superclasses by its name and its number of parameters (the one the orm.xml names) */
	private static List<Method> named(Class<?> type, String name, int parameters) {
		for (Class<?> c = type; c != null && c != Object.class; c = c.getSuperclass()) {
			for (Method m : c.getDeclaredMethods()) {
				if (m.getName().equals(name) && m.getParameterCount() == parameters && !Modifier.isStatic(m.getModifiers())) return List.of(m);
			}
		}
		throw new IllegalStateException("orm.xml: " + type.getName() + " has no method " + name + " with " + parameters + " parameters");
	}

	/**
	 * The callback methods of an entity for an event, the most general class first, an override once: those the orm.xml
	 * names for a class, else those with the annotation (unless the XML says the class is complete)
	 */
	private static List<Method> entityMethods(List<Class<?>> chain, Event event) {
		Map<String, Method> found = new LinkedHashMap<>();
		for (Class<?> c : chain) {
			OrmXml.Declared d = Meta.declared(c);
			String named = d == null ? null : d.callbacks.get(event);
			for (Method m : c.getDeclaredMethods()) {
				if (Modifier.isStatic(m.getModifiers()) || m.isSynthetic() || m.getParameterCount() != 0) continue;
				String key = Modifier.isPrivate(m.getModifiers()) ? c.getName() + "#" + m.getName() : m.getName();
				boolean wanted = named != null ? m.getName().equals(named) : !Meta.complete(c) && m.isAnnotationPresent(ANNOTATIONS.get(event));
				if (wanted && !found.containsKey(key)) found.put(key, m);
			}
		}
		return new ArrayList<>(found.values());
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
