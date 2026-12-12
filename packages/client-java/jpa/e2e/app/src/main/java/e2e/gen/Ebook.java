package e2e.gen;

import jakarta.persistence.Entity;
import jakarta.persistence.Table;

@Entity
@Table(name = "GEN_EBOOKS")
public class Ebook extends Item {
	public int pages;
}
