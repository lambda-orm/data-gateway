package lab.shop.service;

import java.util.Map;
import java.util.NoSuchElementException;
import java.util.concurrent.atomic.AtomicInteger;
import lab.shop.domain.Customer;
import lab.shop.domain.OrderLine;
import lab.shop.domain.OrderStatus;
import lab.shop.domain.Product;
import lab.shop.domain.PurchaseOrder;
import lab.shop.repo.CustomerRepository;
import lab.shop.repo.OrderRepository;
import lab.shop.repo.ProductRepository;
import org.springframework.dao.OptimisticLockingFailureException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;

@Service
public class OrderService {
	private final OrderRepository orders;
	private final ProductRepository products;
	private final CustomerRepository customers;
	private final TransactionTemplate transaction;
	/** the retries of a conflict of versions (optimistic lock) */
	private final AtomicInteger retries = new AtomicInteger();

	public OrderService(OrderRepository orders, ProductRepository products, CustomerRepository customers, TransactionTemplate transaction) {
		this.orders = orders;
		this.products = products;
		this.customers = customers;
		this.transaction = transaction;
	}

	/**
	 * An order of a customer: the stock of each product checked and taken (its version guards it), the lines at the
	 * prices of the products. Out of stock: nothing of it stays (the transaction rolls back).
	 */
	@Transactional
	public Long place(Long customerId, Map<Long, Integer> items) {
		Customer customer = customers.findById(customerId).orElseThrow(() -> new NoSuchElementException("customer " + customerId));
		PurchaseOrder order = new PurchaseOrder(customer);
		for (Map.Entry<Long, Integer> item : items.entrySet()) {
			Product p = products.findById(item.getKey()).orElseThrow(() -> new NoSuchElementException("product " + item.getKey()));
			if (p.getStock() < item.getValue()) throw new OutOfStockException(p.getSku(), p.getStock(), item.getValue());
			p.setStock(p.getStock() - item.getValue());
			order.add(p, item.getValue());
		}
		return orders.save(order).getId();
	}

	/** The order again when another transaction changed a product first (a conflict of versions), up to 10 times */
	public Long placeWithRetry(Long customerId, Map<Long, Integer> items) {
		for (int attempt = 1;; attempt++) {
			try {
				return transaction.execute(status -> place(customerId, items));
			} catch (OptimisticLockingFailureException e) {
				if (attempt == 10) throw e;
				retries.incrementAndGet();
				try {
					Thread.sleep(attempt * 5L);
				} catch (InterruptedException ie) {
					Thread.currentThread().interrupt();
					throw e;
				}
			}
		}
	}

	/** @return the retries of conflicts of versions since the last reset */
	public int retries(boolean reset) {
		return reset ? retries.getAndSet(0) : retries.get();
	}

	/** A cancel: its stock back to its products */
	@Transactional
	public void cancel(Long orderId) {
		PurchaseOrder order = orders.findById(orderId).orElseThrow(() -> new NoSuchElementException("order " + orderId));
		if (order.getStatus() == OrderStatus.CANCELLED) return;
		for (OrderLine line : order.getLines()) line.getProduct().setStock(line.getProduct().getStock() + line.getQuantity());
		order.setStatus(OrderStatus.CANCELLED);
	}
}
