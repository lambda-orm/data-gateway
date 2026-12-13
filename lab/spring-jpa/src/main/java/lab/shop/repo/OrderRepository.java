package lab.shop.repo;

import java.math.BigDecimal;
import java.util.List;
import java.util.Optional;
import lab.shop.domain.OrderStatus;
import lab.shop.domain.PurchaseOrder;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.EntityGraph;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface OrderRepository extends JpaRepository<PurchaseOrder, Long> {
	Page<PurchaseOrder> findByCustomerIdOrderByCreatedAtDesc(Long customerId, Pageable page);

	long countByStatus(OrderStatus status);

	/** the order with its lines, by a JOIN FETCH (JPQL has no variable of a JOIN FETCH: their products by the graph) */
	@Query("select distinct o from PurchaseOrder o join fetch o.lines where o.id = :id")
	@EntityGraph(attributePaths = { "lines", "lines.product" })
	Optional<PurchaseOrder> withLines(@Param("id") Long id);

	/**
	 * a report: a DTO of a constructor, an aggregate by group. Not sorted by the sum: JPQL sorts by a result variable or a
	 * path, and SELECT NEW has no result variables (Hibernate's HQL takes ORDER BY sum(…); Spring Data checks the query
	 * by the grammar of JPQL on any other provider)
	 */
	@Query("select new lab.shop.repo.CategorySales(c.name, sum(l.unitPrice * l.quantity), count(distinct o.id)) "
		+ "from OrderLine l join l.order o join l.product p join p.category c where o.status <> :excluded "
		+ "group by c.name")
	List<CategorySales> salesByCategory(@Param("excluded") OrderStatus excluded);

	/** a projection of an interface with aliases, HAVING */
	interface CustomerTotal {
		String getName();

		BigDecimal getTotal();
	}

	// :minimum, not :min: on a provider that is not Hibernate, Spring Data checks the query by the grammar of JPQL, where MIN
	// is a reserved word
	@Query("select o.customer.name as name, sum(o.total) as total from PurchaseOrder o where o.status = :status "
		+ "group by o.customer.name having sum(o.total) > :minimum order by total desc")
	List<CustomerTotal> topCustomers(@Param("status") OrderStatus status, @Param("minimum") BigDecimal minimum, Pageable page);
}
