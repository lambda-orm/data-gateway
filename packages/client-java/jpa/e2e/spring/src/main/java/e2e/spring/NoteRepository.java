package e2e.spring;

import java.util.List;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.JpaSpecificationExecutor;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface NoteRepository extends JpaRepository<Note, Long>, JpaSpecificationExecutor<Note> {
	Page<Note> findByTitleStartingWith(String prefix, Pageable page);

	List<Note> findByCountryIso3(String iso3);

	/** a projection of an interface */
	interface Title {
		String getTitle();
	}

	List<Title> findByCountryName(String name);

	@Modifying
	@Query("UPDATE Notes n SET n.title = :title WHERE n.country.iso3 = :iso3")
	int retitle(@Param("iso3") String iso3, @Param("title") String title);
}
