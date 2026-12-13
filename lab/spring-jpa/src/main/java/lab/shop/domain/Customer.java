package lab.shop.domain;

import jakarta.persistence.Column;
import jakarta.persistence.Embedded;
import jakarta.persistence.Entity;
import jakarta.persistence.EntityListeners;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import jakarta.persistence.Version;
import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;
import java.time.Instant;
import org.springframework.data.annotation.CreatedDate;
import org.springframework.data.jpa.domain.support.AuditingEntityListener;

@Entity
@Table(name = "customer")
@EntityListeners(AuditingEntityListener.class)
public class Customer {
	@Id
	@GeneratedValue(strategy = GenerationType.IDENTITY)
	private Long id;
	@NotBlank
	@Column(nullable = false, length = 100)
	private String name;
	@Email
	@NotBlank
	@Column(nullable = false, unique = true, length = 150)
	private String email;
	@Embedded
	private Address address;
	@Enumerated(EnumType.STRING)
	@Column(nullable = false, length = 20)
	private Tier tier = Tier.STANDARD;
	@CreatedDate
	private Instant createdAt;
	@Version
	private Long version;

	protected Customer() {
	}

	public Customer(String name, String email, Address address, Tier tier) {
		this.name = name;
		this.email = email;
		this.address = address;
		this.tier = tier;
	}

	public Long getId() {
		return id;
	}

	public String getName() {
		return name;
	}

	public String getEmail() {
		return email;
	}

	public Address getAddress() {
		return address;
	}

	public Tier getTier() {
		return tier;
	}

	public Instant getCreatedAt() {
		return createdAt;
	}
}
