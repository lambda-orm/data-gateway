package support;

import static support.Matrix.is;
import static support.Matrix.that;

import jakarta.persistence.EntityManager;
import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.LocalTime;
import java.util.List;
import java.util.UUID;
import java.util.function.Consumer;
import java.util.function.Function;
import support.Model.*;

/** The annotations: each class is written, and read by another EntityManager */
final class Mapping {
	private Mapping() {
	}

	static void write(Consumer<EntityManager> work) {
		EntityManager em = Main.emf.createEntityManager();
		try {
			em.getTransaction().begin();
			work.accept(em);
			em.getTransaction().commit();
		} finally {
			if (em.getTransaction().isActive()) em.getTransaction().rollback();
			em.close();
		}
	}

	static <T> T read(Function<EntityManager, T> work) {
		EntityManager em = Main.emf.createEntityManager();
		try {
			return work.apply(em);
		} finally {
			em.close();
		}
	}

	/** what is written of a class, and what is read back of it */
	static <T> void both(T entity, Function<T, Object> id, Function<T, Object> value, Object expected) {
		write(em -> em.persist(entity));
		@SuppressWarnings("unchecked")
		Class<T> type = (Class<T>) entity.getClass();
		is(read(em -> value.apply(em.find(type, id.apply(entity)))), expected);
	}

	private static void type(Matrix m, String name, Consumer<Types> set, Function<Types, Object> get, Object expected) {
		m.yes(name, () -> {
			Types t = new Types();
			set.accept(t);
			both(t, x -> x.id, get, expected);
		});
	}

