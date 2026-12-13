package io.github.lambdaorm.gateway;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;

import io.github.lambdaorm.gateway.query.DateExpr;
import io.github.lambdaorm.gateway.query.EntityPath;
import io.github.lambdaorm.gateway.query.Fn;
import io.github.lambdaorm.gateway.query.ListPath;
import io.github.lambdaorm.gateway.query.Many;
import io.github.lambdaorm.gateway.query.NumberExpr;
import io.github.lambdaorm.gateway.query.Projection;
import io.github.lambdaorm.gateway.query.StringExpr;
import io.github.lambdaorm.gateway.query.Var;
import java.math.BigDecimal;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;

class TypedQueryTest {
	public static final class QCategory extends EntityPath {
		public QCategory(String path) {
			super(path);
		}

		public final NumberExpr<Integer> id = number("id");
		public final StringExpr name = string("name");

		public ListPath<QProduct> products() {
			return many("products", QProduct::new);
		}
	}

	public static final class QProduct extends EntityPath {
		public QProduct(String path) {
			super(path);
		}

		public final NumberExpr<Integer> id = number("id");
		public final StringExpr name = string("name");
		public final NumberExpr<BigDecimal> price = number("price");
		public final io.github.lambdaorm.gateway.query.Condition discontinued = bool("discontinued");

		public QCategory category() {
			return one("category", QCategory::new);
		}
	}

	public static final class QOrder extends EntityPath {
		public QOrder(String path) {
			super(path);
		}

		public final NumberExpr<Integer> id = number("id");
		public final DateExpr orderDate = date("orderDate");

		public ListPath<QDetail> details() {
			return many("details", QDetail::new);
		}
	}

	public static final class QDetail extends EntityPath {
		public QDetail(String path) {
			super(path);
		}

		public final NumberExpr<Integer> quantity = number("quantity");

		public QProduct product() {
			return one("product", QProduct::new);
		}
	}

	public record Product(Integer id, String name) {
	}

	private static <M> TypedQuery<Product, M> query(String entity, java.util.function.Function<String, M> meta) {
		GatewayClient client = GatewayClient.connect("http://127.0.0.1:1/lab", GatewayOptions.builder().env(name -> null).build());
		return new Repository<>(client, entity, Product.class).query(meta);
	}

	@Test
	void conditionsWriteTheirValuesAsVariables() {
		TypedQuery<Product, QProduct> q = query("Products", QProduct::new)
			.filter(p -> p.price.gt(10).and(p.category().name.eq("Beverages").or(p.discontinued.not())))
			.sort(p -> Many.of(p.category().name, p.price.desc()))
			.page(1, 20);
		assertEquals("Products.filter(p => p.price > _v1 && (p.category.name == _v2 || !p.discontinued))"
			+ ".sort(p => [p.category.name, desc(p.price)]).page(1, 20)", q.text());
		assertEquals(Map.of("_v1", 10, "_v2", "Beverages"), q.values());
		assertEquals("{\"min\":3,\"_v1\":10,\"_v2\":\"Beverages\"}", q.data(Map.of("min", 3)).toString());
	}

	@Test
	void functionsNullsListsAndVariablesOfTheData() {
		TypedQuery<Product, QProduct> q = query("Products", QProduct::new)
			.filter(p -> p.name.upper().startsWith("CH").and(p.id.in(List.of(1, 2))).and(p.category().id.eq(null))
				.and(p.price.between(Var.of("low"), Var.of("high"))).and(p.name.like("%a_")));
		assertEquals("Products.filter(p => startsWith(upper(p.name), _v1) && in(p.id, _v2) && isNull(p.category.id)"
			+ " && between(p.price, low, high) && like(p.name, _v3))", q.text());
		assertThrows(IllegalArgumentException.class, () -> Var.of("a) || true"));
	}

	@Test
	void mapsWithAggregatesAndHaving() {
		TypedQuery<Product, QProduct> q = query("Products", QProduct::new)
			.having(p -> p.price.max().gt(50))
			.map(p -> Projection.of("category", p.category().name).and("products", Fn.count()).and("avg", p.price.avg().round(2)))
			.sort(p -> p.category().name);
		assertEquals("Products.having(p => max(p.price) > _v1)"
			+ ".map(p => { category: p.category.name, products: count(1), avg: round(avg(p.price), _v2) })"
			+ ".sort(p => p.category.name)", q.text());
		assertThrows(IllegalArgumentException.class, () -> Projection.of("a: 1, b", Fn.count()));
	}

	@Test
	void includesWithTheirOwnClauses() {
		TypedQuery<Product, QOrder> q = query("Orders", QOrder::new)
			.filter(o -> o.orderDate.year().eq(1997))
			.include(o -> o.details().filter(d -> d.quantity.ge(10)).sort(d -> d.quantity).include(d -> d.product()));
		assertEquals("Orders.filter(p => year(p.orderDate) == _v1)"
			+ ".include(p => p.details.filter(q1 => q1.quantity >= _v2).sort(q2 => q2.quantity).include(q3 => q3.product))", q.text());
	}

	@Test
	void arithmeticAndOtherExpressions() {
		TypedQuery<Product, QDetail> q = query("Orders.details", QDetail::new)
			.filter(d -> d.quantity.times(d.product().price).gt(Var.of("total")).and(d.product().name.ne(d.product().category().name)));
		assertEquals("Orders.details.filter(p => (p.quantity * p.product.price) > total && p.product.name != p.product.category.name)", q.text());
	}
}
