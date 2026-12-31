package support;

import jakarta.persistence.*;
import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.LocalTime;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.UUID;

/** The classes of the unit: a shop. Its schema of λORM is generated from these annotations (SchemaGeneration). */
public final class Model {
	private Model() {
	}

	public enum Level { BASIC, GOLD }

	public record Money(String currency, BigDecimal amount) {
	}

	@Converter
	public static class MoneyConverter implements AttributeConverter<Money, String> {
		@Override
		public String convertToDatabaseColumn(Money m) {
			return m == null ? null : m.currency() + " " + m.amount();
		}

		@Override
		public Money convertToEntityAttribute(String s) {
			return s == null ? null : new Money(s.substring(0, 3), new BigDecimal(s.substring(4)));
		}
	}

	@Embeddable
	public static class Address {
		public String city;
		public String zip;

		public Address() {
		}

		public Address(String city, String zip) {
			this.city = city;
			this.zip = zip;
		}
	}

	// ---- the types of the fields

	@Entity
	@Table(name = "SUP_TYPES")
	public static class Types {
		@Id
		@GeneratedValue(strategy = GenerationType.IDENTITY)
		public Long id;
		@Column(length = 80)
		public String text;
		public int whole;
		public Long big;
		public Double real;
		@Column(precision = 12, scale = 2)
		public BigDecimal amount;
		public boolean flag;
		public LocalDate day;
		public LocalTime hour;
		public LocalDateTime moment;
		public Instant instant;
		public UUID code;
		public byte[] bytes;
		@Lob
		public String longText;
		@Enumerated(EnumType.STRING)
		public Level byName;
		@Enumerated(EnumType.ORDINAL)
		public Level byOrdinal;
		@Convert(converter = MoneyConverter.class)
		public Money price;
		@Transient
		public String notStored = "x";
		@Embedded
		public Address home;
		@Embedded
		@AttributeOverride(name = "city", column = @Column(name = "WORK_CITY"))
		@AttributeOverride(name = "zip", column = @Column(name = "WORK_ZIP"))
		public Address work;
	}

	// ---- the ids

	@Entity
	@Table(name = "SUP_BY_SEQUENCE")
	public static class BySequence {
		@Id
		@GeneratedValue(strategy = GenerationType.SEQUENCE)
		public Long id;
		public String name;
	}

	@Entity
	@Table(name = "SUP_BY_UUID")
	public static class ByUuid {
		@Id
		@GeneratedValue(strategy = GenerationType.UUID)
		public UUID id;
		public String name;
	}

	@Embeddable
	public static class SeatId {
		public String room;
		public int num;

		public SeatId() {
		}

		public SeatId(String room, int num) {
			this.room = room;
			this.num = num;
		}

		@Override
		public boolean equals(Object o) {
			return o instanceof SeatId s && s.num == num && Objects.equals(s.room, room);
		}

		@Override
		public int hashCode() {
			return Objects.hash(room, num);
		}
	}

	@Entity
	@Table(name = "SUP_SEATS")
	public static class Seat {
		@EmbeddedId
		public SeatId id;
		public String name;
	}

	@Entity
	@Table(name = "SUP_SHELVES")
	@IdClass(SeatId.class)
	public static class Shelf {
		@Id
		public String room;
		@Id
		public int num;
		public String name;
	}

	@Entity
	@Table(name = "SUP_PASSPORTS")
	public static class Passport {
		@Id
		public Long id;
		@MapsId
		@OneToOne
		@JoinColumn(name = "OWNER_ID")
		public Owner owner;
		public String number;
	}

	@Entity
	@Table(name = "SUP_OWNERS")
	public static class Owner {
		@Id
		@GeneratedValue(strategy = GenerationType.IDENTITY)
		public Long id;
		public String name;
	}

	// ---- the shop: the fixture of the queries

	@NamedQuery(name = "Customer.byCity", query = "SELECT c FROM Customer c WHERE c.address.city = :city ORDER BY c.name")
	@NamedEntityGraph(name = "Customer.purchases", attributeNodes = @NamedAttributeNode("purchases"))
	@NamedStoredProcedureQuery(name = "Customer.count", procedureName = "countCustomers", parameters = {
		@StoredProcedureParameter(name = "city", type = String.class, mode = ParameterMode.IN),
		@StoredProcedureParameter(name = "total", type = Integer.class, mode = ParameterMode.OUT) })
	@Entity
	@Table(name = "SUP_CUSTOMERS")
	public static class Customer {
		@Id
		@GeneratedValue(strategy = GenerationType.IDENTITY)
		public Long id;
		@Column(nullable = false, unique = true)
		public String name;
		public String email;
		@Column(precision = 12, scale = 2)
		public BigDecimal credit;
		public int score;
		public LocalDate since;
		@Enumerated(EnumType.STRING)
		public Level level;
		@Embedded
		public Address address;
		@OneToMany(mappedBy = "customer", cascade = CascadeType.ALL, orphanRemoval = true)
		@OrderBy("units")
		public List<Purchase> purchases = new ArrayList<>();
		@Version
		public int version;

