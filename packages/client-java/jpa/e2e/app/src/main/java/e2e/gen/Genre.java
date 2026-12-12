package e2e.gen;

import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.ManyToMany;
import jakarta.persistence.Table;
import java.util.HashSet;
import java.util.Set;

@Entity
@Table(name = "GEN_GENRES")
public class Genre {
	@Id
	public String code;
	public String label;
	@ManyToMany(mappedBy = "genres")
	public Set<Book> books = new HashSet<>();

	public Genre() {
	}

	public Genre(String code, String label) {
		this.code = code;
		this.label = label;
	}
}
