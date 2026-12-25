package io.github.lambdaorm.gateway.jpa.adapter;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

import io.github.lambdaorm.gateway.jpa.core.application.Session;
import io.github.lambdaorm.gateway.jpa.core.application.SessionFactory;
import io.github.lambdaorm.gateway.jpa.core.domain.Scope;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.FetchType;
import jakarta.persistence.Id;
import jakarta.persistence.JoinColumn;
import jakarta.persistence.ManyToOne;
import java.util.List;
import org.junit.jupiter.api.Test;

/** A column mapped twice, as a field and as a relation: the one that isn't read only writes it */
class SharedColumnTest {
	@Entity(name = "Customers")
	public static class Customer {
		@Id
		Integer id;
		String name;
	}

	/** The key in a field, the relation read only */
	@Entity(name = "Orders")
	public static class ByField {
		@Id
		Integer id;
		Integer custKey;
		String remark;
		@ManyToOne(fetch = FetchType.LAZY)
		@JoinColumn(name = "custKey", insertable = false, updatable = false)
		Customer customer;
	}

	/** The key in the relation, the field read only */
	@Entity(name = "Orders")
	public static class ByRelation {
		@Id
		Integer id;
		@Column(insertable = false, updatable = false)
		Integer custKey;
		String remark;
		@ManyToOne(fetch = FetchType.EAGER)
		@JoinColumn(name = "custKey")
		Customer customer;
	}

	/** Both read only: the source gives it */
	@Entity(name = "Orders")
	public static class ByNone {
		@Id
		Integer id;
		@Column(insertable = false, updatable = false)
		Integer custKey;
		String remark;
		@ManyToOne(fetch = FetchType.LAZY)
		@JoinColumn(name = "custKey", insertable = false, updatable = false)
		Customer customer;
	}

	static final String DOMAIN = """
		[{"name":"Customers","primaryKey":["id"],"properties":[{"name":"id","type":"integer"},{"name":"name"}],
		  "relations":[{"name":"orders","type":"manyToOne","from":"id","entity":"Orders","to":"custKey"}]},
		 {"name":"Orders","primaryKey":["id"],"properties":[{"name":"id","type":"integer"},{"name":"custKey","type":"integer"},{"name":"remark"}],
		  "relations":[{"name":"customer","from":"custKey","entity":"Customers","to":"id"}]}]
		""";

	final MappingTest.Memory gateway = new MappingTest.Memory(DOMAIN);

	Session session(Class<?> order) {
		List<Class<?>> classes = List.of(Customer.class, order);
		return SessionFactory.create(gateway, new JakartaAnnotations(classes), classes, Scope.none()).open();
	}

	static Customer customer(int id) {
		Customer c = new Customer();
		c.id = id;
		return c;
	}

	String last() {
		return gateway.data.get(gateway.data.size() - 1).toString();
	}

	static final String WITH_CUSTOMER = "[{\"id\":1,\"custKey\":370,\"remark\":\"a\",\"customer\":{\"id\":370,\"name\":\"c\"}}]";
	static final String ROW = "[{\"id\":1,\"custKey\":370,\"remark\":\"a\"}]";

	@Test
	void theFieldIsWrittenWhenTheRelationIsReadOnly() {
		Session s = session(ByField.class);
		ByField o = new ByField();
		o.id = 1;
		o.custKey = 7;
		s.begin();
		s.persist(o);
		gateway.answers.add("[{\"id\":1}]");
		s.commit();
		assertTrue(last().contains("\"custKey\":7"), last());
	}

	@Test
	void aChangeOfTheFieldIsWrittenWhenTheRelationIsReadOnly() {
		gateway.answers.add(ROW);
		Session s = session(ByField.class);
		ByField o = s.find(ByField.class, 1);
		s.begin();
		o.custKey = 1;
		gateway.answers.add("[1]");
		s.commit();
		assertEquals(2, gateway.asked.size(), gateway.asked.toString());
		assertTrue(last().contains("\"custKey\":1"), last());
	}

	@Test
	void aChangeOfTheReadOnlyRelationIsNotWritten() {
		gateway.answers.add(ROW);
		Session s = session(ByField.class);
		ByField o = s.find(ByField.class, 1);
		s.begin();
		o.customer = null;
		o.remark = "b";
		gateway.answers.add("[1]");
		s.commit();
		assertTrue(last().contains("\"custKey\":370"), last());
	}

	@Test
	void theRelationIsWrittenWhenTheFieldIsReadOnly() {
		gateway.answers.add("[{\"id\":5,\"name\":\"c\"}]");
		Session s = session(ByRelation.class);
		Customer c = s.find(Customer.class, 5);
		ByRelation o = new ByRelation();
		o.id = 1;
		o.custKey = 9;
		o.customer = c;
		s.begin();
		s.persist(o);
		gateway.answers.add("[{\"id\":1}]");
		s.commit();
		assertTrue(last().contains("\"custKey\":5"), last());
	}

	@Test
	void aChangeOfTheReadOnlyFieldIsNotWritten() {
		gateway.answers.add(WITH_CUSTOMER);
		Session s = session(ByRelation.class);
		ByRelation o = s.find(ByRelation.class, 1);
		s.begin();
		o.custKey = 9;
		o.remark = "b";
		gateway.answers.add("[1]");
		s.commit();
		assertTrue(last().contains("\"custKey\":370"), last());
	}

	@Test
	void theRelationTakenOutIsWrittenWhenTheFieldIsReadOnly() {
		gateway.answers.add(WITH_CUSTOMER);
		Session s = session(ByRelation.class);
		ByRelation o = s.find(ByRelation.class, 1);
		s.begin();
		assertEquals(370, o.customer.id);
		o.customer = null;
		gateway.answers.add("[1]");
		s.commit();
		assertTrue(last().contains("\"custKey\":null"), last());
	}

	@Test
	void aColumnNobodyWritesIsLeftToTheSource() {
		Session s = session(ByNone.class);
		ByNone o = new ByNone();
		o.id = 1;
		o.custKey = 7;
		s.begin();
		s.persist(o);
		gateway.answers.add("[{\"id\":1}]");
		s.commit();
		assertFalse(last().contains("custKey"), last());
	}
}
