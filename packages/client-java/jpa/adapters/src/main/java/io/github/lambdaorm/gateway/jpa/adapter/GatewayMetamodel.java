package io.github.lambdaorm.gateway.jpa.adapter;

import io.github.lambdaorm.gateway.jpa.core.domain.EntityModel;
import io.github.lambdaorm.gateway.jpa.core.domain.JavaMember;
import jakarta.persistence.Basic;
import jakarta.persistence.ElementCollection;
import jakarta.persistence.Embeddable;
import jakarta.persistence.Embedded;
import jakarta.persistence.EmbeddedId;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.IdClass;
import jakarta.persistence.ManyToMany;
import jakarta.persistence.ManyToOne;
import jakarta.persistence.MappedSuperclass;
import jakarta.persistence.OneToMany;
import jakarta.persistence.OneToOne;
import jakarta.persistence.Version;
import jakarta.persistence.metamodel.Attribute;
import jakarta.persistence.metamodel.BasicType;
import jakarta.persistence.metamodel.Bindable;
import jakarta.persistence.metamodel.CollectionAttribute;
import jakarta.persistence.metamodel.EmbeddableType;
import jakarta.persistence.metamodel.EntityType;
import jakarta.persistence.metamodel.IdentifiableType;
import jakarta.persistence.metamodel.ListAttribute;
import jakarta.persistence.metamodel.ManagedType;
import jakarta.persistence.metamodel.MapAttribute;
import jakarta.persistence.metamodel.MappedSuperclassType;
import jakarta.persistence.metamodel.Metamodel;
import jakarta.persistence.metamodel.PluralAttribute;
import jakarta.persistence.metamodel.SetAttribute;
import jakarta.persistence.metamodel.SingularAttribute;
import jakarta.persistence.metamodel.StaticMetamodel;
import jakarta.persistence.metamodel.Type;
import java.lang.reflect.Field;
import java.lang.reflect.Member;
import java.lang.reflect.Modifier;
import java.lang.reflect.ParameterizedType;
import java.util.Collection;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * The Metamodel of a persistence unit: its entities, mapped superclasses and embeddables, and their attributes, as the
 * entity classes declare them (the model of JPA, not the one of λORM: the entities of links, of the values of a
 * collection or the child ones of JOINED are not in it). Made when the factory is created, immutable. Compiled against
 * Jakarta Persistence 3.1; the provider of 3.2 extends it with {@code entity(String)}.
 */
public class GatewayMetamodel implements Metamodel {
	private final Map<Class<?>, Managed<?>> types = new LinkedHashMap<>();

	/**
	 * @param model the entity model of the unit (its entity classes, checked against the domain)
	 */
	public GatewayMetamodel(EntityModel model) {
		for (io.github.lambdaorm.gateway.jpa.core.domain.EntityType t : model.entities()) managed(t.type());
		// the classes left out (lenient): the metamodel is of the classes, their use fails with why
		for (Class<?> c : model.unassociatedTypes()) managed(c);
		// the types of the attributes: an embeddable found there is a managed type too, resolved in its turn
		Set<Managed<?>> resolved = new java.util.HashSet<>();
		while (resolved.size() < types.size()) {
			for (Managed<?> m : List.copyOf(types.values())) {
				if (resolved.add(m)) m.resolve(this);
			}
		}
	}

	// ---- building

	private Managed<?> managed(Class<?> type) {
		Managed<?> known = types.get(type);
		if (known != null) return known;
		Managed<?> m;
		if (type.isAnnotationPresent(Entity.class)) {
			m = new Entity_<>(type, entityName(type));
		} else if (type.isAnnotationPresent(MappedSuperclass.class)) {
			m = new Mapped<>(type);
		} else {
			m = new Embeddable_<>(type);
		}
		types.put(type, m);
		Class<?> superclass = type.getSuperclass();
		if (m instanceof Identifiable<?> i && superclass != null
			&& (superclass.isAnnotationPresent(Entity.class) || superclass.isAnnotationPresent(MappedSuperclass.class))) {
			i.supertype = (Identifiable<?>) managed(superclass);
		}
		// its fields, or its properties (property access)
		for (JavaMember f : JakartaAnnotations.declared(type)) m.declare(attribute(m, f));
		return m;
	}

