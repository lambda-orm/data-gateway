package e2e;

import java.io.Serializable;

public class ShipmentId implements Serializable {
	public Long orderId;
	public Integer lineNo;
	public Integer seq;

	public ShipmentId() {
	}

	public ShipmentId(Long orderId, Integer lineNo, Integer seq) {
		this.orderId = orderId;
		this.lineNo = lineNo;
		this.seq = seq;
	}
}
