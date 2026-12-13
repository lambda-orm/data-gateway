package lab.shop.lab;

import static lab.shop.lab.Results.expect;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.SerializationFeature;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Random;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.function.Predicate;
import java.util.stream.Collectors;
import lab.shop.domain.Address;
import lab.shop.domain.Category;
import lab.shop.domain.Customer;
import lab.shop.domain.OrderLine;
import lab.shop.domain.OrderStatus;
import lab.shop.domain.Product;
import lab.shop.domain.PurchaseOrder;
import lab.shop.domain.Tier;
import lab.shop.repo.CategoryRepository;
import lab.shop.repo.CategorySales;
import lab.shop.repo.CustomerRepository;
import lab.shop.repo.OrderLineRepository;
import lab.shop.repo.OrderRepository;
import lab.shop.repo.ProductRepository;
import lab.shop.service.CatalogService;
import lab.shop.service.OrderService;
import lab.shop.service.OutOfStockException;
import lab.shop.service.ProductFilter;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.SpringBootVersion;
import org.springframework.boot.web.servlet.context.ServletWebServerApplicationContext;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.dao.OptimisticLockingFailureException;
import org.springframework.data.domain.Example;
import org.springframework.data.domain.ExampleMatcher;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Slice;
import org.springframework.data.domain.Sort;
import org.springframework.http.HttpStatusCode;
import org.springframework.http.MediaType;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.client.RestClient;

/**
 * The scenarios of the lab, against the shop running on one provider: the seed, the repositories, the transactions, the
 * concurrency, the reports, the web API, and the known gaps. What each one checks is computed from the data it seeded,
 * so the same checks hold on any provider.
 */
@Component
public class LabRunner {
	private static final String[] CITIES = { "Buenos Aires", "Rosario", "Cordoba", "Mendoza", "Salta" };
	private static final String[] WORDS = { "Lamp", "Chair", "Table", "Desk", "Shelf", "Sofa", "Rug", "Clock", "Mirror", "Vase" };

	private final CategoryRepository categories;
	private final ProductRepository products;
	private final CustomerRepository customers;
	private final OrderRepository orders;
	private final OrderLineRepository lines;
	private final CatalogService catalog;
	private final OrderService orderService;
	private final TransactionTemplate tx;
	private final ServletWebServerApplicationContext web;
	private final ObjectMapper json;
	private final Results results = new Results();

	@Value("${lab.categories}")
	int nCategories;
	@Value("${lab.products}")
	int nProducts;
	@Value("${lab.customers}")
	int nCustomers;
	@Value("${lab.threads}")
	int threads;
	@Value("${lab.orders-per-thread}")
	int ordersPerThread;
	@Value("${lab.web-requests}")
	int webRequests;

	/** what was seeded: the checks are computed from it */
	record Seed(String sku, String name, BigDecimal price, int stock, boolean active, String category, Set<String> tags) {
	}

	private final List<Seed> seeded = new ArrayList<>();
	private final List<Long> productIds = new ArrayList<>();
	private final List<Long> customerIds = new ArrayList<>();
	private RestClient http;

	public LabRunner(CategoryRepository categories, ProductRepository products, CustomerRepository customers, OrderRepository orders,
		OrderLineRepository lines, CatalogService catalog, OrderService orderService, TransactionTemplate tx, ServletWebServerApplicationContext web,
		ObjectMapper json) {
		this.categories = categories;
		this.products = products;
		this.customers = customers;
		this.orders = orders;
		this.lines = lines;
		this.catalog = catalog;
		this.orderService = orderService;
		this.tx = tx;
		this.web = web;
		this.json = json;
	}

