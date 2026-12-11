package e2e.spring;

import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** A service with transactions: what it writes is one script; an exception rolls it back */
@Service
public class Notes {
	private final NoteRepository notes;
	private final CountryRepository countries;

	public Notes(NoteRepository notes, CountryRepository countries) {
		this.notes = notes;
		this.countries = countries;
	}

	@Transactional
	public void twoAndFail(String iso3) {
		Country country = countries.findById(iso3).orElseThrow();
		notes.save(new Note("doomed 1", country));
		notes.save(new Note("doomed 2", country));
		throw new IllegalStateException("rollback");
	}

	@Transactional
	public int retitle(String iso3, String title) {
		return notes.retitle(iso3, title);
	}

	@Transactional(readOnly = true)
	public int states(String iso3) {
		// a lazy collection, read in the transaction
		return countries.findById(iso3).orElseThrow().states.size();
	}
}
