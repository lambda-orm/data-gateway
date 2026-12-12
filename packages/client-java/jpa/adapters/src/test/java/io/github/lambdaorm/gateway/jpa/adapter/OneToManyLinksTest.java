package io.github.lambdaorm.gateway.jpa.adapter;

import static org.junit.jupiter.api.Assertions.assertTrue;

import io.github.lambdaorm.gateway.jpa.core.application.Session;
import io.github.lambdaorm.gateway.jpa.core.application.SessionFactory;
import io.github.lambdaorm.gateway.jpa.core.domain.Scope;
import jakarta.persistence.CascadeType;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.Id;
import jakarta.persistence.OneToMany;
import java.util.ArrayList;
import java.util.List;
import org.junit.jupiter.api.Test;

/** A @OneToMany without mappedBy nor @JoinColumn whose entity has no list of its name: by a table of links (JPA's default) */
class OneToManyLinksTest {
	@Entity(name = "People")
	public static class Person {
		@Id
		@GeneratedValue
		Long id;
		@OneToMany(cascade = CascadeType.ALL)
		List<Project> projects = new ArrayList<>();
	}

	@Entity(name = "Projects")
	public static class Project {
		@Id
		@GeneratedValue
		Long id;
	}

	static final String DOMAIN = """
		[{"name":"People","primaryKey":["id"],"properties":[{"name":"id","type":"integer","autoIncrement":true}],
		  "relations":[{"name":"personProjects","type":"manyToOne","from":"id","entity":"PersonProjects","to":"personId"}]},
		 {"name":"Projects","primaryKey":["id"],"properties":[{"name":"id","type":"integer","autoIncrement":true}],
		  "relations":[{"name":"personProjects","type":"manyToOne","from":"id","entity":"PersonProjects","to":"projectId"}]},
		 {"name":"PersonProjects","intermediate":true,"primaryKey":["personId","projectId"],
		  "properties":[{"name":"personId","type":"integer"},{"name":"projectId","type":"integer"}],
		  "relations":[{"name":"person","from":"personId","entity":"People","to":"id"},{"name":"project","from":"projectId","entity":"Projects","to":"id"}]}]
		""";

	@Test
	void itsLinksAreWrittenAfterBothSides() {
		MappingTest.Memory gateway = new MappingTest.Memory(DOMAIN);
		List<Class<?>> classes = List.of(Person.class, Project.class);
		Session s = SessionFactory.create(gateway, new JakartaAnnotations(classes), classes, Scope.none()).open();
		Person p = new Person();
		p.projects.add(new Project());
		s.begin();
		s.persist(p);
		gateway.answers.add("[{\"id\":1},{\"id\":2},1]");
		s.commit();
		String script = gateway.asked.get(0);
		assertTrue(script.contains("PersonProjects.insert()"), script);
		assertTrue(script.indexOf("PersonProjects.insert()") > script.indexOf("Projects.insert()"), script);
	}
}
