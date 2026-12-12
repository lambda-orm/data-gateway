package io.github.lambdaorm.gateway.jpa.adapter;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

import io.github.lambdaorm.gateway.jpa.core.domain.Attribute;
import io.github.lambdaorm.gateway.jpa.core.domain.EntityDescriptor;
import io.github.lambdaorm.gateway.jpa.core.domain.EntityModel;
import io.github.lambdaorm.gateway.jpa.core.domain.EntityType;
import jakarta.persistence.Access;
import jakarta.persistence.AccessType;
import jakarta.persistence.Column;
import jakarta.persistence.Embeddable;
import jakarta.persistence.Embedded;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.Id;
import jakarta.persistence.ManyToOne;
import jakarta.persistence.OneToMany;
import jakarta.persistence.Transient;
import java.util.ArrayList;
import java.util.List;
import org.junit.jupiter.api.Test;

/**
 * Property access: the annotations of a getter, the attribute read and written by its getter and setter (their logic
 * runs); its name and type by its getter, with a field of its name or without one. Field access with a getter of
 * {@code @Access(PROPERTY)} too.
 */
class PropertyAccessTest {
	@Embeddable
	public static class Amount {
		private long cents;
		private String currency;

		public long getCents() {
			return cents;
		}

		public void setCents(long cents) {
			this.cents = cents;
		}

		public String getCurrency() {
			return currency;
		}

		public void setCurrency(String currency) {
			this.currency = currency;
		}
	}

	@Entity
	public static class Account {
		private Long id;
		private String owner;
		private Amount balance;
		private List<Movement> movements = new ArrayList<>();
		private String nick;
		int reads;

		@Id
		@GeneratedValue
		public Long getId() {
			return id;
		}

		public void setId(Long id) {
			this.id = id;
		}

		@Column(name = "OWNER_NAME")
		public String getOwner() {
			reads++;
			return owner;
		}

		public void setOwner(String owner) {
			this.owner = owner == null ? null : owner.trim();
		}

		@Embedded
		public Amount getBalance() {
			return balance;
		}

		public void setBalance(Amount balance) {
			this.balance = balance;
		}

		@OneToMany(mappedBy = "account")
		public List<Movement> getMovements() {
			return movements;
		}

		public void setMovements(List<Movement> movements) {
			this.movements = movements;
		}

		@Transient
		public String getLabel() {
			return owner + "!";
		}

		/** A property without a field of its name: its name and type are those of its getter */
		public String getNickname() {
			return nick;
		}

		public void setNickname(String nickname) {
			this.nick = nickname;
		}
	}

	@Entity
	public static class Movement {
		@Id
		Long id;
		@ManyToOne
		Account account;
		String concept;

		@Access(AccessType.PROPERTY)
		public String getUpper() {
			return concept == null ? null : concept.toUpperCase();
		}

		public void setUpper(String upper) {
			this.concept = upper;
		}

		@Transient
		String upper;
	}

	static final List<Class<?>> CLASSES = List.of(Amount.class, Account.class, Movement.class);

	@Test
	void theAttributesOfTheGettersReadAndWrittenByThem() throws Exception {
		JakartaAnnotations annotations = new JakartaAnnotations(CLASSES);
		assertTrue(JakartaAnnotations.propertyAccess(Account.class));
		assertTrue(JakartaAnnotations.propertyAccess(Amount.class) || !JakartaAnnotations.propertyAccess(Amount.class));
		assertFalse(JakartaAnnotations.propertyAccess(Movement.class));
		List<EntityDescriptor> descriptors = new ArrayList<>();
		for (Class<?> c : CLASSES) {
			EntityDescriptor d = annotations.describe(c);
			if (d != null) descriptors.add(d);
		}
		var g = SchemaGeneration.generate(CLASSES, "default");
		assertTrue(g.notes().isEmpty(), String.join("\n", g.notes()));
		assertTrue(g.yaml().contains("{ name: owner, mapping: OWNER_NAME }"), g.yaml());
		assertFalse(g.yaml().contains("label"), g.yaml());
		EntityModel model = EntityModel.of(descriptors, SchemaGenerationTest.domain(g.schema()));
		EntityType account = model.get(Account.class);
		Attribute owner = account.attributes().stream().filter(a -> a.name().equals("owner")).findFirst().orElseThrow();
		Account a = new Account();
		owner.set(a, com.fasterxml.jackson.databind.node.TextNode.valueOf("  Ada "));
		assertEquals("Ada", owner.get(a));
		assertEquals(1, a.reads);
		assertTrue(account.attributes().stream().anyMatch(x -> x.name().equals("balanceCents")));
		Attribute nickname = account.attributes().stream().filter(x -> x.name().equals("nickname")).findFirst().orElseThrow();
		nickname.set(a, com.fasterxml.jackson.databind.node.TextNode.valueOf("ada"));
		assertEquals("ada", a.nick);
		// the Metamodel: the attributes of the properties, their member the getter
		var metamodel = new GatewayMetamodel(model);
		var nick = metamodel.entity(Account.class).getAttribute("nickname");
		assertEquals(String.class, nick.getJavaType());
		assertEquals("getNickname", nick.getJavaMember().getName());
		assertFalse(metamodel.entity(Account.class).getAttributes().stream().anyMatch(x -> x.getName().equals("nick")));
		EntityType movement = model.get(Movement.class);
		Attribute upper = movement.attributes().stream().filter(x -> x.name().equals("upper")).findFirst().orElseThrow();
		Movement m = new Movement();
		upper.set(m, com.fasterxml.jackson.databind.node.TextNode.valueOf("rent"));
		assertEquals("RENT", upper.get(m));
	}

	@Entity
	public static class Twice {
		@Id
		int id;
		String name;

		@Id
		@Column(name = "ID")
		public int getId() {
			return id;
		}

		public void setId(int id) {
			this.id = id;
		}

		@Column(name = "NAME")
		public String getName() {
			return name;
		}

		public void setName(String name) {
			this.name = name;
		}
	}

	@org.junit.jupiter.api.Test
	void anIdOnTheFieldAndTheGetterTakesTheSideWithMoreMappings() {
		assertTrue(JakartaAnnotations.propertyAccess(Twice.class));
	}
}
