package io.github.lambdaorm.gateway.jpa.core.domain;

import static net.bytebuddy.matcher.ElementMatchers.isFinalizer;
import static net.bytebuddy.matcher.ElementMatchers.isVirtual;

import java.lang.invoke.MethodHandle;
import java.lang.invoke.MethodHandles;
import java.lang.invoke.MethodType;
import java.lang.invoke.VarHandle;
import java.lang.reflect.Constructor;
import java.lang.reflect.Field;
import java.lang.reflect.Method;
import java.lang.reflect.Modifier;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import net.bytebuddy.ByteBuddy;
import net.bytebuddy.ClassFileVersion;
import net.bytebuddy.asm.Advice;
import net.bytebuddy.description.method.MethodDescription;
import net.bytebuddy.dynamic.loading.ClassLoadingStrategy;
import net.bytebuddy.implementation.SuperMethodCall;
import net.bytebuddy.matcher.ElementMatcher;

/**
 * An entity known only by its id ({@code getReference}): an instance of a subclass of its class, whose methods read it
 * the first time one is called (but the getters of its id). It is read into the same object: from then on it is an
 * entity as the others, and its methods do nothing more.
 *
 * <p>The subclass uses nothing of the provider (its reader is a {@code Runnable}): the class loader and the module of the
 * entity don't have to see it. Its name has {@code $$}, which Spring takes as the mark of a subclass of the user's class.
 */
public final class Reference {
	private static final String FIELD = "gateway$reader";
	private static final MethodType CREATOR = MethodType.methodType(Object.class);

	/** The subclasses made of a class, by the getters of its id: they last as long as the class */
	private static final ClassValue<Map<Set<Method>, Optional<MethodHandle>>> CREATORS = new ClassValue<>() {
		@Override
		protected Map<Set<Method>, Optional<MethodHandle>> computeValue(Class<?> type) {
			return new ConcurrentHashMap<>();
		}
	};

	/** The field of the reader of a class made here; none of another class */
	private static final ClassValue<Optional<VarHandle>> READERS = new ClassValue<>() {
		@Override
		protected Optional<VarHandle> computeValue(Class<?> type) {
			try {
				Field field = type.getDeclaredField(FIELD);
				return Optional.of(MethodHandles.privateLookupIn(type, MethodHandles.lookup()).unreflectVarHandle(field));
			} catch (NoSuchFieldException | IllegalAccessException e) {
				return Optional.empty();
			}
		}
	};

	private Reference() {
	}

	/** What each method of the subclass does first (copied into it) */
	static final class ReadFirst {
		private ReadFirst() {
		}

		@Advice.OnMethodEnter
		static void enter(@Advice.FieldValue(FIELD) Runnable reader) {
			if (reader != null) reader.run();
		}
	}

	/**
	 * @param type an entity
	 * @return how to create an instance of its subclass, as {@code () -> Object}; null when its entities have to be read:
	 *     something of them could be used without calling a method of the subclass, and would be null without a word
	 */
	static MethodHandle creator(EntityType type) {
		Class<?> c = type.type();
		Set<Method> getters = new HashSet<>();
		if (!possible(type, getters)) return null;
		return CREATORS.get(c).computeIfAbsent(getters, ids -> Optional.ofNullable(create(c, ids))).orElse(null);
	}

	private static boolean possible(EntityType type, Set<Method> getters) {
		Class<?> c = type.type();
		int modifiers = c.getModifiers();
		if (Modifier.isFinal(modifiers) || Modifier.isAbstract(modifiers) || c.isSealed() || c.isRecord()) return false;
		// the class of its row is not known until it is read
		if (type.superType() != null || !type.subTypes().isEmpty()) return false;
		Set<String> ids = new HashSet<>();
		for (Attribute a : type.ids()) {
			// a part that is the id of another entity: that one would be needed too
			if (a instanceof DerivedAttribute) return false;
			ids.add(a.root().field().getName());
		}
		try {
			if (Modifier.isPrivate(c.getDeclaredConstructor().getModifiers())) return false;
		} catch (NoSuchMethodException e) {
			return false;
		}
		for (Class<?> d = c; d != null && d != Object.class; d = d.getSuperclass()) {
			for (Field f : d.getDeclaredFields()) {
				int m = f.getModifiers();
				if (Modifier.isStatic(m) || f.isSynthetic() || Modifier.isPrivate(m) || Modifier.isProtected(m)) continue;
				// a public or package-private field is used without a method
				if (!ids.contains(f.getName())) return false;
			}
			for (Method method : d.getDeclaredMethods()) {
				int m = method.getModifiers();
				if (Modifier.isStatic(m) || Modifier.isPrivate(m) || method.isSynthetic()) continue;
				if (idGetter(type, method)) {
					getters.add(method);
					continue;
				}
				if (Modifier.isFinal(m)) return false;
				boolean ofPackage = !Modifier.isPublic(m) && !Modifier.isProtected(m);
				if (ofPackage && (!d.getPackageName().equals(c.getPackageName()) || d.getClassLoader() != c.getClassLoader())) return false;
			}
		}
		return true;
	}

