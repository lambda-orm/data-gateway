package e2e.spring;

import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.OneToMany;
import java.util.ArrayList;
import java.util.List;

@Entity(name = "Countries")
public class Country {
	@Id
	public String iso3;
	public String name;
	@OneToMany(mappedBy = "country")
	public List<State> states = new ArrayList<>();

	public Country() {
	}

	public Country(String iso3, String name) {
		this.iso3 = iso3;
		this.name = name;
	}
}
