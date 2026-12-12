package e2e;

import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.Id;
import jakarta.persistence.ManyToMany;
import java.util.ArrayList;
import java.util.List;

@Entity(name = "Categories")
public class Category {
	@Id
	@GeneratedValue
	public Long id;
	public String name;
	@ManyToMany(mappedBy = "categories")
	public List<Product> products = new ArrayList<>();

	public Category() {
	}

	public Category(String name) {
		this.name = name;
	}
}
