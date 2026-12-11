package e2e;

import jakarta.persistence.Entity;

@Entity(name = "Dogs")
public class Dog extends Animal {
	public Boolean barks;
}
