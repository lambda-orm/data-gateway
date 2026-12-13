package io.github.lambdaorm.gateway.jpa.adapter;

import java.lang.annotation.Annotation;
import java.lang.reflect.Array;
import java.lang.reflect.Method;
import java.lang.reflect.Proxy;
import java.util.Arrays;
import java.util.List;
import java.util.Map;

/**
 * An annotation of Jakarta Persistence that an orm.xml declares (P12): an instance of its interface whose values are
 * those of the XML, and the defaults of the annotation for the rest, so that the code that reads annotations reads it
 * the same.
 */
final class XmlAnnotations {
	private XmlAnnotations() {
	}

	/**
	 * @param <A> the annotation
	 * @param type its interface
	 * @param values its values by the names of its methods (already of their types, or texts, lists and maps to convert)
	 * @return the annotation
	 */
	@SuppressWarnings("unchecked")
	static <A extends Annotation> A of(Class<A> type, Map<String, Object> values) {
		return (A) Proxy.newProxyInstance(type.getClassLoader(), new Class<?>[] { type }, (proxy, method, args) -> {
			switch (method.getName()) {
				case "annotationType":
					return type;
				case "toString":
					return "@" + type.getName() + values;
				case "hashCode":
					return values.hashCode();
				case "equals":
					return proxy == args[0];
				default:
					break;
			}
			Object value = values.get(method.getName());
			if (value == null) return method.getDefaultValue();
			return convert(value, method.getReturnType(), method);
		});
	}

	/** A value of the XML as the type of the method of the annotation */
	@SuppressWarnings({ "unchecked", "rawtypes" })
	private static Object convert(Object value, Class<?> to, Method method) {
		if (to.isInstance(value)) return value;
		if (to.isArray()) {
			Class<?> item = to.getComponentType();
			List<?> list = value instanceof List<?> l ? l : List.of(value);
			Object array = Array.newInstance(item, list.size());
			for (int i = 0; i < list.size(); i++) Array.set(array, i, convert(list.get(i), item, method));
			return array;
		}
		String text = String.valueOf(value).trim();
		if (to == String.class) return text;
		if (to == boolean.class) return Boolean.parseBoolean(text);
		if (to == int.class) return Integer.parseInt(text);
		if (to == long.class) return Long.parseLong(text);
		if (to.isEnum()) return Enum.valueOf((Class<? extends Enum>) to, text.toUpperCase(java.util.Locale.ROOT).replace('-', '_'));
		if (to == Class.class) {
			try {
				return Class.forName(text, false, Thread.currentThread().getContextClassLoader());
			} catch (ClassNotFoundException e) {
				throw new IllegalArgumentException("orm.xml: the class " + text + " is not there", e);
			}
		}
		throw new IllegalArgumentException("orm.xml: " + method + " can't take " + value + " (" + Arrays.toString(new Object[] { to }) + ")");
	}
}
