package io.github.lambdaorm.gateway.jpa.adapter;

import static org.junit.jupiter.api.Assertions.assertEquals;

import io.github.lambdaorm.gateway.jpa.core.application.Session;
import io.github.lambdaorm.gateway.jpa.core.application.SessionFactory;
import io.github.lambdaorm.gateway.jpa.core.domain.Scope;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.ManyToOne;
import jakarta.persistence.MapKeyColumn;
import jakarta.persistence.OneToMany;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;

/** A Map of the entities of a one-to-many by a column of their own ({@code @MapKeyColumn}) */
class MapKeyColumnTest {
	@Entity(name = "Departments")
	public static class Department {
		@Id
		Long id;
		@OneToMany(mappedBy = "department")
		@MapKeyColumn(name = "office", insertable = false, updatable = false)
		Map<String, Employee> employees;
	}

	@Entity(name = "Employees")
	public static class Employee {
		@Id
		Long id;
		@ManyToOne
		Department department;
	}

	static final String DOMAIN = """
		[{"name":"Departments","primaryKey":["id"],"properties":[{"name":"id","type":"integer"}],
		  "relations":[{"name":"employees","type":"manyToOne","from":"id","entity":"Employees","to":"departmentId"}]},
		 {"name":"Employees","primaryKey":["id"],"properties":[{"name":"id","type":"integer"},{"name":"departmentId","type":"integer"},{"name":"office"}],
		  "relations":[{"name":"department","from":"departmentId","entity":"Departments","to":"id"}]}]
		""";

	@Test
	void itsMapIsReadInATransactionOnce() {
		MappingTest.Memory gateway = new MappingTest.Memory(DOMAIN);
		List<Class<?>> classes = List.of(Department.class, Employee.class);
		SessionFactory factory = SessionFactory.create(gateway, new JakartaAnnotations(classes), classes, Scope.none());
		// AUTO: a read in a transaction writes what is pending first
		factory.transactions(SessionFactory.TransactionMode.AUTO);
		Session s = factory.open();
		s.begin();
		gateway.answers.add("[{\"id\":1}]");
		Department d = s.find(Department.class, 1L);
		gateway.answers.add("[{\"id\":1,\"employees\":[{\"id\":5,\"departmentId\":1,\"office\":\"A\"}]}]");
		// reading the Map writes what is pending first: not the Map itself, not read yet
		assertEquals(1, d.employees.size());
		assertEquals(5L, d.employees.get("A").id);
		s.commit();
	}

	@Test
	void theKeyOfAnEntityReadBeforeToOnlyRead() {
		MappingTest.Memory gateway = new MappingTest.Memory(DOMAIN);
		List<Class<?>> classes = List.of(Department.class, Employee.class);
		Session s = SessionFactory.create(gateway, new JakartaAnnotations(classes), classes, Scope.none()).open();
		// its row, with the column of the key, is not kept
		gateway.answers.add("[{\"id\":5,\"departmentId\":1,\"office\":\"A\",\"department\":{\"id\":1}}]");
		Object employee = s.select(s.factory().plan("SELECT e FROM Employees e"), Map.of(), 0, -1, null, java.util.Set.of(), true).get(0);
		gateway.answers.add("[{\"id\":1,\"employees\":[{\"id\":5,\"departmentId\":1,\"office\":\"A\"}]}]");
		assertEquals(Map.of("A", employee), s.find(Department.class, 1L).employees);
	}
}