	private static String entityName(Class<?> type) {
		String name = type.getAnnotation(Entity.class).name();
		return name.isEmpty() ? type.getSimpleName() : name;
	}

	@SuppressWarnings({ "unchecked", "rawtypes" })
	private Attr<?, ?> attribute(Managed<?> owner, JavaMember f) {
		Class<?> type = f.getType();
		if (f.isAnnotationPresent(OneToMany.class) || f.isAnnotationPresent(ManyToMany.class) || f.isAnnotationPresent(ElementCollection.class)) {
			Attribute.PersistentAttributeType kind = f.isAnnotationPresent(OneToMany.class) ? Attribute.PersistentAttributeType.ONE_TO_MANY
				: f.isAnnotationPresent(ManyToMany.class) ? Attribute.PersistentAttributeType.MANY_TO_MANY : Attribute.PersistentAttributeType.ELEMENT_COLLECTION;
			Class<?> element = argument(f, Map.class.isAssignableFrom(type) ? 1 : 0);
			Class<?> declared = f.isAnnotationPresent(OneToMany.class) ? f.getAnnotation(OneToMany.class).targetEntity()
				: f.isAnnotationPresent(ManyToMany.class) ? f.getAnnotation(ManyToMany.class).targetEntity() : f.getAnnotation(ElementCollection.class).targetClass();
			if (declared != void.class) element = declared;
			Plural p;
			if (Map.class.isAssignableFrom(type)) {
				p = new MapAttr(owner, f, kind, element, argument(f, 0));
			} else if (List.class.isAssignableFrom(type)) {
				p = new ListAttr(owner, f, kind, element);
			} else if (Set.class.isAssignableFrom(type)) {
				p = new SetAttr(owner, f, kind, element);
			} else {
				p = new CollectionAttr(owner, f, kind, element);
			}
			return p;
		}
		boolean id = f.isAnnotationPresent(Id.class) || f.isAnnotationPresent(EmbeddedId.class);
		Attribute.PersistentAttributeType kind = Attribute.PersistentAttributeType.BASIC;
		boolean optional = !type.isPrimitive() && !id;
		if (f.isAnnotationPresent(ManyToOne.class)) {
			kind = Attribute.PersistentAttributeType.MANY_TO_ONE;
			optional = f.getAnnotation(ManyToOne.class).optional();
		} else if (f.isAnnotationPresent(OneToOne.class)) {
			kind = Attribute.PersistentAttributeType.ONE_TO_ONE;
			optional = f.getAnnotation(OneToOne.class).optional();
		} else if (f.isAnnotationPresent(EmbeddedId.class) || f.isAnnotationPresent(Embedded.class) || type.isAnnotationPresent(Embeddable.class)) {
			kind = Attribute.PersistentAttributeType.EMBEDDED;
		} else if (f.isAnnotationPresent(Basic.class) && !f.getAnnotation(Basic.class).optional()) {
			optional = false;
		}
		return new Singular(owner, f, kind, id, f.isAnnotationPresent(Version.class), optional);
	}

	private static Class<?> argument(JavaMember f, int i) {
		if (f.getGenericType() instanceof ParameterizedType p && p.getActualTypeArguments().length > i
			&& p.getActualTypeArguments()[i] instanceof Class<?> c) {
			return c;
		}
		return Object.class;
	}

	/** The type of a value: a managed type of the unit, or a basic one */
	Type<?> typeOf(Class<?> type) {
		if (type.isAnnotationPresent(Entity.class) || type.isAnnotationPresent(Embeddable.class) || type.isRecord() && types.containsKey(type)) {
			return managed(type);
		}
		return new Basic_<>(type);
	}

	// ---- the Metamodel

