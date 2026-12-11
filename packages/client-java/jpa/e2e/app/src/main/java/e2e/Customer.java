package e2e;

import jakarta.persistence.Column;
import jakarta.persistence.Convert;
import jakarta.persistence.ElementCollection;
import jakarta.persistence.FetchType;
import jakarta.persistence.Embedded;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import java.util.UUID;

@Entity(name = "Customers")
public class Customer {
	public enum Status { ACTIVE, BLOCKED }

	@Id
	@GeneratedValue(strategy = GenerationType.UUID)
	public UUID id;
	@jakarta.validation.constraints.NotBlank
	@jakarta.validation.constraints.Size(max = 20)
	public String name;
	@Enumerated(EnumType.STRING)
	public Status status;
	public Sku sku;
	@Convert(converter = YesNo.class)
	public Boolean vip;
	@Embedded
	public Address address;
	@jakarta.persistence.Transient
	public java.util.List<String> events = new java.util.ArrayList<>();

	@jakarta.persistence.PostLoad
	void loaded() {
		events.add("postLoad");
	}

	@jakarta.persistence.PostPersist
	void persisted() {
		events.add("postPersist " + (id != null));
	}
	@ElementCollection(fetch = FetchType.EAGER)
	@Column(name = "number")
	public java.util.Set<String> phones = new java.util.LinkedHashSet<>();
	@ElementCollection(fetch = FetchType.EAGER)
	@jakarta.persistence.OrderColumn(name = "position")
	public java.util.List<Contact> contacts = new java.util.ArrayList<>();
}
