package lab.shop.service;

/** A product without the stock an order asks */
public class OutOfStockException extends RuntimeException {
	private static final long serialVersionUID = 1L;

	public OutOfStockException(String sku, int stock, int asked) {
		super(sku + ": " + stock + " in stock, " + asked + " asked");
	}
}
