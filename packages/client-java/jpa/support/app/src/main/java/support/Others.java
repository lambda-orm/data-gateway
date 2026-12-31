package support;

import static support.Mapping.read;
import static support.Matrix.is;

import jakarta.persistence.ParameterMode;
import jakarta.persistence.Persistence;
import jakarta.persistence.StoredProcedureQuery;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import java.util.Map;
import support.Model.*;

/** The native queries, the procedures, the generation of the schema */
final class Others {
	private Others() {
	}

	static void run(Matrix m) {
		m.area("Native queries, procedures and schema");
		m.feature("native-queries", "Native queries");
		m.yes("of λORM, with the entities they give", () -> is(read(em -> ((Customer) em.createNativeQuery("Customer.filter(p => p.name == name)", Customer.class).setParameter("name", "bob").getSingleResult()).score), 20));
		m.no("of SQL", "the gateway runs no SQL", () -> read(em -> em.createNativeQuery("SELECT * FROM SUP_CUSTOMERS").getResultList()));
		m.no("@SqlResultSetMapping", "@SqlResultSetMapping is not supported", () -> read(em -> em.createNativeQuery("Customer", "any")));
		m.feature("procedures", "Stored procedures, declared in the schema");
		m.yes("a parameter OUT", () -> read(em -> {
			StoredProcedureQuery q = em.createStoredProcedureQuery("countCustomers").registerStoredProcedureParameter("city", String.class, ParameterMode.IN)
				.registerStoredProcedureParameter("total", Integer.class, ParameterMode.OUT).setParameter("city", "Cordoba");
			q.execute();
			is(q.getOutputParameterValue("total"), 2);
			return null;
		}));
		m.yes("@NamedStoredProcedureQuery", () -> read(em -> {
			StoredProcedureQuery q = em.createNamedStoredProcedureQuery("Customer.count").setParameter("city", "Rosario");
			q.execute();
			is(q.getOutputParameterValue("total"), 1);
			return null;
		}));
		m.yes("the rows it gives, as entities", () -> is(read(em -> em.createStoredProcedureQuery("customersOf", Customer.class).registerStoredProcedureParameter("city", String.class, ParameterMode.IN)
			.setParameter("city", "Rosario").getResultList().stream().map(c -> ((Customer) c).name).toList()), List.of("bob")));
		m.yes("getSingleResult", () -> is(read(em -> ((Customer) em.createStoredProcedureQuery("customersOf", Customer.class).registerStoredProcedureParameter("city", String.class, ParameterMode.IN)
			.setParameter("city", "Rosario").getSingleResult()).name), "bob"));
		m.feature("schema-generation", "Schema generation");
		String[] yaml = { "" };
		m.yes("the lambdaORM.yaml from the annotations", () -> {
			Path file = Files.createTempFile("support", ".yaml");
			Persistence.generateSchema("support", Map.of("lambdaorm.gateway.url", Main.url, "lambdaorm.gateway.schemaTarget", file.toString()));
			yaml[0] = Files.readString(file);
			has(yaml[0], "mapping: SUP_CUSTOMERS");
		});
		m.no("a @OneToOne of both sides", "it has no weak: true", () -> has(yaml[0], "name: team, type: oneToOne, from: id, entity: Team, to: badgeId, weak: true"));
		m.no("the column of @OrderColumn of a list of entities", "it has no name: PLACE", () -> has(yaml[0], "name: PLACE"));
		m.no("the column of @MapKeyColumn", "it has no name: SIDE", () -> has(yaml[0], "name: SIDE"));
		m.no("the key of @MapsId, when its column has another name", "it has no primaryKey: [ownerId]", () -> has(yaml[0], "primaryKey: [ownerId]"));
		m.no("a @Lob longer than 255", "it has the length 255", () -> Matrix.that(!yaml[0].contains("name: longText, type: string, length: 255"), "it has the length 255"));
		m.no("from a script of SQL", "a script is SQL of the client", () -> Persistence.generateSchema("support", Map.of("lambdaorm.gateway.url", Main.url, "jakarta.persistence.schema-generation.database.action", "create",
			"jakarta.persistence.schema-generation.create-source", "script", "jakarta.persistence.schema-generation.create-script-source", "create.sql")));
	}

	private static void has(String yaml, String text) {
		Matrix.that(yaml.contains(text), "it has no " + (text.endsWith("weak: true") ? "weak: true" : text));
	}
}
