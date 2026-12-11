package e2e;

import jakarta.persistence.Embeddable;
import java.io.Serializable;
import java.util.Objects;

@Embeddable
public class LineId implements Serializable {
	public Long orderId;
	public Integer lineNo;

	public LineId() {
	}

	public LineId(Long orderId, Integer lineNo) {
		this.orderId = orderId;
		this.lineNo = lineNo;
	}

	@Override
	public boolean equals(Object o) {
		return o instanceof LineId l && Objects.equals(orderId, l.orderId) && Objects.equals(lineNo, l.lineNo);
	}

	@Override
	public int hashCode() {
		return Objects.hash(orderId, lineNo);
	}
}
