package tpch;

import java.io.Serializable;
import java.util.Objects;

public class LineItemId implements Serializable {
	private static final long serialVersionUID = 1L;
	public Long orderKey;
	public Integer lineNumber;

	public LineItemId() {
	}

	public LineItemId(Long orderKey, Integer lineNumber) {
		this.orderKey = orderKey;
		this.lineNumber = lineNumber;
	}

	@Override
	public boolean equals(Object o) {
		return o instanceof LineItemId other && Objects.equals(orderKey, other.orderKey) && Objects.equals(lineNumber, other.lineNumber);
	}

	@Override
	public int hashCode() {
		return Objects.hash(orderKey, lineNumber);
	}
}
