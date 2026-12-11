package e2e;

import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.Id;
import jakarta.persistence.Inheritance;
import jakarta.persistence.InheritanceType;

@Entity(name = "Animals")
@Inheritance(strategy = InheritanceType.JOINED)
public class Animal {
	@Id
	@GeneratedValue
	public Long id;
	public String name;
}
