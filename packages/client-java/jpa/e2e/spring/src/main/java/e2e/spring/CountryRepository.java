package e2e.spring;

import java.util.List;
import java.util.Optional;
import org.springframework.data.jpa.repository.EntityGraph;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface CountryRepository extends JpaRepository<Country, String> {
	List<Country> findByNameContainingOrderByNameAsc(String part);

	boolean existsByName(String name);

	long countByNameStartingWith(String prefix);

	@Query("SELECT c FROM Countries c WHERE c.name = :name")
	Optional<Country> named(@Param("name") String name);

	/** a query of λORM: its variables as parameters of JPQL (:iso3), which Spring Data binds */
	@Query(value = "Countries.filter(p => p.iso3 == :iso3)", nativeQuery = true)
	Country lambda(@Param("iso3") String iso3);

	@EntityGraph(attributePaths = "states")
	Optional<Country> findWithStatesByIso3(String iso3);
}
