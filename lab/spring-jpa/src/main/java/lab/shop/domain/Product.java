package lab.shop.domain;

import jakarta.persistence.CollectionTable;
import jakarta.persistence.Column;
import jakarta.persistence.ElementCollection;
import jakarta.persistence.Entity;
import jakarta.persistence.FetchType;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.JoinColumn;
import jakarta.persistence.ManyToOne;
import jakarta.persistence.Table;
import jakarta.persistence.Version;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Positive;
import jakarta.validation.constraints.PositiveOrZero;
import java.math.BigDecimal;
import java.util.HashSet;
import java.util.Set;

@Entity
@Table(name = "product")
public class Product {
	@Id
	@GeneratedValue(strategy = GenerationType.IDENTITY)
	private Long id;
	@NotBlank
	@Column(nullable = false, unique = true, length = 32)
	private String sku;
	@NotBlank
	@Column(nullable = false, length = 200)
	private String name;
	@Column(length = 2000)
	private String description;
	@Positive
	@Column(nullable = false, precision = 10, scale = 2)
	private BigDecimal price;
	@PositiveOrZero
	private int stock;
	private boolean active = true;
	@ManyToOne(fetch = FetchType.LAZY, optional = false)
	@JoinColumn(name = "category_id")
	private Category category;
	@ElementCollection
	@CollectionTable(name = "product_tag", joinColumns = @JoinColumn(name = "product_id"))
	@Column(name = "tag", length = 40)
	private Set<String> tags = new HashSet<>();
	@Version
	private Long version;

	protected Product() {
	}

	public Product(String sku, String name, BigDecimal price, int stock, Category category) {
		this.sku = sku;
		this.name = name;
		this.price = price;
		this.stock = stock;
		this.category = category;
	}

	public Long getId() {
		return id;
	}

	public String getSku() {
		return sku;
	}

	public String getName() {
		return name;
	}

	public void setName(String name) {
		this.name = name;
	}

	public String getDescription() {
		return description;
	}

	public void setDescription(String description) {
		this.description = description;
	}

	public BigDecimal getPrice() {
		return price;
	}

	public void setPrice(BigDecimal price) {
		this.price = price;
	}

	public int getStock() {
		return stock;
	}

	public void setStock(int stock) {
		this.stock = stock;
	}

	public boolean isActive() {
		return active;
	}

	public void setActive(boolean active) {
		this.active = active;
	}

	public Category getCategory() {
		return category;
	}

	public Set<String> getTags() {
		return tags;
	}

	public Long getVersion() {
		return version;
	}
}
