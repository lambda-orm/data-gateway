package lab.shop.repo;

import jakarta.persistence.LockModeType;
import java.math.BigDecimal;
import java.util.Collection;
import java.util.List;
import java.util.Optional;
import java.util.stream.Stream;
import lab.shop.domain.Category;
import lab.shop.domain.Product;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.domain.Slice;
import org.springframework.data.jpa.repository.EntityGraph;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.JpaSpecificationExecutor;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface ProductRepository extends JpaRepository<Product, Long>, JpaSpecificationExecutor<Product> {
	Optional<Product> findBySku(String sku);

	List<Product> findByCategoryNameOrderByPriceAsc(String category);

	long countByCategoryName(String category);

	Page<Product> findByPriceBetween(BigDecimal min, BigDecimal max, Pageable page);

	List<Product> findTop5ByActiveTrueOrderByPriceDesc();

	Slice<Product> findByActiveTrue(Pageable page);

	/** the category with the products: no LAZY read after */
	@EntityGraph(attributePaths = "category")
	List<Product> findByIdIn(Collection<Long> ids);

	/** a join of an element collection */
	@Query("select p from Product p join p.tags t where t = :tag order by p.sku")
	List<Product> tagged(@Param("tag") String tag);

	@Query("select p from Product p order by p.id")
	Stream<Product> streamAll();

	/** a bulk update */
	@Modifying(clearAutomatically = true)
	@Query("update Product p set p.price = p.price * :factor where p.category = :category")
	int reprice(@Param("category") Category category, @Param("factor") BigDecimal factor);

	/** a pessimistic lock: SELECT … FOR UPDATE */
	@Lock(LockModeType.PESSIMISTIC_WRITE)
	@Query("select p from Product p where p.id = :id")
	Optional<Product> lockById(@Param("id") Long id);

	/** a native query of SQL */
	@Query(value = "select count(*) from product where stock = 0", nativeQuery = true)
	long outOfStockNative();
}
