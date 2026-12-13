package lab.shop.repo;

import java.util.List;
import java.util.Optional;
import lab.shop.domain.Customer;
import lab.shop.domain.Tier;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface CustomerRepository extends JpaRepository<Customer, Long> {
	Optional<Customer> findByEmail(String email);

	boolean existsByEmail(String email);

	/** a derived query by a field of an embedded value */
	Page<Customer> findByAddressCity(String city, Pageable page);

	/** a projection of an interface */
	interface Summary {
		Long getId();

		String getName();

		String getEmail();
	}

	List<Summary> findByTierOrderByNameAsc(Tier tier);

	@Query("select c from Customer c where lower(c.name) like lower(concat('%', :q, '%')) order by c.name")
	List<Customer> search(@Param("q") String q);

	/** a subquery: the customers without orders */
	@Query("select c from Customer c where not exists (select o from PurchaseOrder o where o.customer = c)")
	List<Customer> withoutOrders();
}
