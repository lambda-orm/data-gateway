package io.github.lambdaorm.gateway.jpa.adapter;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

import io.github.lambdaorm.gateway.jpa.core.application.Session;
import io.github.lambdaorm.gateway.jpa.core.application.SessionFactory;
import io.github.lambdaorm.gateway.jpa.core.domain.Scope;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import java.util.List;
import org.junit.jupiter.api.Test;

/** {@code @Column(insertable = false)} is left to the source; {@code @Column(updatable = false)} keeps the value read */
class InsertableUpdatableTest {
	@Entity(name = "Notes")
	public static class Note {
		@Id
		Long id;
		@Column(insertable = false)
		String stamp;
		@Column(updatable = false)
		String author;
		String text;
	}

	@Entity(name = "Notes")
	@jakarta.persistence.DiscriminatorValue("signed")
	public static class SignedNote extends Note {
		@Column(insertable = false)
		String sign;
	}

	static final String DOMAIN = """
		[{"name":"Notes","primaryKey":["id"],"properties":[{"name":"id","type":"integer"},{"name":"stamp"},{"name":"author"},{"name":"text"},{"name":"sign"},{"name":"dtype"}]}]
		""";

	final MappingTest.Memory gateway = new MappingTest.Memory(DOMAIN);

	Session session() {
		List<Class<?>> classes = List.of(Note.class);
		return SessionFactory.create(gateway, new JakartaAnnotations(classes), classes, Scope.none()).open();
	}

	@Test
	void anInsertLeavesOutWhatIsNotInsertable() {
		Session s = session();
		Note n = new Note();
		n.id = 1L;
		n.stamp = "now";
		n.author = "ada";
		n.text = "hi";
		s.begin();
		s.persist(n);
		gateway.answers.add("[{\"id\":1}]");
		s.commit();
		String data = gateway.data.get(0).toString();
		assertFalse(data.contains("stamp"), data);
		assertTrue(data.contains("\"author\":\"ada\""), data);
	}

	@Test
	void aSubclassLeavesOutItsOwnAndThoseOfItsParent() {
		List<Class<?>> classes = List.of(Note.class, SignedNote.class);
		Session s = SessionFactory.create(gateway, new JakartaAnnotations(classes), classes, Scope.none()).open();
		SignedNote n = new SignedNote();
		n.id = 1L;
		n.stamp = "now";
		n.sign = "x";
		n.text = "hi";
		s.begin();
		s.persist(n);
		gateway.answers.add("[{\"id\":1}]");
		s.commit();
		String data = gateway.data.get(0).toString();
		assertFalse(data.contains("stamp") || data.contains("sign\":"), data);
		assertTrue(data.contains("\"text\":\"hi\""), data);
	}

	@Test
	void anUpdateWritesTheValueReadOfWhatIsNotUpdatable() {
		gateway.answers.add("[{\"id\":1,\"stamp\":\"then\",\"author\":\"ada\",\"text\":\"hi\"}]");
		Session s = session();
		Note n = s.find(Note.class, 1L);
		s.begin();
		n.author = "bob";
		n.stamp = "later";
		n.text = "bye";
		gateway.answers.add("[1]");
		s.commit();
		String data = gateway.data.get(1).toString();
		assertTrue(data.contains("\"author\":\"ada\""), data);
		assertTrue(data.contains("\"stamp\":\"later\""), data);
		assertTrue(data.contains("\"text\":\"bye\""), data);
		assertEquals(2, gateway.asked.size());
	}

	@Test
	void anUpdateWritesTheNullReadOfWhatIsNotUpdatable() {
		// λORM leaves the nulls out of a row
		gateway.answers.add("[{\"id\":1,\"text\":\"hi\"}]");
		Session s = session();
		Note n = s.find(Note.class, 1L);
		s.begin();
		n.author = "bob";
		n.text = "bye";
		gateway.answers.add("[1]");
		s.commit();
		String data = gateway.data.get(1).toString();
		assertTrue(data.contains("\"author\":null"), data);
		assertTrue(data.contains("\"text\":\"bye\""), data);
	}

	@Entity(name = "Authors")
	public static class Author {
		@Id
		Long id;
		String name;
	}

	/** The key is a field, and the relation of the same column is only to read: what a class with a composed key does */
	@Entity(name = "Books")
	public static class Book {
		@Id
		Long id;
		String title;
		Long authorId;
		@jakarta.persistence.ManyToOne
		@jakarta.persistence.JoinColumn(name = "authorId", insertable = false, updatable = false)
		Author author;
	}

	@Test
	void aRelationOnlyToReadIsNotWritten() {
		MappingTest.Memory books = new MappingTest.Memory("""
			[{"name":"Authors","primaryKey":["id"],"properties":[{"name":"id","type":"integer"},{"name":"name"}]},
			 {"name":"Books","primaryKey":["id"],"properties":[{"name":"id","type":"integer"},{"name":"title"},{"name":"authorId","type":"integer"}],
			  "relations":[{"name":"author","from":"authorId","entity":"Authors","to":"id"}]}]
			""");
		List<Class<?>> classes = List.of(Author.class, Book.class);
		Session s = SessionFactory.create(books, new JakartaAnnotations(classes), classes, Scope.none()).open();
		books.answers.add("[{\"id\":1,\"title\":\"Notes\",\"authorId\":7,\"author\":{\"id\":7,\"name\":\"Ada\"}}]");
		s.begin();
		Book book = s.find(Book.class, 1L);
		assertEquals("Ada", book.author.name);
		s.commit();
		assertEquals(1, books.asked.size(), books.asked.toString());
		// the relation doesn't write the column; its field does
		s.begin();
		book.author = null;
		s.commit();
		assertEquals(1, books.asked.size(), books.asked.toString());
		s.begin();
		book.authorId = 8L;
		books.answers.add("[1]");
		s.commit();
		assertEquals(2, books.asked.size(), books.asked.toString());
		assertTrue(books.data.get(1).toString().contains("\"authorId\":8"), books.data.get(1).toString());
	}
}
