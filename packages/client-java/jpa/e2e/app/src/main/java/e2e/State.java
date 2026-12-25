package e2e;

import jakarta.persistence.Entity;
import jakarta.persistence.FetchType;
import jakarta.persistence.Id;
import jakarta.persistence.ManyToOne;

@Entity(name = "States")
public class State {
	@Id
	public Long id;
	public String name;
	@ManyToOne(fetch = FetchType.LAZY)
	public Country country;

	public State() {
	}

	public State(long id, String name, Country country) {
		this.id = id;
		this.name = name;
		this.country = country;
	}
}
