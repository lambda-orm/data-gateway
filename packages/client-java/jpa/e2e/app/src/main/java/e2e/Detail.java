package e2e;

import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.Id;

@Entity(name = "Details")
public class Detail {
	@Id
	@GeneratedValue
	public Long id;
	public Long orderId;
	public String product;
	public Integer quantity;

	public Detail() {
	}

	public Detail(String product, int quantity) {
		this.product = product;
		this.quantity = quantity;
	}
}