	@Override
	@SuppressWarnings("unchecked")
	public <X> EntityType<X> entity(Class<X> cls) {
		if (types.get(cls) instanceof Entity_<?> e) return (EntityType<X>) e;
		throw new IllegalArgumentException(cls + " is not an entity of the persistence unit");
	}

	/**
	 * @param name the name of an entity (its {@code @Entity(name)}, or the simple name of its class)
	 * @return its entity type
	 * @throws IllegalArgumentException when it is not one of the unit
	 */
	protected EntityType<?> entityByName(String name) {
		for (Managed<?> m : types.values()) {
			if (m instanceof Entity_<?> e && e.name.equals(name)) return e;
		}
		throw new IllegalArgumentException(name + " is not an entity of the persistence unit");
	}

	@Override
	@SuppressWarnings("unchecked")
	public <X> ManagedType<X> managedType(Class<X> cls) {
		Managed<?> m = types.get(cls);
		if (m == null) throw new IllegalArgumentException(cls + " is not a managed type of the persistence unit");
		return (ManagedType<X>) m;
	}

	@Override
	@SuppressWarnings("unchecked")
	public <X> EmbeddableType<X> embeddable(Class<X> cls) {
		if (types.get(cls) instanceof Embeddable_<?> e) return (EmbeddableType<X>) e;
		throw new IllegalArgumentException(cls + " is not an embeddable of the persistence unit");
	}

	@Override
	public Set<ManagedType<?>> getManagedTypes() {
		return Collections.unmodifiableSet(new LinkedHashSet<>(types.values()));
	}

	@Override
	public Set<EntityType<?>> getEntities() {
		Set<EntityType<?>> set = new LinkedHashSet<>();
		for (Managed<?> m : types.values()) {
			if (m instanceof Entity_<?> e) set.add(e);
		}
		return Collections.unmodifiableSet(set);
	}

	@Override
	public Set<EmbeddableType<?>> getEmbeddables() {
		Set<EmbeddableType<?>> set = new LinkedHashSet<>();
		for (Managed<?> m : types.values()) {
			if (m instanceof Embeddable_<?> e) set.add(e);
		}
		return Collections.unmodifiableSet(set);
	}

	/**
	 * Fills the fields of the classes of the static metamodel ({@code @StaticMetamodel}, the class {@code X_} of each
	 * managed type X), as the specification asks of a provider.
	 */
	public void populateStatic() {
		for (Managed<?> m : types.values()) {
			Class<?> type = m.getJavaType();
			Class<?> meta;
			try {
				meta = Class.forName(type.getName() + "_", true, type.getClassLoader());
			} catch (ClassNotFoundException | LinkageError e) {
				continue;
			}
			StaticMetamodel sm = meta.getAnnotation(StaticMetamodel.class);
			if (sm == null || sm.value() != type) continue;
			for (Field f : meta.getDeclaredFields()) {
				if (!Modifier.isStatic(f.getModifiers()) || !Attribute.class.isAssignableFrom(f.getType())) continue;
				Attr<?, ?> a = m.declared.get(f.getName());
				if (a == null) continue;
				try {
					f.set(null, a);
				} catch (IllegalAccessException | IllegalArgumentException e) {
					// a field the provider can't write (not public): the application doesn't get it
				}
			}
		}
	}

	// ---- the types

	/** A basic type */
	static final class Basic_<X> implements BasicType<X> {
		private final Class<X> type;

		@SuppressWarnings("unchecked")
		Basic_(Class<?> type) {
			this.type = (Class<X>) type;
		}

		@Override
		public PersistenceType getPersistenceType() {
			return PersistenceType.BASIC;
		}

		@Override
		public Class<X> getJavaType() {
			return type;
		}
	}

	/** A managed type: its attributes, its own and (for an identifiable one) those of its supertype */
	abstract static class Managed<X> implements ManagedType<X> {
		final Class<X> type;
		final Map<String, Attr<X, ?>> declared = new LinkedHashMap<>();

		@SuppressWarnings("unchecked")
		Managed(Class<?> type) {
			this.type = (Class<X>) type;
		}

