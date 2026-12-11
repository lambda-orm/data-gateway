package e2e;

import jakarta.persistence.Embeddable;
import jakarta.persistence.Embedded;

@Embeddable
public class Address {
	public String street;
	public String city;
	@Embedded
	public Geo geo;
}