	/** Runs every scenario, writes results/&lt;provider&gt;.json, and gives the exit code (1 when one failed) */
	public int runAll(String provider) throws Exception {
		http = RestClient.builder().baseUrl("http://127.0.0.1:" + web.getWebServer().getPort()).build();
		System.out.println("== the shop on " + provider);
		long start = System.nanoTime();
		seed();
		repositories();
		transactions();
		concurrency();
		reports();
		webApi();
		gaps();
		long total = (System.nanoTime() - start) / 1_000_000;
		Map<String, Object> out = new LinkedHashMap<>();
		out.put("provider", provider);
		out.put("versions", versions());
		out.put("size", new java.util.TreeMap<>(Map.of("categories", nCategories, "products", nProducts, "customers", nCustomers, "threads", threads, "ordersPerThread",
			ordersPerThread, "webRequests", webRequests)));
		out.put("totalMs", total);
		out.put("results", results.all);
		Path file = Path.of(System.getProperty("lab.out", "results/" + provider + ".json"));
		Files.createDirectories(file.toAbsolutePath().getParent());
		json.copy().enable(SerializationFeature.INDENT_OUTPUT).writeValue(file.toFile(), out);
		long failed = results.failed();
		long gaps = results.all.stream().filter(r -> r.status().equals("GAP")).count();
		System.out.printf("== %d scenarios: %d ok, %d FAIL, %d GAP, %d ms; %s%n", results.all.size(), results.all.size() - failed - gaps, failed, gaps,
			total, file);
		return failed == 0 ? 0 : 1;
	}

	private static Map<String, String> versions() {
		Map<String, String> v = new LinkedHashMap<>();
		v.put("java", System.getProperty("java.version"));
		v.put("spring-boot", SpringBootVersion.getVersion());
		try {
			v.put("hibernate", (String) Class.forName("org.hibernate.Version").getMethod("getVersionString").invoke(null));
		} catch (ReflectiveOperationException | LinkageError e) {
			// not on Hibernate
		}
		String provider = System.getProperty("provider");
		try {
			Class.forName("io.github.lambdaorm.gateway.jpa.GatewayPersistenceProvider");
			v.put("data-gateway-jpa", provider == null ? "?" : provider);
			v.put("data-gateway-image", System.getenv().getOrDefault("DATA_GATEWAY_IMAGE", "?"));
		} catch (ClassNotFoundException | LinkageError e) {
			// not on the gateway
		}
		return v;
	}

	// ---- seed

	private void seed() {
		String g = "Seed";
		results.run(g, "clean what a previous run left", () -> {
			long before = products.count() + customers.count() + orders.count();
			if (before > 0) {
				lines.deleteAllInBatch();
				orders.deleteAllInBatch();
				customers.deleteAllInBatch();
				products.deleteAll();
				categories.deleteAllInBatch();
			}
			return before + " rows before";
		});
		List<Category> cats = new ArrayList<>();
		results.run(g, nCategories + " categories (saveAll)", () -> {
			List<Category> list = new ArrayList<>();
			for (int i = 0; i < nCategories; i++) list.add(new Category(String.format("Category %02d", i)));
			cats.addAll(categories.saveAll(list));
			expect(cats.stream().allMatch(c -> c.getId() != null), "ids generated");
			return "";
		});
		results.run(g, nProducts + " products with tags (saveAll by 500)", () -> {
			for (int from = 0; from < nProducts; from += 500) {
				List<Product> batch = new ArrayList<>();
				for (int i = from; i < Math.min(from + 500, nProducts); i++) {
					Category c = cats.get(i % nCategories);
					String name = WORDS[i % WORDS.length] + " " + i;
					BigDecimal price = BigDecimal.valueOf(100 + (i * 7919L) % 49_900, 2);
					Product p = new Product(String.format("SKU-%05d", i), name, price, 50 + i % 100, c);
					if (i % 10 == 9) p.setActive(false);
					if (i % 3 == 0) p.getTags().add("eco");
					if (i % 5 == 0) p.getTags().add("sale");
					if (i % 7 == 0) p.getTags().add("new");
					batch.add(p);
					seeded.add(new Seed(p.getSku(), name, price, p.getStock(), p.isActive(), c.getName(), Set.copyOf(p.getTags())));
				}
				for (Product p : products.saveAll(batch)) productIds.add(p.getId());
			}
			expect(productIds.size() == nProducts && productIds.stream().allMatch(id -> id != null), "ids generated");
			return "";
		});
		results.run(g, nCustomers + " customers (saveAll, auditing)", () -> {
			List<Customer> list = new ArrayList<>();
			for (int i = 0; i < nCustomers; i++) {
				String name = i == 0 ? "Ada Lovelace" : String.format("Customer %04d", i);
				list.add(new Customer(name, String.format("c%04d@shop.test", i), new Address("Street " + i, CITIES[i % CITIES.length], "AR"),
					i % 4 == 0 ? Tier.GOLD : Tier.STANDARD));
			}
			List<Customer> saved = customers.saveAll(list);
			saved.forEach(c -> customerIds.add(c.getId()));
			expect(saved.get(0).getCreatedAt() != null, "@CreatedDate set");
			return "";
		});
	}

