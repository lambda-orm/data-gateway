package io.github.lambdaorm.gateway.jpa.adapter;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import io.github.lambdaorm.gateway.jpa.core.application.Session;
import io.github.lambdaorm.gateway.jpa.core.application.SessionFactory;
import io.github.lambdaorm.gateway.jpa.core.domain.Scope;
import jakarta.persistence.Entity;
import jakarta.persistence.EntityListeners;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.Id;
import jakarta.persistence.MappedSuperclass;
import jakarta.persistence.PostLoad;
import jakarta.persistence.PostPersist;
import jakarta.persistence.PostRemove;
import jakarta.persistence.PostUpdate;
import jakarta.persistence.PrePersist;
import jakarta.persistence.PreRemove;
import jakarta.persistence.PreUpdate;
import jakarta.persistence.Transient;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;

/** The callbacks of §8 of the analysis: their order and their moments */
class CallbacksTest {
	static final List<String> LOG = new ArrayList<>();

	public static class Audit {
		@PrePersist
		void created(Object entity) {
			LOG.add("audit.prePersist");
			((Base) entity).createdBy = "ada";
		}

		@PreUpdate
		void updated(Object entity) {
			LOG.add("audit.preUpdate");
			((Base) entity).updatedBy = "ada";
		}
	}

	public static class Other {
		@PrePersist
		void created(Object entity) {
			LOG.add("other.prePersist");
		}
	}

	@MappedSuperclass
	@EntityListeners(Audit.class)
	public abstract static class Base {
		String createdBy;
		String updatedBy;

		@PrePersist
		void basePrePersist() {
			LOG.add("base.prePersist");
		}

		@PostLoad
		void loaded() {
			LOG.add("base.postLoad (overridden)");
		}
	}

	@Entity(name = "Notes")
	@EntityListeners(Other.class)
	public static class Note extends Base {
		@Id
		@GeneratedValue
		Long id;
		String text;
		@Transient
		boolean fail;

		@PrePersist
		void notePrePersist() {
			LOG.add("note.prePersist");
		}

		@Override
		void loaded() {
			LOG.add("note.postLoad");
		}

		@PostPersist
		void persisted() {
			LOG.add("note.postPersist id=" + id);
		}

		@PreUpdate
		void preUpdate() {
			LOG.add("note.preUpdate");
			if (fail) throw new IllegalStateException("no");
		}

		@PostUpdate
		void postUpdate() {
			LOG.add("note.postUpdate");
		}

		@PreRemove
		void preRemove() {
			LOG.add("note.preRemove");
		}

		@PostRemove
		void postRemove() {
			LOG.add("note.postRemove");
		}
	}

	static final String DOMAIN = """
		[{"name":"Notes","primaryKey":["id"],"properties":[{"name":"id","autoIncrement":true},{"name":"text"},{"name":"createdBy"},{"name":"updatedBy"}]}]
		""";

	final MappingTest.Memory gateway = new MappingTest.Memory(DOMAIN);

	Session session() {
		LOG.clear();
		List<Class<?>> classes = List.of(Note.class);
		return SessionFactory.create(gateway, new JakartaAnnotations(classes, Map.of("jakarta.persistence.validation.mode", "NONE")), classes, Scope.none())
			.open();
	}

	@Test
	void theOrderOfTheSpecificationAndTheMoments() {
		Session s = session();
		Note n = new Note();
		n.text = "hi";
		s.begin();
		s.persist(n);
		assertEquals(List.of("audit.prePersist", "other.prePersist", "base.prePersist", "note.prePersist"), LOG,
			"at persist: the listeners (of the most general class first), then the methods (the same)");
		assertEquals("ada", n.createdBy);
		LOG.clear();
		gateway.answers.add("[{\"id\":7}]");
		s.commit();
		assertEquals(List.of("note.postPersist id=7"), LOG, "after the commit, with the id");
		assertEquals("ada", gateway.data.get(0).get("w0").get("createdBy").asText(), "what @PrePersist set, inserted");

		LOG.clear();
		s.begin();
		n.text = "changed";
		gateway.answers.add("[1]");
		s.commit();
		assertEquals(List.of("audit.preUpdate", "note.preUpdate", "note.postUpdate"), LOG);
		assertEquals("ada", gateway.data.get(1).get("w0").get("updatedBy").asText(), "what @PreUpdate set, written");

		LOG.clear();
		s.begin();
		s.remove(n);
		assertEquals(List.of("note.preRemove"), LOG);
		gateway.answers.add("[1]");
		s.commit();
		assertEquals(List.of("note.preRemove", "note.postRemove"), LOG);
	}

	@Test
	void postLoadOnceAnOverrideOnce() {
		gateway.answers.add("[{\"id\":7,\"text\":\"hi\"}]");
		Session s = session();
		s.find(Note.class, 7L);
		assertEquals(List.of("note.postLoad"), LOG, "an overridden callback runs once: the override");
	}

	@Test
	void aCallbackThatFailsFailsTheCommit() {
		gateway.answers.add("[{\"id\":7,\"text\":\"hi\"}]");
		Session s = session();
		Note n = s.find(Note.class, 7L);
		s.begin();
		n.text = "changed";
		n.fail = true;
		var e = assertThrows(io.github.lambdaorm.gateway.jpa.core.domain.PersistenceError.class, s::commit);
		assertEquals(io.github.lambdaorm.gateway.jpa.core.domain.PersistenceError.Kind.ROLLBACK, e.kind());
		assertTrue(e.getCause() instanceof IllegalStateException, "the cause: the exception of the callback");
		assertEquals(1, gateway.asked.size(), "no script");
	}
}
