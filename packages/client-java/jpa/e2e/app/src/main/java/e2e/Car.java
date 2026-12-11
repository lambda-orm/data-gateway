package e2e;

import jakarta.persistence.DiscriminatorValue;
import jakarta.persistence.Entity;

@Entity(name = "Car")
@DiscriminatorValue("CAR")
public class Car extends Vehicle {
	public Integer doors;
}