	// ---- repositories

	private Seed seed(int i) {
		return seeded.get(i);
	}

	private long count(Predicate<Seed> p) {
		return seeded.stream().filter(p).count();
	}

	private void repositories() {
		String g = "Repository";
		results.run(g, "findBySku", () -> {
			Product p = products.findBySku("SKU-00042").orElseThrow();
			expect(p.getName().equals(seed(42).name()) && p.getPrice().compareTo(seed(42).price()) == 0, "the product 42: " + p.getName() + " " + p.getPrice());
			return "";
		});
		results.run(g, "findByEmail, existsByEmail", () -> {
			expect(customers.findByEmail("c0007@shop.test").map(Customer::getName).orElse("").equals("Customer 0007"), "the customer 7");
			expect(customers.existsByEmail("c0001@shop.test") && !customers.existsByEmail("nobody@shop.test"), "exists");
			return "";
		});
		results.run(g, "page of a field of an embedded value, sorted", () -> {
			Page<Customer> page = customers.findByAddressCity("Rosario", PageRequest.of(1, 10, Sort.by("name")));
			long expected = (nCustomers + 3) / 5;
			expect(page.getTotalElements() == expected, "total " + page.getTotalElements() + ", expected " + expected);
			List<String> names = page.getContent().stream().map(Customer::getName).toList();
			expect(names.equals(names.stream().sorted().toList()) && names.size() == 10, "sorted names: " + names);
			return "";
		});
		results.run(g, "projection of an interface", () -> {
			List<CustomerRepository.Summary> gold = customers.findByTierOrderByNameAsc(Tier.GOLD);
			expect(gold.size() == (nCustomers + 3) / 4, "gold " + gold.size());
			expect(gold.get(0).getName().equals("Ada Lovelace") && gold.get(0).getEmail() != null, "first " + gold.get(0).getName());
			return "";
		});
		results.run(g, "@Query of JPQL: lower, like, concat", () -> {
			List<Customer> found = customers.search("LOVELACE");
			expect(found.size() == 1 && found.get(0).getName().equals("Ada Lovelace"), "found " + found.size());
			return "";
		});
		results.run(g, "derived query by a relation, sorted", () -> {
			List<Product> list = products.findByCategoryNameOrderByPriceAsc("Category 03");
			expect(list.size() == count(s -> s.category().equals("Category 03")), "size " + list.size());
			for (int i = 1; i < list.size(); i++) expect(list.get(i - 1).getPrice().compareTo(list.get(i).getPrice()) <= 0, "ascending prices");
			expect(products.countByCategoryName("Category 03") == list.size(), "countBy");
			return "";
		});
		results.run(g, "page of a range of prices, its count", () -> {
			BigDecimal min = new BigDecimal("10.00");
			BigDecimal max = new BigDecimal("20.00");
			Page<Product> page = products.findByPriceBetween(min, max, PageRequest.of(0, 20, Sort.by("price", "id")));
			long expected = count(s -> s.price().compareTo(min) >= 0 && s.price().compareTo(max) <= 0);
			expect(page.getTotalElements() == expected, "total " + page.getTotalElements() + ", expected " + expected);
			return expected + " products";
		});
		results.run(g, "top 5 by a sort", () -> {
			List<Product> top = products.findTop5ByActiveTrueOrderByPriceDesc();
			BigDecimal best = seeded.stream().filter(Seed::active).map(Seed::price).max(Comparator.naturalOrder()).orElseThrow();
			expect(top.size() == 5 && top.get(0).getPrice().compareTo(best) == 0 && top.stream().allMatch(Product::isActive), "top " + top.size());
			return "";
		});
		results.run(g, "slice", () -> {
			Slice<Product> slice = products.findByActiveTrue(PageRequest.of(0, 50, Sort.by("id")));
			expect(slice.getContent().size() == 50 && slice.hasNext(), "a slice of 50 with a next");
			return "";
		});
		results.run(g, "@EntityGraph: the relation read with them", () -> {
			List<Product> list = products.findByIdIn(productIds.subList(0, 20));
			// outside of a transaction: the category must have been read
			Set<String> names = list.stream().map(p -> p.getCategory().getName()).collect(Collectors.toSet());
			expect(list.size() == 20 && !names.isEmpty(), "20 with their categories");
			return "";
		});
		results.run(g, "join of an element collection", () -> {
			List<Product> sale = products.tagged("sale");
			expect(sale.size() == count(s -> s.tags().contains("sale")), "sale " + sale.size());
			return sale.size() + " products";
		});
		results.run(g, "specification: text, category, prices, active, tag; page, sort", () -> {
			ProductFilter f = new ProductFilter("lamp", "Category 00", new BigDecimal("50"), new BigDecimal("400"), true, "eco");
			Page<Product> page = catalog.search(f, PageRequest.of(0, 5, Sort.by(Sort.Direction.DESC, "price")));
			long expected = count(s -> s.name().toLowerCase().contains("lamp") && s.category().equals("Category 00") && s.price().compareTo(f.minPrice()) >= 0
				&& s.price().compareTo(f.maxPrice()) <= 0 && s.active() && s.tags().contains("eco"));
			expect(page.getTotalElements() == expected, "total " + page.getTotalElements() + ", expected " + expected);
			return expected + " products";
		});
		results.run(g, "sort by a property of a relation", () -> {
			Page<Product> page = products.findAll(PageRequest.of(0, 10, Sort.by("category.name").descending().and(Sort.by("price"))));
			String last = String.format("Category %02d", nCategories - 1);
			List<String> cats = tx.execute(s -> page.getContent().stream().map(p -> products.findById(p.getId()).orElseThrow().getCategory().getName()).toList());
			expect(cats.stream().allMatch(last::equals), "the last category first: " + cats);
			return "";
		});
		results.run(g, "query by example", () -> {
			Product probe = new Product(null, "Chair", null, 0, null);
			ExampleMatcher matcher = ExampleMatcher.matching().withIgnorePaths("stock", "active", "tags")
				.withMatcher("name", ExampleMatcher.GenericPropertyMatchers.startsWith().ignoreCase());
			long found = products.count(Example.of(probe, matcher));
			long expected = count(s -> s.name().startsWith("Chair"));
			expect(found == expected, "found " + found + ", expected " + expected);
			return "";
		});
		results.run(g, "stream in a read-only transaction", () -> {
			Long n = tx.execute(s -> {
				s.setRollbackOnly();
				try (var stream = products.streamAll()) {
					return stream.count();
				}
			});
			expect(n != null && n == nProducts, "streamed " + n);
			return "";
		});
	}

