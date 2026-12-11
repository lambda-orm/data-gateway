package e2e.gen;

import jakarta.persistence.CollectionTable;
import jakarta.persistence.Column;
import jakarta.persistence.ElementCollection;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.Id;
import jakarta.persistence.JoinColumn;
import jakarta.persistence.JoinTable;
import jakarta.persistence.ManyToMany;
import jakarta.persistence.ManyToOne;
import jakarta.persistence.Table;
import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;

@Entity
@Table(name = "GEN_BOOKS")
public class Book {
	@Id
	@GeneratedValue
	public Long id;
	public String title;
	@Column(precision = 10, scale = 2)
	public BigDecimal price;
	@ManyToOne(optional = false)
	@JoinColumn(name = "AUTHOR_ID")
	public Author author;
	@ElementCollection
	@CollectionTable(name = "GEN_BOOK_TAGS", joinColumns = @JoinColumn(name = "BOOK_ID"))
	@Column(name = "TAG")
	public List<String> tags = new ArrayList<>();
	@ManyToMany
	@JoinTable(name = "GEN_BOOK_GENRES", joinColumns = @JoinColumn(name = "BOOK_ID"), inverseJoinColumns = @JoinColumn(name = "GENRE_CODE"))
	public Set<Genre> genres = new HashSet<>();
}
