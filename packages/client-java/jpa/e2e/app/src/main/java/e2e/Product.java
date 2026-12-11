package e2e;

import jakarta.persistence.CascadeType;
import jakarta.persistence.Entity;
import jakarta.persistence.FetchType;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.Id;
import jakarta.persistence.ManyToMany;
import java.util.ArrayList;
import java.util.List;

@Entity(name = "Products")
public class Product {
	@Id
	@GeneratedValue
	public Long id;
	public String name;
	@ManyToMany(cascade = CascadeType.PERSIST, fetch = FetchType.EAGER)
	@jakarta.persistence.OrderBy("name")
	public List<Category> categories = new ArrayList<>();
}