		public Purchase buy(String total, int units, LocalDateTime at) {
			Purchase p = new Purchase();
			p.customer = this;
			p.total = new BigDecimal(total);
			p.units = units;
			p.placed = at;
			p.hour = at.toLocalTime();
			purchases.add(p);
			return p;
		}
	}

	@Entity
	@Table(name = "SUP_PURCHASES")
	public static class Purchase {
		@Id
		@GeneratedValue(strategy = GenerationType.IDENTITY)
		public Long id;
		@ManyToOne(optional = false, fetch = FetchType.LAZY)
		@JoinColumn(name = "CUSTOMER_ID")
		public Customer customer;
		@Column(precision = 12, scale = 2)
		public BigDecimal total;
		public int units;
		public LocalDateTime placed;
		public LocalTime hour;
		@ManyToOne
		@JoinColumn(name = "COURIER_ID")
		public Courier courier;
		@ManyToMany
		@JoinTable(name = "SUP_PURCHASE_TAGS", joinColumns = @JoinColumn(name = "PURCHASE_ID"), inverseJoinColumns = @JoinColumn(name = "TAG_CODE"))
		public Set<Tag> tags = new HashSet<>();
	}

	@Entity
	@Table(name = "SUP_COURIERS")
	public static class Courier {
		@Id
		@GeneratedValue(strategy = GenerationType.IDENTITY)
		public Long id;
		public String name;
	}

	@Entity
	@Table(name = "SUP_TAGS")
	public static class Tag {
		@Id
		public String code;
		@ManyToMany(mappedBy = "tags")
		public Set<Purchase> purchases = new HashSet<>();

		public Tag() {
		}

		public Tag(String code) {
			this.code = code;
		}
	}

	// ---- the relations and collections

	@Entity
	@Table(name = "SUP_TEAMS")
	public static class Team {
		@Id
		@GeneratedValue(strategy = GenerationType.IDENTITY)
		public Long id;
		public String name;
		@OneToOne(cascade = CascadeType.ALL)
		@JoinColumn(name = "BADGE_ID")
		public Badge badge;
		@OneToMany(cascade = CascadeType.ALL)
		@JoinColumn(name = "TEAM_ID")
		public List<Player> players = new ArrayList<>();
		@OneToMany(cascade = CascadeType.ALL)
		@JoinTable(name = "SUP_TEAM_COACHES", joinColumns = @JoinColumn(name = "TEAM_ID"), inverseJoinColumns = @JoinColumn(name = "COACH_ID"))
		public List<Coach> coaches = new ArrayList<>();
		@ElementCollection
		@CollectionTable(name = "SUP_TEAM_COLORS", joinColumns = @JoinColumn(name = "TEAM_ID"))
		@Column(name = "COLOR")
		public Set<String> colors = new HashSet<>();
		@ElementCollection
		@CollectionTable(name = "SUP_TEAM_VENUES", joinColumns = @JoinColumn(name = "TEAM_ID"))
		public List<Address> venues = new ArrayList<>();
		@ElementCollection
		@CollectionTable(name = "SUP_TEAM_YEARS", joinColumns = @JoinColumn(name = "TEAM_ID"))
		@OrderColumn(name = "POSITION_NO")
		@Column(name = "WON")
		public List<Integer> years = new ArrayList<>();
	}

	@Entity
	@Table(name = "SUP_BADGES")
	public static class Badge {
		@Id
		@GeneratedValue(strategy = GenerationType.IDENTITY)
		public Long id;
		public String shape;
		@OneToOne(mappedBy = "badge")
		public Team team;
	}

	@Entity
	@Table(name = "SUP_PLAYERS")
	public static class Player {
		@Id
		@GeneratedValue(strategy = GenerationType.IDENTITY)
		public Long id;
		public String name;
	}

	@Entity
	@Table(name = "SUP_COACHES")
	public static class Coach {
		@Id
		@GeneratedValue(strategy = GenerationType.IDENTITY)
		public Long id;
		public String name;
	}