	static void run(Matrix m) {
		m.area("Mapping");
		m.feature("basic-types", "Basic types");
		type(m, "String", t -> t.text = "ñandú 'x'", t -> t.text, "ñandú 'x'");
		type(m, "int, Long, Double", t -> { t.whole = 7; t.big = 2_147_483_647L; t.real = 1.25; }, t -> List.of(t.big, t.whole, t.real), List.of(2_147_483_647L, 7, 1.25));
		m.no("a Long greater than 2 147 483 647 (written as 2 147 483 647, without an error)", "expected 2147483648, got 2147483647", () -> {
			Types t = new Types();
			t.big = 2_147_483_648L;
			both(t, x -> x.id, x -> x.big, 2_147_483_648L);
		});
		type(m, "BigDecimal", t -> t.amount = new BigDecimal("12345.67"), t -> t.amount, new BigDecimal("12345.67"));
		type(m, "boolean", t -> t.flag = true, t -> t.flag, true);
		type(m, "LocalDate", t -> t.day = LocalDate.of(2026, 2, 3), t -> t.day, LocalDate.of(2026, 2, 3));
		type(m, "LocalTime", t -> t.hour = LocalTime.of(10, 20, 30), t -> t.hour, LocalTime.of(10, 20, 30));
		type(m, "LocalDateTime", t -> t.moment = LocalDateTime.of(2026, 2, 3, 4, 5, 6), t -> t.moment, LocalDateTime.of(2026, 2, 3, 4, 5, 6));
		type(m, "Instant", t -> t.instant = Instant.parse("2026-02-03T04:05:06Z"), t -> t.instant, Instant.parse("2026-02-03T04:05:06Z"));
		UUID code = UUID.fromString("5f0c1a52-6f0e-4e0a-9f39-0f5a4b6c7d8e");
		type(m, "UUID", t -> t.code = code, t -> t.code, code);
		type(m, "byte[]", t -> t.bytes = new byte[] { 1, 2, -3 }, t -> java.util.Arrays.toString(t.bytes), "[1, 2, -3]");
		type(m, "@Lob", t -> t.longText = "x".repeat(20_000), t -> t.longText.length(), 20_000);
		m.feature("enums", "Enums (@Enumerated)");
		type(m, "STRING", t -> t.byName = Level.GOLD, t -> t.byName, Level.GOLD);
		type(m, "ORDINAL", t -> t.byOrdinal = Level.GOLD, t -> t.byOrdinal, Level.GOLD);
		m.feature("converters", "Converters (@Convert)");
		type(m, "an AttributeConverter", t -> t.price = new Money("EUR", new BigDecimal("9.90")), t -> t.price, new Money("EUR", new BigDecimal("9.90")));
		m.feature("transient", "@Transient");
		type(m, "not written", t -> t.notStored = "y", t -> t.notStored, "x");
		m.feature("embedded", "Embedded values (@Embedded)");
		type(m, "@Embedded", t -> t.home = new Address("Salta", "4400"), t -> t.home.city + t.home.zip, "Salta4400");
		type(m, "@AttributeOverride", t -> t.work = new Address("Jujuy", "4600"), t -> t.work.city + t.work.zip, "Jujuy4600");
		m.no("a relation inside an @Embeddable", "a relation inside an embeddable is not supported", () -> Main.factory("relation-in-embeddable"));

		m.feature("generated-ids", "Generated ids (@GeneratedValue)");
		m.yes("IDENTITY", () -> {
			Courier c = new Courier();
			c.name = "slow";
			both(c, x -> x.id, x -> x.name, "slow");
		});
		m.yes("SEQUENCE", () -> {
			BySequence s = new BySequence();
			s.name = "s";
			both(s, x -> x.id, x -> x.name, "s");
		});
		m.yes("UUID", () -> {
			ByUuid u = new ByUuid();
			u.name = "u";
			both(u, x -> x.id, x -> x.name, "u");
		});
		m.feature("composite-ids", "Composite ids");
		m.yes("@EmbeddedId", () -> {
			Seat s = new Seat();
			s.id = new SeatId("A", 1);
			s.name = "window";
			both(s, x -> x.id, x -> x.name, "window");
		});
		m.yes("@IdClass", () -> {
			Shelf s = new Shelf();
			s.room = "B";
			s.num = 2;
			s.name = "top";
			both(s, x -> new SeatId("B", 2), x -> x.name, "top");
		});
		m.feature("maps-id", "Id taken from a relation (@MapsId)");
		m.yes("@MapsId", () -> {
			Owner o = new Owner();
			o.name = "ana";
			Passport p = new Passport();
			p.owner = o;
			p.number = "AR1";
			write(em -> { em.persist(o); em.persist(p); });
			is(read(em -> { Passport x = em.find(Passport.class, o.id); return x.number + x.owner.name; }), "AR1ana");
		});

		m.feature("relations", "Relations");
		Team team = new Team();
		m.yes("@OneToOne, of both sides", () -> {
			team.name = "reds";
			team.badge = new Badge();
			team.badge.shape = "round";
			Player player = new Player();
			player.name = "leo";
			team.players.add(player);
			Coach coach = new Coach();
			coach.name = "pep";
			team.coaches.add(coach);
			team.colors.addAll(List.of("red", "white"));
			team.venues.add(new Address("Cordoba", "5000"));
			team.years.addAll(List.of(1999, 1978, 2022));
			write(em -> em.persist(team));
			is(read(em -> em.find(Team.class, team.id).badge.shape), "round");
			is(read(em -> em.find(Badge.class, team.badge.id).team.name), "reds");
		});
		m.no("@OneToOne: the other side of one read with its owner", "it is null", () -> read(em -> {
			that(em.find(Team.class, team.id).badge.team != null, "it is null");
			return null;
		}));
		m.yes("@ManyToOne and @OneToMany(mappedBy)", () -> is(read(em -> {
			Customer c = em.createQuery("SELECT c FROM Customer c WHERE c.name = 'ada'", Customer.class).getSingleResult();
			return c.purchases.size() + c.purchases.get(0).customer.name;
		}), "2ada"));
		m.yes("@OneToMany with @JoinColumn", () -> is(read(em -> em.find(Team.class, team.id).players.get(0).name), "leo"));
		m.yes("@OneToMany with @JoinTable", () -> is(read(em -> em.find(Team.class, team.id).coaches.get(0).name), "pep"));
		m.yes("@ManyToMany, of both sides", () -> is(read(em -> em.find(Tag.class, "red").purchases.size() + " "
			+ em.createQuery("SELECT p FROM Purchase p WHERE p.units = 1", Purchase.class).getSingleResult().tags.size()), "2 2"));
		m.feature("element-collections", "Collections of values (@ElementCollection)");
		m.yes("of basic values", () -> is(read(em -> new java.util.TreeSet<>(em.find(Team.class, team.id).colors).toString()), "[red, white]"));
		m.yes("of an @Embeddable", () -> is(read(em -> em.find(Team.class, team.id).venues.get(0).city), "Cordoba"));
		m.no("a Map", "@ElementCollection needs", () -> Main.factory("map-of-values"));
		m.feature("ordered-lists", "Order of the collections");
		m.yes("@OrderBy", () -> is(read(em -> em.createQuery("SELECT c FROM Customer c WHERE c.name = 'ada'", Customer.class).getSingleResult().purchases.stream().map(p -> p.units).toList()), List.of(1, 2)));
		m.yes("@OrderColumn of values", () -> is(read(em -> List.copyOf(em.find(Team.class, team.id).years)), List.of(1999, 1978, 2022)));
		m.yes("@OrderColumn of entities", () -> {
			TodoList l = new TodoList();
			l.name = "home";
			l.todos.addAll(List.of(new Todo("z"), new Todo("a"), new Todo("m")));
			write(em -> em.persist(l));
			is(read(em -> em.find(TodoList.class, l.id).todos.stream().map(t -> t.what).toList()), List.of("z", "a", "m"));
		});
		m.no("@OrderColumn of a @ManyToMany", "@OrderColumn of a @ManyToMany is not supported", () -> Main.factory("order-column-many"));
		m.feature("maps", "Maps of entities");
		Album album = new Album();
		m.yes("@MapKey", () -> {
			album.name = "live";
			Track t = new Track();
			t.title = "intro";
			t.album = album;
			album.tracks.put("intro", t);
			Cover c = new Cover();
			c.artist = "kim";
			album.covers.put("front", c);
			write(em -> em.persist(album));
			is(read(em -> em.find(Album.class, album.id).tracks.get("intro").title), "intro");
		});
		m.yes("@MapKeyColumn", () -> is(read(em -> em.find(Album.class, album.id).covers.get("front").artist), "kim"));
		m.no("@MapKeyJoinColumn (an entity as the key)", "@MapKeyJoinColumn) is not supported", () -> Main.factory("map-key-join"));

		m.feature("inheritance", "Inheritance");
		m.yes("SINGLE_TABLE", () -> {
			CardPayment p = new CardPayment();
			p.amount = 5;
			p.brand = "visa";
			write(em -> em.persist(p));
			that(read(em -> em.find(Payment.class, p.id)) instanceof CardPayment c && "visa".equals(c.brand), "the class of the row");
		});
		m.yes("JOINED", () -> {
			Phone p = new Phone();
			p.name = "mobile";
			p.number = "123";
			write(em -> em.persist(p));
			that(read(em -> em.find(Device.class, p.id)) instanceof Phone x && "123".equals(x.number) && "mobile".equals(x.name), "the class of the row");
		});
		m.yes("@MappedSuperclass", () -> {
			Note n = new Note();
			n.text = "hi";
			both(n, x -> x.id, x -> x.createdBy, "listener");
		});
		m.no("TABLE_PER_CLASS", "@Inheritance(TABLE_PER_CLASS) is not supported", () -> Main.factory("table-per-class"));
		m.feature("secondary-table", "@SecondaryTable");
		m.yes("written and read", () -> {
			Manual x = new Manual();
			x.title = "tv";
			x.body = "press on";
			both(x, y -> y.id, y -> y.title + y.body, "tvpress on");
		});
		m.feature("property-access", "Access by the getters (@Access)");
		m.yes("PROPERTY", () -> {
			Accessor a = new Accessor();
			a.setName(" ann ");
			both(a, Accessor::getId, Accessor::getName, "ann");
		});
	}
}