		@SuppressWarnings("unchecked")
		void declare(Attr<?, ?> a) {
			declared.put(a.getName(), (Attr<X, ?>) a);
		}

		void resolve(GatewayMetamodel metamodel) {
			for (Attr<X, ?> a : declared.values()) a.resolve(metamodel);
		}

		/** @return the supertype whose attributes this one has too, or null */
		Managed<? super X> parent() {
			return null;
		}

		@Override
		public Class<X> getJavaType() {
			return type;
		}

		@Override
		@SuppressWarnings({ "unchecked", "rawtypes" })
		public Set<Attribute<? super X, ?>> getAttributes() {
			Set<Attribute<? super X, ?>> all = new LinkedHashSet<>();
			if (parent() != null) all.addAll((Set) parent().getAttributes());
			all.addAll(declared.values());
			return Collections.unmodifiableSet(all);
		}

		@Override
		public Set<Attribute<X, ?>> getDeclaredAttributes() {
			return Collections.unmodifiableSet(new LinkedHashSet<>(declared.values()));
		}

		@Override
		public Attribute<? super X, ?> getAttribute(String name) {
			Attr<X, ?> a = declared.get(name);
			if (a != null) return a;
			if (parent() != null) return parent().getAttribute(name);
			throw new IllegalArgumentException(type.getSimpleName() + " has no attribute " + name);
		}

		@Override
		public Attribute<X, ?> getDeclaredAttribute(String name) {
			Attr<X, ?> a = declared.get(name);
			if (a == null) throw new IllegalArgumentException(type.getSimpleName() + " declares no attribute " + name);
			return a;
		}

		@SuppressWarnings("unchecked")
		private <A> A as(Attribute<?, ?> a, Class<A> kind, String name) {
			if (!kind.isInstance(a)) throw new IllegalArgumentException(type.getSimpleName() + "." + name + " is not a " + kind.getSimpleName());
			return (A) a;
		}

		private static void check(Attribute<?, ?> a, Class<?> expected) {
			Class<?> actual = a instanceof PluralAttribute<?, ?, ?> p ? p.getElementType().getJavaType() : a.getJavaType();
			if (expected != null && !box(expected).isAssignableFrom(box(actual)) && !box(actual).isAssignableFrom(box(expected))) {
				throw new IllegalArgumentException(a.getName() + " is of " + actual.getName() + ", not of " + expected.getName());
			}
		}

		@Override
		@SuppressWarnings("unchecked")
		public <Y> SingularAttribute<? super X, Y> getSingularAttribute(String name, Class<Y> type) {
			SingularAttribute<? super X, ?> a = getSingularAttribute(name);
			check(a, type);
			return (SingularAttribute<? super X, Y>) a;
		}

		@Override
		@SuppressWarnings("unchecked")
		public <Y> SingularAttribute<X, Y> getDeclaredSingularAttribute(String name, Class<Y> type) {
			SingularAttribute<X, ?> a = getDeclaredSingularAttribute(name);
			check(a, type);
			return (SingularAttribute<X, Y>) a;
		}

		@Override
		@SuppressWarnings({ "unchecked", "rawtypes" })
		public Set<SingularAttribute<? super X, ?>> getSingularAttributes() {
			Set set = new LinkedHashSet<>();
			for (Attribute<? super X, ?> a : getAttributes()) {
				if (a instanceof SingularAttribute) set.add(a);
			}
			return Collections.unmodifiableSet(set);
		}

		@Override
		@SuppressWarnings({ "unchecked", "rawtypes" })
		public Set<SingularAttribute<X, ?>> getDeclaredSingularAttributes() {
			Set set = new LinkedHashSet<>();
			for (Attr<X, ?> a : declared.values()) {
				if (a instanceof SingularAttribute) set.add(a);
			}
			return Collections.unmodifiableSet(set);
		}

		@Override
		@SuppressWarnings({ "unchecked", "rawtypes" })
		public Set<PluralAttribute<? super X, ?, ?>> getPluralAttributes() {
			Set set = new LinkedHashSet<>();
			for (Attribute<? super X, ?> a : getAttributes()) {
				if (a instanceof PluralAttribute) set.add(a);
			}
			return Collections.unmodifiableSet(set);
		}

