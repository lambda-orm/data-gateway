package lab.shop.web;

import jakarta.validation.Valid;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.NoSuchElementException;
import lab.shop.repo.OrderRepository;
import lab.shop.service.OrderService;
import lab.shop.web.Views.Created;
import lab.shop.web.Views.Item;
import lab.shop.web.Views.NewOrder;
import lab.shop.web.Views.OrderView;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/orders")
public class OrderController {
	private final OrderService service;
	private final OrderRepository orders;

	public OrderController(OrderService service, OrderRepository orders) {
		this.service = service;
		this.orders = orders;
	}

	@PostMapping
	@ResponseStatus(HttpStatus.CREATED)
	public Created place(@Valid @RequestBody NewOrder order) {
		Map<Long, Integer> items = new LinkedHashMap<>();
		for (Item i : order.items()) items.merge(i.productId(), i.quantity(), Integer::sum);
		return new Created(service.placeWithRetry(order.customerId(), items));
	}

	/** An order with its lines: LAZY, read by open in view while the view is made */
	@GetMapping("/{id}")
	public OrderView get(@PathVariable Long id) {
		return orders.findById(id).map(OrderView::of).orElseThrow(() -> new NoSuchElementException("order " + id));
	}

	@PostMapping("/{id}/cancel")
	public void cancel(@PathVariable Long id) {
		service.cancel(id);
	}
}
