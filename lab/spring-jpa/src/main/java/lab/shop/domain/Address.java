package lab.shop.domain;

import jakarta.persistence.Column;
import jakarta.persistence.Embeddable;

/** The address of a customer: embedded in its table */
@Embeddable
public class Address {
	@Column(length = 200)
	private String street;
	@Column(length = 100)
	private String city;
	@Column(length = 2)
	private String country;

	protected Address() {
	}

	public Address(String street, String city, String country) {
		this.street = street;
		this.city = city;
		this.country = country;
	}

	public String getStreet() {
		return street;
	}

	public String getCity() {
		return city;
	}

	public String getCountry() {
		return country;
	}
}