		@Override
		@SuppressWarnings({ "unchecked", "rawtypes" })
		public Set<PluralAttribute<X, ?, ?>> getDeclaredPluralAttributes() {
			Set set = new LinkedHashSet<>();
			for (Attr<X, ?> a : declared.values()) {
				if (a instanceof PluralAttribute) set.add(a);
			}
			return Collections.unmodifiableSet(set);
		}

		@Override
		@SuppressWarnings("unchecked")
		public SingularAttribute<? super X, ?> getSingularAttribute(String name) {
			return as(getAttribute(name), SingularAttribute.class, name);
		}

		@Override
		@SuppressWarnings("unchecked")
		public SingularAttribute<X, ?> getDeclaredSingularAttribute(String name) {
			return as(getDeclaredAttribute(name), SingularAttribute.class, name);
		}

		@Override
		@SuppressWarnings("unchecked")
		public <E> CollectionAttribute<? super X, E> getCollection(String name, Class<E> elementType) {
			CollectionAttribute<? super X, ?> a = getCollection(name);
			check(a, elementType);
			return (CollectionAttribute<? super X, E>) a;
		}

		@Override
		@SuppressWarnings("unchecked")
		public <E> CollectionAttribute<X, E> getDeclaredCollection(String name, Class<E> elementType) {
			CollectionAttribute<X, ?> a = getDeclaredCollection(name);
			check(a, elementType);
			return (CollectionAttribute<X, E>) a;
		}

		@Override
		@SuppressWarnings("unchecked")
		public <E> SetAttribute<? super X, E> getSet(String name, Class<E> elementType) {
			SetAttribute<? super X, ?> a = getSet(name);
			check(a, elementType);
			return (SetAttribute<? super X, E>) a;
		}

		@Override
		@SuppressWarnings("unchecked")
		public <E> SetAttribute<X, E> getDeclaredSet(String name, Class<E> elementType) {
			SetAttribute<X, ?> a = getDeclaredSet(name);
			check(a, elementType);
			return (SetAttribute<X, E>) a;
		}

		@Override
		@SuppressWarnings("unchecked")
		public <E> ListAttribute<? super X, E> getList(String name, Class<E> elementType) {
			ListAttribute<? super X, ?> a = getList(name);
			check(a, elementType);
			return (ListAttribute<? super X, E>) a;
		}

		@Override
		@SuppressWarnings("unchecked")
		public <E> ListAttribute<X, E> getDeclaredList(String name, Class<E> elementType) {
			ListAttribute<X, ?> a = getDeclaredList(name);
			check(a, elementType);
			return (ListAttribute<X, E>) a;
		}

		@Override
		@SuppressWarnings("unchecked")
		public <K, V> MapAttribute<? super X, K, V> getMap(String name, Class<K> keyType, Class<V> valueType) {
			MapAttribute<? super X, ?, ?> a = getMap(name);
			check(a, valueType);
			return (MapAttribute<? super X, K, V>) a;
		}

		@Override
		@SuppressWarnings("unchecked")
		public <K, V> MapAttribute<X, K, V> getDeclaredMap(String name, Class<K> keyType, Class<V> valueType) {
			MapAttribute<X, ?, ?> a = getDeclaredMap(name);
			check(a, valueType);
			return (MapAttribute<X, K, V>) a;
		}

		@Override
		@SuppressWarnings("unchecked")
		public CollectionAttribute<? super X, ?> getCollection(String name) {
			return as(getAttribute(name), CollectionAttribute.class, name);
		}

		@Override
		@SuppressWarnings("unchecked")
		public CollectionAttribute<X, ?> getDeclaredCollection(String name) {
			return as(getDeclaredAttribute(name), CollectionAttribute.class, name);
		}

		@Override
		@SuppressWarnings("unchecked")
		public SetAttribute<? super X, ?> getSet(String name) {
			return as(getAttribute(name), SetAttribute.class, name);
		}

