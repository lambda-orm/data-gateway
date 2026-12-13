package lab.shop.web;

import jakarta.validation.Valid;
import java.math.BigDecimal;
import java.util.NoSuchElementException;
import lab.shop.repo.ProductRepository;
import lab.shop.service.CatalogService;
import lab.shop.service.ProductFilter;
import lab.shop.web.Views.Created;
import lab.shop.web.Views.NewProduct;
import lab.shop.web.Views.PageView;
import lab.shop.web.Views.ProductView;
import org.springframework.data.domain.Pageable;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/products")
public class ProductController {
	private final CatalogService catalog;
	private final ProductRepository products;

	public ProductController(CatalogService catalog, ProductRepository products) {
		this.catalog = catalog;
		this.products = products;
	}

	/** GET /api/products?q=&category=&minPrice=&maxPrice=&tag=&page=&size=&sort=price,desc */
	@GetMapping
	public PageView<ProductView> search(@RequestParam(required = false) String q, @RequestParam(required = false) String category,
		@RequestParam(required = false) BigDecimal minPrice, @RequestParam(required = false) BigDecimal maxPrice,
		@RequestParam(required = false) String tag, Pageable page) {
		// open in view: the category of each product (LAZY) read while the view is made
		return PageView.of(catalog.search(new ProductFilter(q, category, minPrice, maxPrice, true, tag), page), ProductView::of);
	}

	@GetMapping("/{id}")
	public ProductView get(@PathVariable Long id) {
		return products.findById(id).map(ProductView::of).orElseThrow(() -> new NoSuchElementException("product " + id));
	}

	@PostMapping
	@ResponseStatus(HttpStatus.CREATED)
	public Created create(@Valid @RequestBody NewProduct p) {
		return new Created(catalog.create(p.sku(), p.name(), p.price(), p.stock(), p.category()).getId());
	}
}
