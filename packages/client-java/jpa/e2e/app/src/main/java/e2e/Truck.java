package e2e;

import jakarta.persistence.DiscriminatorValue;
import jakarta.persistence.Entity;
import java.math.BigDecimal;

@Entity(name = "Truck")
@DiscriminatorValue("TRUCK")
public class Truck extends Vehicle {
	public BigDecimal load;
}
