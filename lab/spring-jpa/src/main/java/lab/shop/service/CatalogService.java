package lab.shop.service;

import jakarta.persistence.criteria.Join;
import java.math.BigDecimal;
import lab.shop.domain.Category;
import lab.shop.domain.Product;
import lab.shop.repo.CategoryRepository;
import lab.shop.repo.ProductRepository;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.domain.Specification;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class CatalogService {
	private final ProductRepository products;
	private final CategoryRepository categories;

	public CatalogService(ProductRepository products, CategoryRepository categories) {
		this.products = products;
		this.categories = categories;
	}

	/** A search of products by the parts of the filter given: Specifications (Criteria) with a page and a sort */
	@Transactional(readOnly = true)
	public Page<Product> search(ProductFilter f, Pageable page) {
		Specification<Product> spec = (root, query, cb) -> cb.conjunction();
		if (f.text() != null) spec = spec.and((root, query, cb) -> cb.like(cb.lower(root.get("name")), "%" + f.text().toLowerCase() + "%"));
		if (f.category() != null) spec = spec.and((root, query, cb) -> cb.equal(root.get("category").get("name"), f.category()));
		if (f.minPrice() != null) spec = spec.and((root, query, cb) -> cb.greaterThanOrEqualTo(root.get("price"), f.minPrice()));
		if (f.maxPrice() != null) spec = spec.and((root, query, cb) -> cb.lessThanOrEqualTo(root.get("price"), f.maxPrice()));
		if (f.active() != null) spec = spec.and((root, query, cb) -> cb.equal(root.get("active"), f.active()));
		if (f.tag() != null) {
			spec = spec.and((root, query, cb) -> {
				Join<Product, String> tags = root.join("tags");
				return cb.equal(tags, f.tag());
			});
		}
		return products.findAll(spec, page);
	}

	@Transactional
	public Product create(String sku, String name, BigDecimal price, int stock, String category) {
		Category c = categories.findByName(category).orElseGet(() -> categories.save(new Category(category)));
		return products.save(new Product(sku, name, price, stock, c));
	}

	/** The prices of a category by a factor: a bulk update */
	@Transactional
	public int reprice(String category, BigDecimal factor) {
		return products.reprice(categories.findByName(category).orElseThrow(), factor);
	}
}
