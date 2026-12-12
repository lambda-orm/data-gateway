package io.github.lambdaorm.gateway.jpa.adapter;

import java.util.List;
import java.util.Locale;

/**
 * The class of an error of a source from its text, when the gateway doesn't give its category (G2, gateway ≥ 9.6):
 * inside a script (the commit) λORM gives the error of an {@code orm.execute} as a text and a gateway before G2
 * answers {@code internal} (L16 of the analysis). The texts of PostgreSQL, MySQL, Oracle, SQL Server, MongoDB and SQLite.
 */
final class SourceErrors {
	private static final List<String> UNIQUE = List.of("duplicate key value violates unique constraint", "duplicate entry", "ora-00001",
		"violation of primary key constraint", "violation of unique key constraint", "cannot insert duplicate key", "e11000", "unique constraint failed");
	private static final List<String> FOREIGN_KEY = List.of("violates foreign key constraint", "foreign key constraint fails", "ora-02291", "ora-02292",
		"conflicted with the foreign key constraint", "conflicted with the reference constraint", "foreign key constraint failed");
	private static final List<String> NOT_NULL = List.of("violates not-null constraint", "cannot be null", "ora-01400", "cannot insert the value null",
		"not null constraint failed");
	private static final List<String> CHECK = List.of("violates check constraint", "ora-02290", "conflicted with the check constraint", "check constraint failed");

	private SourceErrors() {
	}

	/**
	 * @param code the code the client gives (from the status and the code of the database), or null
	 * @param message the message of the error
	 * @return the code: the one given, or the one of the text ({@code unique}, {@code foreign_key}, {@code not_null},
	 *     {@code check}) when the given one says nothing ({@code internal}, {@code conflict}, null)
	 */
	static String classify(String code, String message) {
		if (code != null && !code.equals("internal") && !code.equals("conflict")) return code;
		String text = message == null ? "" : message.toLowerCase(Locale.ROOT);
		if (UNIQUE.stream().anyMatch(text::contains)) return "unique";
		if (FOREIGN_KEY.stream().anyMatch(text::contains)) return "foreign_key";
		if (NOT_NULL.stream().anyMatch(text::contains)) return "not_null";
		if (CHECK.stream().anyMatch(text::contains)) return "check";
		return code;
	}

	/**
	 * @param message the message of a violation of a unique key
	 * @return it is the one of the primary key: a constraint {@code <entity>_PK} (as λORM names them) or PRIMARY KEY
	 */
	static boolean primaryKey(String message) {
		String text = message == null ? "" : message.toLowerCase(Locale.ROOT);
		return text.contains("_pk\"") || text.contains("_pkey\"") || text.contains("_pk'") || text.contains("_pk)") || text.contains("primary key") || text.contains("_id_ dup key");
	}
}