	// ---- transactions

	private Product product(Long id) {
		return products.findById(id).orElseThrow();
	}

	private void transactions() {
		String g = "Transaction";
		Long[] placed = new Long[1];
		results.run(g, "an order: stock taken, lines, total", () -> {
			Long a = productIds.get(10);
			Long b = productIds.get(11);
			int stockA = product(a).getStock();
			int stockB = product(b).getStock();
			Map<Long, Integer> items = new LinkedHashMap<>();
			items.put(a, 2);
			items.put(b, 1);
			placed[0] = orderService.place(customerIds.get(1), items);
			PurchaseOrder o = orders.withLines(placed[0]).orElseThrow();
			BigDecimal total = seed(10).price().multiply(BigDecimal.valueOf(2)).add(seed(11).price());
			expect(o.getLines().size() == 2 && o.getTotal().compareTo(total) == 0, "2 lines, total " + o.getTotal() + " (expected " + total + ")");
			expect(o.getCreatedAt() != null, "@CreatedDate");
			expect(product(a).getStock() == stockA - 2 && product(b).getStock() == stockB - 1, "stock taken");
			return "order " + placed[0];
		});
		results.run(g, "out of stock: everything rolled back", () -> {
			Long a = productIds.get(20);
			Long b = productIds.get(21);
			int stockA = product(a).getStock();
			int stockB = product(b).getStock();
			long before = orders.count();
			Map<Long, Integer> items = new LinkedHashMap<>();
			items.put(a, 1);
			items.put(b, stockB + 1);
			try {
				orderService.place(customerIds.get(2), items);
				throw new AssertionError("no OutOfStockException");
			} catch (OutOfStockException e) {
				// expected
			}
			expect(product(a).getStock() == stockA && product(b).getStock() == stockB && orders.count() == before, "nothing of it stays");
			return "";
		});
		results.run(g, "cancel: the stock back", () -> {
			Long a = productIds.get(10);
			int stock = product(a).getStock();
			orderService.cancel(placed[0]);
			expect(product(a).getStock() == stock + 2, "stock back");
			expect(orders.findById(placed[0]).orElseThrow().getStatus() == OrderStatus.CANCELLED, "cancelled");
			return "";
		});
		results.run(g, "LAZY outside of a transaction: LazyInitializationException", () -> {
			PurchaseOrder o = orders.findById(placed[0]).orElseThrow();
			try {
				int n = o.getLines().size();
				throw new AssertionError("read " + n + " lines without a session");
			} catch (RuntimeException e) {
				expect(e.getClass().getSimpleName().contains("LazyInitialization"), "a " + e.getClass().getName());
				return e.getClass().getName();
			}
		});
		results.run(g, "JOIN FETCH: lines and products outside of a transaction", () -> {
			PurchaseOrder o = orders.withLines(placed[0]).orElseThrow();
			List<String> skus = o.getLines().stream().map(l -> l.getProduct().getSku()).toList();
			expect(skus.equals(List.of(seed(10).sku(), seed(11).sku())), "skus " + skus);
			return "";
		});
		results.run(g, "optimistic lock: a stale copy is rejected", () -> {
			Long id = productIds.get(30);
			Product first = product(id);
			Product stale = product(id);
			first.setDescription("first");
			products.save(first);
			stale.setDescription("stale");
			try {
				products.save(stale);
				throw new AssertionError("the stale copy was saved");
			} catch (OptimisticLockingFailureException e) {
				expect("first".equals(product(id).getDescription()), "the first stays");
				return e.getClass().getSimpleName();
			}
		});
		results.run(g, "@Modifying: a bulk update of prices", () -> {
			Long id = productIds.get(5);
			BigDecimal before = product(id).getPrice();
			int n = catalog.reprice(seed(5).category(), new BigDecimal("1.10"));
			expect(n == count(s -> s.category().equals(seed(5).category())), "updated " + n);
			BigDecimal after = product(id).getPrice();
			BigDecimal expected = before.multiply(new BigDecimal("1.10")).setScale(2, RoundingMode.HALF_UP);
			expect(after.compareTo(expected) == 0, "price " + after + ", expected " + expected);
			return n + " products";
		});
		results.run(g, "Bean Validation on persist: ConstraintViolationException", () -> {
			Category c = categories.findByName("Category 01").orElseThrow();
			try {
				products.save(new Product("SKU-BAD", "", new BigDecimal("-1"), 1, c));
				throw new AssertionError("an invalid product was saved");
			} catch (RuntimeException e) {
				expect(Results.describe(e).contains("ConstraintViolation"), Results.describe(e));
				expect(products.findBySku("SKU-BAD").isEmpty(), "not saved");
				return "";
			}
		});
		results.run(g, "a duplicated unique key: DataIntegrityViolationException", () -> {
			try {
				customers.save(new Customer("Twin", "c0003@shop.test", new Address("x", "y", "AR"), Tier.STANDARD));
				throw new AssertionError("a duplicated email was saved");
			} catch (DataIntegrityViolationException e) {
				return e.getClass().getSimpleName();
			}
		});
	}

