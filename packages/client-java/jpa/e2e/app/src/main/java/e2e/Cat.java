package e2e;

import jakarta.persistence.Entity;

@Entity(name = "Cats")
public class Cat extends Animal {
	public Integer lives;
}