	@Entity
	@Table(name = "SUP_ALBUMS")
	public static class Album {
		@Id
		@GeneratedValue(strategy = GenerationType.IDENTITY)
		public Long id;
		public String name;
		@OneToMany(mappedBy = "album", cascade = CascadeType.ALL)
		@MapKey(name = "title")
		public Map<String, Track> tracks = new HashMap<>();
		@OneToMany(cascade = CascadeType.ALL)
		@JoinColumn(name = "ALBUM_ID")
		@MapKeyColumn(name = "SIDE")
		public Map<String, Cover> covers = new HashMap<>();
	}

	@Entity
	@Table(name = "SUP_TRACKS")
	public static class Track {
		@Id
		@GeneratedValue(strategy = GenerationType.IDENTITY)
		public Long id;
		public String title;
		@ManyToOne
		@JoinColumn(name = "ALBUM_ID")
		public Album album;
	}

	@Entity
	@Table(name = "SUP_COVERS")
	public static class Cover {
		@Id
		@GeneratedValue(strategy = GenerationType.IDENTITY)
		public Long id;
		public String artist;
	}

	@Entity
	@Table(name = "SUP_MANUALS")
	@SecondaryTable(name = "SUP_MANUAL_TEXTS")
	public static class Manual {
		@Id
		@GeneratedValue(strategy = GenerationType.IDENTITY)
		public Long id;
		public String title;
		@Column(table = "SUP_MANUAL_TEXTS")
		public String body;
	}

	@Entity
	@Table(name = "SUP_LISTS")
	public static class TodoList {
		@Id
		@GeneratedValue(strategy = GenerationType.IDENTITY)
		public Long id;
		public String name;
		@OneToMany(cascade = CascadeType.ALL)
		@JoinColumn(name = "LIST_ID")
		@OrderColumn(name = "PLACE")
		public List<Todo> todos = new ArrayList<>();
	}

	@Entity
	@Table(name = "SUP_TODOS")
	public static class Todo {
		@Id
		@GeneratedValue(strategy = GenerationType.IDENTITY)
		public Long id;
		public String what;

		public Todo() {
		}

		public Todo(String what) {
			this.what = what;
		}
	}

	// ---- the inheritance

	@MappedSuperclass
	public abstract static class Audited {
		public String createdBy;
	}

	@Entity
	@Table(name = "SUP_NOTES")
	@EntityListeners(NoteListener.class)
	public static class Note extends Audited {
		@Id
		@GeneratedValue(strategy = GenerationType.IDENTITY)
		public Long id;
		@jakarta.validation.constraints.NotBlank
		public String text;
		@Transient
		public List<String> events = new ArrayList<>();

		@PrePersist
		void prePersist() {
			events.add("prePersist");
		}

		@PostPersist
		void postPersist() {
			events.add("postPersist");
		}

		@PreUpdate
		void preUpdate() {
			events.add("preUpdate");
		}

		@PostUpdate
		void postUpdate() {
			events.add("postUpdate");
		}

		@PreRemove
		void preRemove() {
			events.add("preRemove");
		}

		@PostRemove
		void postRemove() {
			events.add("postRemove");
		}

		@PostLoad
		void postLoad() {
			events.add("postLoad");
		}
	}

	public static class NoteListener {
		@PrePersist
		void before(Note n) {
			n.createdBy = "listener";
		}
	}

	@Entity
	@Table(name = "SUP_PAYMENTS")
	@Inheritance(strategy = InheritanceType.SINGLE_TABLE)
	@DiscriminatorColumn(name = "KIND")
	public static class Payment {
		@Id
		@GeneratedValue(strategy = GenerationType.IDENTITY)
		public Long id;
		public int amount;
	}

	@Entity
	@DiscriminatorValue("CARD")
	public static class CardPayment extends Payment {
		public String brand;
	}

	@Entity
	@DiscriminatorValue("CASH")
	public static class CashPayment extends Payment {
		public Integer changed;
	}

	@Entity
	@Table(name = "SUP_DEVICES")
	@Inheritance(strategy = InheritanceType.JOINED)
	public static class Device {
		@Id
		@GeneratedValue(strategy = GenerationType.IDENTITY)
		public Long id;
		public String name;
	}

	@Entity
	@Table(name = "SUP_PHONES")
	public static class Phone extends Device {
		public String number;
	}

	@Entity
	@Table(name = "SUP_ACCESSORS")
	@Access(AccessType.PROPERTY)
	public static class Accessor {
		private Long id;
		private String name;

		@Id
		@GeneratedValue(strategy = GenerationType.IDENTITY)
		public Long getId() {
			return id;
		}

		public void setId(Long id) {
			this.id = id;
		}

		public String getName() {
			return name;
		}

		public void setName(String name) {
			this.name = name == null ? null : name.trim();
		}
	}
}
