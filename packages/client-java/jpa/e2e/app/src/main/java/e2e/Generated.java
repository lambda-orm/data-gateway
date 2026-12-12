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

	/**
	 * P1a: the classes of e2e.gen on the schema intro (the tables of gen, other names of λORM), associated by their
	 * tables and columns; what one writes the other reads.
	 */
	static void byMapping(EntityManagerFactory intro, EntityManagerFactory gen) {
		EntityManager em = intro.createEntityManager();
		em.getTransaction().begin();
		Genre poetry = new Genre("POE", "Poetry");
		em.persist(poetry);
		Author author = new Author();
		author.name = "Alfonsina Storni";
		Book book = new Book();
		book.title = "Ocre";
		book.price = new BigDecimal("9.90");
		book.author = author;
		book.tags.add("1925");
		book.genres.add(poetry);
		author.books.add(book);
		em.persist(author);
		Ebook ebook = new Ebook();
		ebook.name = "Mundo de siete pozos";
		ebook.pages = 120;
		em.persist(ebook);
		em.getTransaction().commit();
		check(author.id != null && book.id != null && ebook.id != null, "by the mapping: written on the schema intro, the ids generated");

		EntityManager other = gen.createEntityManager();
		Author read = other.find(Author.class, author.id);
		check(read != null && "Alfonsina Storni".equals(read.name) && read.books.size() == 1 && read.books.get(0).tags.equals(List.of("1925"))
			&& read.books.get(0).genres.iterator().next().code.equals("POE"), "by the mapping: the schema gen reads it (the same tables and columns)");
		EntityManager back = intro.createEntityManager();
		List<Book> books = back.createQuery("SELECT b FROM Book b WHERE b.author.name = :name AND b.price > 5", Book.class)
			.setParameter("name", "Alfonsina Storni").getResultList();
		check(books.size() == 1 && books.get(0).genres.size() == 1, "by the mapping: JPQL on the schema intro (its relations of other names)");
		check(back.find(Item.class, ebook.id) instanceof Ebook e && e.pages == 120, "by the mapping: JOINED");
		back.getTransaction().begin();
		back.remove(back.find(Ebook.class, ebook.id));
		back.remove(back.find(Author.class, author.id));
		back.remove(back.find(Genre.class, "POE"));
		back.getTransaction().commit();
		check(gen.createEntityManager().find(Author.class, author.id) == null, "by the mapping: removed with its cascade");
	}
}
