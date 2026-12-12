package e2e.spring;

import java.util.List;
import java.util.Optional;
import org.springframework.boot.CommandLineRunner;
import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.context.ConfigurableApplicationContext;
import org.springframework.context.annotation.Bean;
import org.springframework.data.domain.AuditorAware;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Sort;
import org.springframework.data.jpa.domain.Specification;
import org.springframework.data.jpa.repository.config.EnableJpaAuditing;
import org.springframework.data.jpa.repository.config.EnableJpaRepositories;

/**
 * The Spring program of e2e.sh: Spring Data JPA (repositories, derived queries, @Query of JPQL and of λORM, pages,
 * sorts, specifications, projections, entity graphs, auditing, transactions) on the starter, against the gateway of
 * docker-compose.yaml (the schema pushed by the program of app/). Each check prints ok or FAIL.
 */
@SpringBootApplication
@EnableJpaRepositories
@EnableJpaAuditing
public class App {
	static int failed;

	static void check(boolean ok, String what) {
		System.out.println((ok ? "ok   " : "FAIL ") + what);
		if (!ok) failed++;
	}

	public static void main(String[] args) {
		int code;
		try (ConfigurableApplicationContext context = SpringApplication.run(App.class, args)) {
			code = failed == 0 ? 0 : 1;
		}
		System.out.println(failed == 0 ? "ALL OK" : failed + " FAILED");
		System.exit(code);
	}

	@Bean
	AuditorAware<String> auditor() {
		return () -> Optional.of("e2e");
	}

	@Bean
	CommandLineRunner run(CountryRepository countries, NoteRepository notes, Notes service) {
		return args -> {
			System.out.println("== Spring Data JPA");
			notes.deleteAllInBatch();
			countries.deleteAllById(List.of("SPA", "SPB"));
			Country a = countries.save(new Country("SPA", "Spring A"));
			Country b = countries.save(new Country("SPB", "Spring B"));
			check(countries.findById("SPA").map(c -> c.name).orElse("").equals("Spring A"), "save and findById");
			check(countries.findByNameContainingOrderByNameAsc("Spring ").size() == 2, "a derived query with a sort");
			check(countries.existsByName("Spring B") && countries.countByNameStartingWith("Spring") == 2, "exists and count of derived queries");
			check(countries.named("Spring A").isPresent(), "a @Query of JPQL");
			try {
				Country found = countries.lambda("SPB");
				check(found != null && "Spring B".equals(found.name), "a @Query of λORM (nativeQuery)" + (found == null ? ": null" : ": " + found.iso3 + " " + found.name));
			} catch (RuntimeException e) {
				check(false, "a @Query of λORM (nativeQuery): " + e);
			}

			for (int i = 1; i <= 5; i++) notes.save(new Note("note " + i, i % 2 == 0 ? a : i == 5 ? null : b));
			Note first = notes.findByCountryIso3("SPB").get(0);
			check("e2e".equals(first.createdBy) && first.createdAt != null && first.modifiedAt != null, "auditing: @CreatedBy, @CreatedDate, @LastModifiedDate");

			Page<Note> page = notes.findByTitleStartingWith("note", PageRequest.of(1, 2, Sort.by("title")));
			check(page.getTotalElements() == 5 && page.getTotalPages() == 3 && page.getContent().size() == 2
				&& "note 3".equals(page.getContent().get(0).title), "a page with a sort, and its count");
			Page<Note> all = notes.findAll(PageRequest.of(0, 10, Sort.by(Sort.Direction.DESC, "id")));
			check(all.getContent().size() == 5 && all.getContent().get(0).title.equals("note 5"), "findAll with a page");

			Specification<Note> ofA = (root, query, cb) -> cb.equal(root.get("country").get("iso3"), "SPA");
			Specification<Note> titled = (root, query, cb) -> cb.like(root.get("title"), "note%");
			check(notes.findAll(ofA.and(titled)).size() == 2 && notes.count(ofA) == 2, "specifications and their count");
			check(notes.findByCountryName("Spring A").stream().map(NoteRepository.Title::getTitle).sorted().toList().equals(List.of("note 2", "note 4")),
				"a projection of an interface, by a relation");
			try {
				List<Note> byCountry = notes.findAll(Sort.by("country.name", "title"));
				check(byCountry.size() == 5, "a sort by a property of an optional relation");
			} catch (RuntimeException e) {
				// a gateway before 9.6: λORM joined its relations as an inner join, the notes without a country would be lost (L9)
				check(String.valueOf(e.getMessage()).contains("L9"), "a sort by a property of an optional relation: not yet, it says why (L9 of λORM)");
			}
			try {
				Specification<Note> distinct = (root, query, cb) -> {
					query.distinct(true);
					return cb.isNotNull(root.get("title"));
				};
				check(notes.findAll(distinct, PageRequest.of(0, 2)).getTotalElements() == 5, "a page of a distinct specification (count distinct)");
			} catch (RuntimeException e) {
				check(false, "a page of a distinct specification (count distinct): " + e);
			}

			check(countries.findWithStatesByIso3("SPA").isPresent(), "an @EntityGraph");
			check(service.states("SPA") == 0, "a lazy collection in a @Transactional");

			try {
				service.twoAndFail("SPA");
			} catch (IllegalStateException e) {
				// rolled back
			}
			check(notes.count() == 5, "@Transactional: an exception rolls back what it saved");
			check(service.retitle("SPA", "retitled") == 2 && notes.findByCountryIso3("SPA").stream().allMatch(n -> n.title.equals("retitled")),
				"a @Modifying @Query");

			Note n = notes.findByCountryIso3("SPB").get(0);
			n.title = "changed";
			notes.save(n);
			check(notes.findById(n.id).map(x -> x.title).orElse("").equals("changed"), "save of a detached entity (merge)");
			notes.deleteAll(notes.findByCountryIso3("SPB"));
			check(notes.count() == 3, "deleteAll of entities");
			notes.deleteAllInBatch();
			countries.deleteAllById(List.of("SPA", "SPB"));
			check(countries.findById("SPA").isEmpty(), "deleteAllById");
		};
	}
}