		@Override
		@SuppressWarnings("unchecked")
		public SetAttribute<X, ?> getDeclaredSet(String name) {
			return as(getDeclaredAttribute(name), SetAttribute.class, name);
		}

		@Override
		@SuppressWarnings("unchecked")
		public ListAttribute<? super X, ?> getList(String name) {
			return as(getAttribute(name), ListAttribute.class, name);
		}

		@Override
		@SuppressWarnings("unchecked")
		public ListAttribute<X, ?> getDeclaredList(String name) {
			return as(getDeclaredAttribute(name), ListAttribute.class, name);
		}

		@Override
		@SuppressWarnings("unchecked")
		public MapAttribute<? super X, ?, ?> getMap(String name) {
			return as(getAttribute(name), MapAttribute.class, name);
		}

		@Override
		@SuppressWarnings("unchecked")
		public MapAttribute<X, ?, ?> getDeclaredMap(String name) {
			return as(getDeclaredAttribute(name), MapAttribute.class, name);
		}

		@Override
		public String toString() {
			return getPersistenceType() + " " + type.getSimpleName();
		}
	}

	/** An entity or a mapped superclass: its id and its version, its own or of its supertype */
	abstract static class Identifiable<X> extends Managed<X> implements IdentifiableType<X> {
		Identifiable<?> supertype;

		Identifiable(Class<?> type) {
			super(type);
		}

		@Override
		@SuppressWarnings("unchecked")
		Managed<? super X> parent() {
			return (Managed<? super X>) supertype;
		}

		@Override
		@SuppressWarnings("unchecked")
		public IdentifiableType<? super X> getSupertype() {
			return (IdentifiableType<? super X>) supertype;
		}

		private List<Singular<?, ?>> ids() {
			List<Singular<?, ?>> ids = new java.util.ArrayList<>();
			for (Attribute<? super X, ?> a : getAttributes()) {
				if (a instanceof Singular<?, ?> s && s.isId()) ids.add(s);
			}
			return ids;
		}

		private Singular<?, ?> version() {
			for (Attribute<? super X, ?> a : getAttributes()) {
				if (a instanceof Singular<?, ?> s && s.isVersion()) return s;
			}
			return null;
		}

		@Override
		@SuppressWarnings("unchecked")
		public <Y> SingularAttribute<? super X, Y> getId(Class<Y> type) {
			List<Singular<?, ?>> ids = ids();
			if (ids.size() != 1) throw new IllegalArgumentException(this.type.getSimpleName() + " has an @IdClass: getIdClassAttributes()");
			Managed.check(ids.get(0), type);
			return (SingularAttribute<? super X, Y>) ids.get(0);
		}

		@Override
		@SuppressWarnings("unchecked")
		public <Y> SingularAttribute<X, Y> getDeclaredId(Class<Y> type) {
			SingularAttribute<? super X, Y> id = getId(type);
			if (id.getDeclaringType() != this) throw new IllegalArgumentException(this.type.getSimpleName() + " doesn't declare its id");
			return (SingularAttribute<X, Y>) id;
		}

		@Override
		@SuppressWarnings("unchecked")
		public <Y> SingularAttribute<? super X, Y> getVersion(Class<Y> type) {
			Singular<?, ?> v = version();
			if (v == null) throw new IllegalArgumentException(this.type.getSimpleName() + " has no @Version");
			Managed.check(v, type);
			return (SingularAttribute<? super X, Y>) v;
		}

		@Override
		@SuppressWarnings("unchecked")
		public <Y> SingularAttribute<X, Y> getDeclaredVersion(Class<Y> type) {
			SingularAttribute<? super X, Y> v = getVersion(type);
			if (v.getDeclaringType() != this) throw new IllegalArgumentException(this.type.getSimpleName() + " doesn't declare its version");
			return (SingularAttribute<X, Y>) v;
		}

		@Override
		public boolean hasSingleIdAttribute() {
			return ids().size() == 1 && !type.isAnnotationPresent(IdClass.class);
		}