	// ---- concurrency

	private void concurrency() {
		String g = "Concurrency";
		int hot = 5;
		int stock = threads * ordersPerThread / 2;
		results.run(g, threads + " threads × " + ordersPerThread + " orders on " + hot + " products (retry on conflicts)", () -> {
			expect(productIds.size() >= 100 + hot, "the products of the seed");
			List<Long> hotIds = productIds.subList(100, 100 + hot);
			tx.executeWithoutResult(s -> hotIds.forEach(id -> product(id).setStock(stock)));
			orderService.retries(true);
			Map<Long, AtomicInteger> sold = new ConcurrentHashMap<>();
			hotIds.forEach(id -> sold.put(id, new AtomicInteger()));
			Set<Long> placed = ConcurrentHashMap.newKeySet();
			AtomicInteger outOfStock = new AtomicInteger();
			AtomicInteger errors = new AtomicInteger();
			List<String> firstErrors = new ArrayList<>();
			ExecutorService pool = Executors.newFixedThreadPool(threads);
			long start = System.nanoTime();
			List<Future<?>> futures = new ArrayList<>();
			for (int t = 0; t < threads; t++) {
				int thread = t;
				futures.add(pool.submit(() -> {
					Random random = new Random(thread);
					for (int i = 0; i < ordersPerThread; i++) {
						Long id = hotIds.get(random.nextInt(hot));
						int quantity = 1 + random.nextInt(2);
						try {
							placed.add(orderService.placeWithRetry(customerIds.get(random.nextInt(customerIds.size())), Map.of(id, quantity)));
							sold.get(id).addAndGet(quantity);
						} catch (OutOfStockException e) {
							outOfStock.incrementAndGet();
						} catch (RuntimeException e) {
							errors.incrementAndGet();
							synchronized (firstErrors) {
								if (firstErrors.size() < 3) firstErrors.add(Results.describe(e));
							}
						}
					}
				}));
			}
			for (Future<?> f : futures) f.get();
			pool.shutdown();
			long ms = (System.nanoTime() - start) / 1_000_000;
			expect(errors.get() == 0, errors.get() + " errors: " + firstErrors);
			for (Long id : hotIds) {
				int left = product(id).getStock();
				expect(left >= 0 && left == stock - sold.get(id).get(), "product " + id + ": " + left + " left, " + sold.get(id) + " sold of " + stock);
			}
			// the lines of the orders placed agree with the stock taken
			Map<Long, Integer> inLines = tx.execute(s -> {
				Map<Long, Integer> m = new LinkedHashMap<>();
				for (Long o : placed) {
					for (OrderLine l : orders.findById(o).orElseThrow().getLines()) m.merge(l.getProduct().getId(), l.getQuantity(), Integer::sum);
				}
				return m;
			});
			for (Long id : hotIds) expect(inLines.getOrDefault(id, 0) == sold.get(id).get(), "lines of " + id + ": " + inLines.get(id) + ", sold " + sold.get(id));
			return String.format("%d placed, %d out of stock, %d retries, %.0f orders/s", placed.size(), outOfStock.get(), orderService.retries(false),
				placed.size() * 1000.0 / Math.max(ms, 1));
		});
	}

