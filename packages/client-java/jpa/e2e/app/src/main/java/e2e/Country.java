package e2e;

import jakarta.persistence.CascadeType;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.OneToMany;
import java.util.ArrayList;
import java.util.List;

@Entity(name = "Countries")
@jakarta.persistence.NamedEntityGraph(name = "Country.withStates", attributeNodes = @jakarta.persistence.NamedAttributeNode("states"))
public class Country {
	@Id
	public String iso3;
	public String name;
	@OneToMany(cascade = CascadeType.ALL, orphanRemoval = true)
	public List<State> states = new ArrayList<>();
}