		@Override
		public boolean hasVersionAttribute() {
			return version() != null;
		}

		@Override
		@SuppressWarnings({ "unchecked", "rawtypes" })
		public Set<SingularAttribute<? super X, ?>> getIdClassAttributes() {
			if (hasSingleIdAttribute()) throw new IllegalArgumentException(type.getSimpleName() + " has no @IdClass");
			return Collections.unmodifiableSet(new LinkedHashSet(ids()));
		}

		@Override
		public Type<?> getIdType() {
			for (Class<?> c = type; c != null; c = c.getSuperclass()) {
				if (c.isAnnotationPresent(IdClass.class)) return new Basic_<>(c.getAnnotation(IdClass.class).value());
			}
			List<Singular<?, ?>> ids = ids();
			return ids.isEmpty() ? null : ids.get(0).getType();
		}
	}

	/** An entity */
	static final class Entity_<X> extends Identifiable<X> implements EntityType<X> {
		final String name;

		Entity_(Class<?> type, String name) {
			super(type);
			this.name = name;
		}

		@Override
		public String getName() {
			return name;
		}

		@Override
		public PersistenceType getPersistenceType() {
			return PersistenceType.ENTITY;
		}

		@Override
		public BindableType getBindableType() {
			return BindableType.ENTITY_TYPE;
		}

		@Override
		public Class<X> getBindableJavaType() {
			return type;
		}
	}

	/** A mapped superclass */
	static final class Mapped<X> extends Identifiable<X> implements MappedSuperclassType<X> {
		Mapped(Class<?> type) {
			super(type);
		}

		@Override
		public PersistenceType getPersistenceType() {
			return PersistenceType.MAPPED_SUPERCLASS;
		}
	}

	/** An embeddable (a record too) */
	static final class Embeddable_<X> extends Managed<X> implements EmbeddableType<X> {
		Embeddable_(Class<?> type) {
			super(type);
		}

		@Override
		public PersistenceType getPersistenceType() {
			return PersistenceType.EMBEDDABLE;
		}
	}

	// ---- the attributes

	/** An attribute: a field or a property of a managed type */
	abstract static class Attr<X, Y> implements Attribute<X, Y> {
		final Managed<X> owner;
		final JavaMember field;
		final PersistentAttributeType kind;

		@SuppressWarnings("unchecked")
		Attr(Managed<?> owner, JavaMember field, PersistentAttributeType kind) {
			this.owner = (Managed<X>) owner;
			this.field = field;
			this.kind = kind;
		}

		abstract void resolve(GatewayMetamodel metamodel);

		@Override
		public String getName() {
			return field.getName();
		}

		@Override
		public PersistentAttributeType getPersistentAttributeType() {
			return kind;
		}

		@Override
		public ManagedType<X> getDeclaringType() {
			return owner;
		}

		@Override
		public Member getJavaMember() {
			return field.member();
		}

		@Override
		public boolean isAssociation() {
			return kind == PersistentAttributeType.MANY_TO_ONE || kind == PersistentAttributeType.ONE_TO_ONE || kind == PersistentAttributeType.ONE_TO_MANY
				|| kind == PersistentAttributeType.MANY_TO_MANY;
		}

		@Override
		public String toString() {
			return owner.type.getSimpleName() + "." + getName();
		}
	}

	/** A singular attribute: a basic value, an embedded one, a relation to one entity */
	static final class Singular<X, T> extends Attr<X, T> implements SingularAttribute<X, T> {
		private final boolean id;
		private final boolean version;
		private final boolean optional;
		private Type<T> type;

		Singular(Managed<?> owner, JavaMember field, PersistentAttributeType kind, boolean id, boolean version, boolean optional) {
			super(owner, field, kind);
			this.id = id;
			this.version = version;
			this.optional = optional;
		}

		@Override
		@SuppressWarnings("unchecked")
		void resolve(GatewayMetamodel metamodel) {
			type = (Type<T>) metamodel.typeOf(field.getType());
		}

