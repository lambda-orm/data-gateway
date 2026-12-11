package e2e;

import static e2e.Main.check;

import e2e.gen.Author;
import e2e.gen.Book;
import e2e.gen.Ebook;
import e2e.gen.Genre;
import e2e.gen.Item;
import jakarta.persistence.EntityManager;
import jakarta.persistence.EntityManagerFactory;
import java.math.BigDecimal;
import java.util.List;

/**
 * JPA first (P1b): the schema gen was generated from the annotations of e2e.gen by e2e.sh (SchemaGeneration) and
 * pushed by Main; its tables and columns are those of the annotations.
 */
final class Generated {
	private Generated() {
	}

	static void run(EntityManagerFactory emf) {
		EntityManager em = emf.createEntityManager();
		em.getTransaction().begin();
		Genre novel = new Genre("NOV", "Novel");
		Genre classic = new Genre("CLA", "Classic");
		em.persist(novel);
		em.persist(classic);
		Author author = new Author();
		author.name = "Jorge Luis Borges";
		Book book = new Book();
		book.title = "Ficciones";
		book.price = new BigDecimal("12.50");
		book.author = author;
		book.tags.addAll(List.of("short stories", "1944"));
		book.genres.add(classic);
		author.books.add(book);
		em.persist(author);
		Ebook ebook = new Ebook();
		ebook.name = "El Aleph";
		ebook.pages = 146;
		em.persist(ebook);
		em.getTransaction().commit();
		check(author.id != null && book.id != null && ebook.id != null, "generated schema: the ids the source generated (IDENTITY, AUTO)");

		EntityManager read = emf.createEntityManager();
		Author found = read.find(Author.class, author.id);
		check(found != null && "Jorge Luis Borges".equals(found.name) && found.books.size() == 1, "generated schema: find, by its tables and columns");
		Book b = found.books.get(0);
		check(b.tags.size() == 2 && b.genres.size() == 1 && b.genres.iterator().next().code.equals("CLA")
			&& b.price.compareTo(new BigDecimal("12.50")) == 0, "generated schema: a collection table, a join table, a decimal");
		List<Book> byAuthor = read.createQuery("SELECT b FROM Book b WHERE b.author.name = :name", Book.class).setParameter("name", "Jorge Luis Borges")
			.getResultList();
		check(byAuthor.size() == 1, "generated schema: JPQL by a relation");
		Item item = read.find(Item.class, ebook.id);
		check(item instanceof Ebook e && e.pages == 146, "generated schema: JOINED, the subclass by its table");

		read.getTransaction().begin();
		read.remove(read.find(Ebook.class, ebook.id));
		read.remove(found);
		read.remove(read.find(Genre.class, "NOV"));
		read.remove(read.find(Genre.class, "CLA"));
		read.getTransaction().commit();
		EntityManager after = emf.createEntityManager();
		check(after.find(Author.class, author.id) == null && after.createQuery("SELECT b FROM Book b", Book.class).getResultList().isEmpty(),
			"generated schema: remove with its cascade");
	}
}