	// ---- reports

	private void reports() {
		String g = "Report";
		results.run(g, "SELECT NEW: sales by category (GROUP BY, SUM, COUNT DISTINCT)", () -> {
			List<CategorySales> sales = new ArrayList<>(orders.salesByCategory(OrderStatus.CANCELLED));
			sales.sort(Comparator.comparing(CategorySales::amount).reversed());
			BigDecimal expected = orders.findAll().stream().filter(o -> o.getStatus() != OrderStatus.CANCELLED).map(PurchaseOrder::getTotal)
				.reduce(BigDecimal.ZERO, BigDecimal::add);
			BigDecimal sum = sales.stream().map(CategorySales::amount).reduce(BigDecimal.ZERO, BigDecimal::add);
			expect(sum.compareTo(expected) == 0, "sum " + sum + ", expected " + expected);
			for (int i = 1; i < sales.size(); i++) expect(sales.get(i - 1).amount().compareTo(sales.get(i).amount()) >= 0, "descending");
			return sales.size() + " categories";
		});
		results.run(g, "projection with aliases, HAVING, a page", () -> {
			List<OrderRepository.CustomerTotal> top = orders.topCustomers(OrderStatus.PLACED, BigDecimal.ZERO, PageRequest.of(0, 5));
			expect(!top.isEmpty() && top.size() <= 5, "top " + top.size());
			for (int i = 1; i < top.size(); i++) expect(top.get(i - 1).getTotal().compareTo(top.get(i).getTotal()) >= 0, "descending");
			return top.get(0).getName() + " " + top.get(0).getTotal();
		});
		results.run(g, "NOT EXISTS: customers without orders", () -> {
			Set<Long> with = tx.execute(s -> orders.findAll().stream().map(o -> o.getCustomer().getId()).collect(Collectors.toCollection(HashSet::new)));
			List<Customer> without = customers.withoutOrders();
			expect(without.size() == nCustomers - with.size(), without.size() + ", expected " + (nCustomers - with.size()));
			return without.size() + " customers";
		});
		results.run(g, "count by an enum; the orders of a customer by page", () -> {
			expect(orders.countByStatus(OrderStatus.CANCELLED) >= 1, "a cancelled order");
			Page<PurchaseOrder> page = orders.findByCustomerIdOrderByCreatedAtDesc(customerIds.get(1), PageRequest.of(0, 10));
			expect(page.getTotalElements() >= 1, "the orders of customer 1");
			return "";
		});
	}

