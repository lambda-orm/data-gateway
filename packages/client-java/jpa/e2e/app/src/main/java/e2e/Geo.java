package e2e;

import jakarta.persistence.Embeddable;
import java.math.BigDecimal;

@Embeddable
public record Geo(BigDecimal lat, BigDecimal lng) {
}
