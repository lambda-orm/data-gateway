package lab.shop.web;

import jakarta.validation.Valid;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Positive;
import jakarta.validation.constraints.PositiveOrZero;
import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.util.List;
import lab.shop.domain.OrderLine;
import lab.shop.domain.Product;
import lab.shop.domain.PurchaseOrder;
import org.springframework.data.domain.Page;

/** The bodies of the API: records, not the entities */
public final class Views {
	private Views() {
	}

	public record ProductView(Long id, String sku, String name, BigDecimal price, int stock, String category) {
		static ProductView of(Product p) {
			return new ProductView(p.getId(), p.getSku(), p.getName(), p.getPrice(), p.getStock(), p.getCategory().getName());
		}
	}

	public record PageView<T>(List<T> content, int page, int size, long totalElements, int totalPages) {
		static <E, T> PageView<T> of(Page<E> page, java.util.function.Function<E, T> map) {
			return new PageView<>(page.getContent().stream().map(map).toList(), page.getNumber(), page.getSize(), page.getTotalElements(),
				page.getTotalPages());
		}
	}

	public record NewProduct(@NotBlank String sku, @NotBlank String name, @NotNull @Positive BigDecimal price, @PositiveOrZero int stock,
		@NotBlank String category) {
	}

	public record Item(@NotNull Long productId, @Min(1) int quantity) {
	}

	public record NewOrder(@NotNull Long customerId, @NotEmpty List<@Valid Item> items) {
	}

	public record LineView(String sku, String product, int quantity, BigDecimal unitPrice) {
		static LineView of(OrderLine l) {
			return new LineView(l.getProduct().getSku(), l.getProduct().getName(), l.getQuantity(), l.getUnitPrice());
		}
	}

	public record OrderView(Long id, String customer, String status, LocalDateTime createdAt, BigDecimal total, List<LineView> lines) {
		static OrderView of(PurchaseOrder o) {
			return new OrderView(o.getId(), o.getCustomer().getName(), o.getStatus().name(), o.getCreatedAt(), o.getTotal(),
				o.getLines().stream().map(LineView::of).toList());
		}
	}

	public record Created(Long id) {
	}
}
