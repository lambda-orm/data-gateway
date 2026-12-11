package e2e;

import jakarta.persistence.CascadeType;
import jakarta.persistence.EmbeddedId;
import jakarta.persistence.Entity;
import jakarta.persistence.FetchType;
import jakarta.persistence.OneToMany;
import java.util.ArrayList;
import java.util.List;

@Entity(name = "OrderLines")
@jakarta.persistence.NamedQuery(name = "OrderLine.byProduct", query = "SELECT l FROM OrderLines l WHERE l.product = :p")
public class OrderLine {
	@EmbeddedId
	public LineId id;
	public String product;
	@OneToMany(cascade = CascadeType.ALL, orphanRemoval = true, fetch = FetchType.EAGER)
	@jakarta.persistence.OrderBy("seq desc")
	public List<Shipment> shipments = new ArrayList<>();
}
