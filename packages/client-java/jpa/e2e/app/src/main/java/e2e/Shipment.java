package e2e;

import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.IdClass;
import jakarta.persistence.ManyToOne;

@Entity(name = "Shipments")
@IdClass(ShipmentId.class)
public class Shipment {
	@Id
	public Long orderId;
	@Id
	public Integer lineNo;
	@Id
	public Integer seq;
	public String carrier;
	@ManyToOne
	public OrderLine line;
}