	/** A method that gives the field of the id: {@code getId()}, {@code isId()} or {@code id()}, of its type */
	private static boolean idGetter(EntityType type, Method method) {
		if (method.getParameterCount() > 0) return false;
		for (Attribute a : type.ids()) {
			JavaMember id = a.root().field();
			if (method.equals(id.getter())) return true;
			String name = id.getName();
			String upper = Character.toUpperCase(name.charAt(0)) + name.substring(1);
			if (method.getReturnType() == id.getType() && List.of("get" + upper, "is" + upper, name).contains(method.getName())) return true;
		}
		return false;
	}

	/** The subclass; null when it can't be made here (a runtime without new classes): the entities are read */
	private static MethodHandle create(Class<?> type, Set<Method> ids) {
		try {
			MethodHandles.Lookup lookup = Accessor.lookup(type);
			ElementMatcher.Junction<MethodDescription> ofClass = isVirtual();
			ofClass = ofClass.and(m -> !m.getDeclaringType().represents(Object.class) && !m.getDeclaringType().isInterface());
			ofClass = ofClass.and(m -> ids.stream().noneMatch(id -> id.getName().equals(m.getName()) && m.getParameters().isEmpty()));
			Class<?> made = new ByteBuddy(ClassFileVersion.JAVA_V17).subclass(type)
				.name(type.getName() + "$$Reference$" + Integer.toHexString(ids.hashCode()))
				.modifiers(Modifier.PUBLIC | 0x1000 /* synthetic: not a class of the user */)
				.defineField(FIELD, Runnable.class, Modifier.PRIVATE | Modifier.TRANSIENT | 0x1000)
				.method(ofClass.and(m -> !isFinalizer().matches(m)))
				.intercept(Advice.to(ReadFirst.class).wrap(SuperMethodCall.INSTANCE))
				.make().load(type.getClassLoader(), ClassLoadingStrategy.UsingLookup.of(lookup)).getLoaded();
			Constructor<?> constructor = made.getDeclaredConstructor();
			return Accessor.lookup(made).unreflectConstructor(constructor).asType(CREATOR);
		} catch (ReflectiveOperationException | RuntimeException | LinkageError e) {
			System.getLogger("io.github.lambdaorm.gateway.jpa").log(System.Logger.Level.WARNING,
				type.getName() + ": getReference reads its entities, its subclass can't be made: " + e);
			return null;
		}
	}

	private static VarHandle field(Object entity) {
		return entity == null || !entity.getClass().isSynthetic() ? null : READERS.get(entity.getClass()).orElse(null);
	}

	/**
	 * @param entity an entity, or null
	 * @return it is known only by its id: it was not read
	 */
	public static boolean unread(Object entity) {
		VarHandle field = field(entity);
		return field != null && field.get(entity) != null;
	}

	/**
	 * Reads an entity known only by its id; nothing for another one.
	 *
	 * @param entity an entity, or null
	 */
	public static void read(Object entity) {
		VarHandle field = field(entity);
		Runnable reader = field == null ? null : (Runnable) field.get(entity);
		if (reader != null) reader.run();
	}

	/**
	 * @param entity a new instance of the subclass
	 * @param reader what reads it
	 */
	static void reader(Object entity, Runnable reader) {
		VarHandle field = field(entity);
		field.set(entity, reader);
	}

	/**
	 * It is being read: its methods don't read it any more.
	 *
	 * @param entity an entity
	 */
	public static void done(Object entity) {
		VarHandle field = field(entity);
		if (field != null) field.set(entity, null);
	}

	/**
	 * @param entity an entity
	 * @return its text for a message, which doesn't read it
	 */
	public static String text(Object entity) {
		return unread(entity) ? entity.getClass().getSuperclass().getSimpleName() + " (a reference not read)" : String.valueOf(entity);
	}
}