		@Override
		@SuppressWarnings("unchecked")
		public Class<T> getJavaType() {
			return (Class<T>) field.getType();
		}

		@Override
		public boolean isCollection() {
			return false;
		}

		@Override
		public boolean isId() {
			return id;
		}

		@Override
		public boolean isVersion() {
			return version;
		}

		@Override
		public boolean isOptional() {
			return optional;
		}

		@Override
		public Type<T> getType() {
			return type;
		}

		@Override
		public Bindable.BindableType getBindableType() {
			return Bindable.BindableType.SINGULAR_ATTRIBUTE;
		}

		@Override
		public Class<T> getBindableJavaType() {
			return getJavaType();
		}
	}

	/** A plural attribute: a collection of entities or of values */
	abstract static class Plural<X, C, E> extends Attr<X, C> implements PluralAttribute<X, C, E> {
		final Class<E> element;
		private Type<E> elementType;

		@SuppressWarnings("unchecked")
		Plural(Managed<?> owner, JavaMember field, PersistentAttributeType kind, Class<?> element) {
			super(owner, field, kind);
			this.element = (Class<E>) element;
		}

		@Override
		@SuppressWarnings("unchecked")
		void resolve(GatewayMetamodel metamodel) {
			elementType = (Type<E>) metamodel.typeOf(element);
		}

		@Override
		@SuppressWarnings("unchecked")
		public Class<C> getJavaType() {
			return (Class<C>) field.getType();
		}

		@Override
		public boolean isCollection() {
			return true;
		}

		@Override
		public Type<E> getElementType() {
			return elementType;
		}

		@Override
		public Bindable.BindableType getBindableType() {
			return Bindable.BindableType.PLURAL_ATTRIBUTE;
		}

		@Override
		public Class<E> getBindableJavaType() {
			return element;
		}
	}

	static final class CollectionAttr<X, E> extends Plural<X, Collection<E>, E> implements CollectionAttribute<X, E> {
		CollectionAttr(Managed<?> owner, JavaMember field, PersistentAttributeType kind, Class<?> element) {
			super(owner, field, kind, element);
		}

		@Override
		public CollectionType getCollectionType() {
			return CollectionType.COLLECTION;
		}
	}

	static final class SetAttr<X, E> extends Plural<X, Set<E>, E> implements SetAttribute<X, E> {
		SetAttr(Managed<?> owner, JavaMember field, PersistentAttributeType kind, Class<?> element) {
			super(owner, field, kind, element);
		}

		@Override
		public CollectionType getCollectionType() {
			return CollectionType.SET;
		}
	}

	static final class ListAttr<X, E> extends Plural<X, List<E>, E> implements ListAttribute<X, E> {
		ListAttr(Managed<?> owner, JavaMember field, PersistentAttributeType kind, Class<?> element) {
			super(owner, field, kind, element);
		}

		@Override
		public CollectionType getCollectionType() {
			return CollectionType.LIST;
		}
	}

	static final class MapAttr<X, K, V> extends Plural<X, Map<K, V>, V> implements MapAttribute<X, K, V> {
		private final Class<K> key;

		@SuppressWarnings("unchecked")
		MapAttr(Managed<?> owner, JavaMember field, PersistentAttributeType kind, Class<?> element, Class<?> key) {
			super(owner, field, kind, element);
			this.key = (Class<K>) key;
		}

		@Override
		public CollectionType getCollectionType() {
			return CollectionType.MAP;
		}

		@Override
		public Class<K> getKeyJavaType() {
			return key;
		}

		@Override
		public Type<K> getKeyType() {
			return new Basic_<>(key);
		}
	}

	static Class<?> box(Class<?> type) {
		if (!type.isPrimitive()) return type;
		if (type == int.class) return Integer.class;
		if (type == long.class) return Long.class;
		if (type == boolean.class) return Boolean.class;
		if (type == double.class) return Double.class;
		if (type == float.class) return Float.class;
		if (type == short.class) return Short.class;
		if (type == byte.class) return Byte.class;
		if (type == char.class) return Character.class;
		return Void.class;
	}
}
