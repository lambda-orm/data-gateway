package e2e.gen;

import jakarta.persistence.CascadeType;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.OneToMany;
import jakarta.persistence.Table;
import java.util.ArrayList;
import java.util.List;

/** JPA first: the tables and columns of its annotations; the schema of λORM is generated from them (P1b) */
@Entity
@Table(name = "GEN_AUTHORS")
public class Author {
	@Id
	@GeneratedValue(strategy = GenerationType.IDENTITY)
	@Column(name = "AUTHOR_ID")
	public Long id;
	@Column(name = "FULL_NAME", nullable = false, length = 100)
	public String name;
	@OneToMany(mappedBy = "author", cascade = CascadeType.ALL, orphanRemoval = true)
	public List<Book> books = new ArrayList<>();
}