	// ---- web

	private JsonNode get(String uri) {
		return http.get().uri(uri).retrieve().body(JsonNode.class);
	}

	private int status(String method, String uri, Object body) {
		var spec = http.method(org.springframework.http.HttpMethod.valueOf(method)).uri(uri);
		if (body != null) spec.contentType(MediaType.APPLICATION_JSON).body(body);
		return spec.exchange((request, response) -> response.getStatusCode().value());
	}

	private void webApi() {
		String g = "Web";
		results.run(g, "GET a page of products of a category, sorted by price", () -> {
			JsonNode page = get("/api/products?category=Category 02&sort=price,desc&size=20");
			long expected = count(s -> s.category().equals("Category 02") && s.active());
			expect(page.path("totalElements").asLong() == expected, "total " + page.path("totalElements") + ", expected " + expected);
			List<BigDecimal> prices = new ArrayList<>();
			page.path("content").forEach(p -> prices.add(p.path("price").decimalValue()));
			for (int i = 1; i < prices.size(); i++) expect(prices.get(i - 1).compareTo(prices.get(i)) >= 0, "descending prices");
			return "";
		});
		results.run(g, "GET a search: text, prices, tag", () -> {
			JsonNode page = get("/api/products?q=desk&minPrice=10&maxPrice=300&tag=new&size=50");
			long expected = count(s -> s.name().toLowerCase().contains("desk") && s.price().compareTo(BigDecimal.TEN) >= 0
				&& s.price().compareTo(new BigDecimal("300")) <= 0 && s.tags().contains("new") && s.active());
			expect(page.path("totalElements").asLong() == expected, "total " + page.path("totalElements") + ", expected " + expected);
			return expected + " products";
		});
		results.run(g, "GET a product not there: 404", () -> {
			int s = status("GET", "/api/products/999999999", null);
			expect(s == 404, "status " + s);
			return "";
		});
		results.run(g, "POST an invalid product: 400", () -> {
			int s = status("POST", "/api/products", Map.of("sku", "", "name", "x", "price", -1, "stock", 1, "category", "Category 01"));
			expect(s == 400, "status " + s);
			return "";
		});
		Long[] created = new Long[1];
		results.run(g, "POST a product: 201, then GET it", () -> {
			JsonNode body = http.post().uri("/api/products").contentType(MediaType.APPLICATION_JSON)
				.body(Map.of("sku", "SKU-WEB-1", "name", "Web Lamp", "price", "19.90", "stock", 3, "category", "Web"))
				.retrieve().body(JsonNode.class);
			created[0] = body.path("id").asLong();
			JsonNode p = get("/api/products/" + created[0]);
			expect(p.path("category").asText().equals("Web") && p.path("stock").asInt() == 3, "the product " + p);
			return "";
		});
		Long[] order = new Long[1];
		results.run(g, "POST an order: 201; GET it with its lines (open in view)", () -> {
			JsonNode body = http.post().uri("/api/orders").contentType(MediaType.APPLICATION_JSON)
				.body(Map.of("customerId", customerIds.get(3), "items", List.of(Map.of("productId", created[0], "quantity", 2),
					Map.of("productId", productIds.get(50), "quantity", 1))))
				.retrieve().body(JsonNode.class);
			order[0] = body.path("id").asLong();
			JsonNode o = get("/api/orders/" + order[0]);
			expect(o.path("lines").size() == 2 && o.path("customer").asText().equals("Customer 0003"), "the order " + o);
			return "";
		});
		results.run(g, "POST an order out of stock: 409", () -> {
			int s = status("POST", "/api/orders", Map.of("customerId", customerIds.get(3), "items", List.of(Map.of("productId", created[0], "quantity", 5))));
			expect(s == 409, "status " + s);
			return "";
		});
		results.run(g, "POST a cancel: the stock back", () -> {
			int s = status("POST", "/api/orders/" + order[0] + "/cancel", null);
			expect(s == 200 && get("/api/products/" + created[0]).path("stock").asInt() == 3, "status " + s);
			return "";
		});
		results.run(g, webRequests + " × GET a page of a search", () -> {
			Random random = new Random(7);
			long start = System.nanoTime();
			for (int i = 0; i < webRequests; i++) {
				HttpStatusCode code = http.get().uri("/api/products?category=Category %02d&page=%d&size=20&sort=price".formatted(random.nextInt(nCategories),
					random.nextInt(3))).retrieve().toBodilessEntity().getStatusCode();
				expect(code.is2xxSuccessful(), "status " + code);
			}
			return String.format("%.1f ms per request", (System.nanoTime() - start) / 1e6 / webRequests);
		});
		results.run(g, webRequests + " × GET an order with its lines", () -> {
			List<Long> ids = orders.findAll(PageRequest.of(0, 50)).map(PurchaseOrder::getId).getContent();
			long start = System.nanoTime();
			for (int i = 0; i < webRequests; i++) get("/api/orders/" + ids.get(i % ids.size()));
			return String.format("%.1f ms per request", (System.nanoTime() - start) / 1e6 / webRequests);
		});
		results.run(g, (webRequests / 2) + " × POST an order", () -> {
			Random random = new Random(11);
			long start = System.nanoTime();
			int n = webRequests / 2;
			for (int i = 0; i < n; i++) {
				int s = status("POST", "/api/orders", Map.of("customerId", customerIds.get(random.nextInt(customerIds.size())), "items",
					List.of(Map.of("productId", productIds.get(200 + random.nextInt(1000)), "quantity", 1),
						Map.of("productId", productIds.get(1200 + random.nextInt(700)), "quantity", 1))));
				expect(s == 201, "status " + s);
			}
			return String.format("%.1f ms per order", (System.nanoTime() - start) / 1e6 / n);
		});
	}

	// ---- the known gaps of the provider: GAP when they fail

	private void gaps() {
		String g = "Gap";
		results.gap(g, "@Query(nativeQuery = true) of SQL", () -> {
			long n = products.outOfStockNative();
			return n + " out of stock";
		});
		results.gap(g, "@Lock(PESSIMISTIC_WRITE): SELECT … FOR UPDATE", () -> {
			Product p = tx.execute(s -> {
				Product locked = products.lockById(productIds.get(0)).orElseThrow();
				locked.setDescription("locked");
				return locked;
			});
			expect(p != null && "locked".equals(product(productIds.get(0)).getDescription()), "written under the lock");
			return "";
		});
	}
}
