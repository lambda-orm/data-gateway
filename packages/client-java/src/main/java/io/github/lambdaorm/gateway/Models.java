package io.github.lambdaorm.gateway;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/** What the operations of the gateway answer, as types. */
public final class Models {
	private Models() {
	}

	/**
	 * The version of the gateway or of the schema.
	 *
	 * @param version the version
	 */
	public record VersionInfo(String version) {
	}

	/**
	 * What the gateway answers to health.
	 *
	 * @param message ok
	 * @param time when
	 * @param uptime seconds up
	 */
	public record Health(String message, String time, double uptime) {
	}

	/**
	 * The credential of the connection and what it can do (REST only).
	 *
	 * @param name the name of the credential
	 * @param permissions what it may do, by its roles
	 * @param schema the schema of the connection
	 * @param scripts whether it can run scripts
	 * @param other the rest of what the gateway answers (roles, context, …)
	 */
	public record Whoami(String name, List<String> permissions, String schema, boolean scripts, Map<String, Object> other) {
		/** @return a Whoami that keeps what it doesn't name in other */
		@com.fasterxml.jackson.annotation.JsonCreator
		static Whoami of(Map<String, Object> all) {
			Map<String, Object> other = new LinkedHashMap<>(all);
			Object name = other.remove("name");
			Object permissions = other.remove("permissions");
			Object schema = other.remove("schema");
			Object scripts = other.remove("scripts");
			@SuppressWarnings("unchecked")
			List<String> list = permissions instanceof List<?> l ? (List<String>) l : List.of();
			return new Whoami(name == null ? null : name.toString(), list, schema == null ? null : schema.toString(), Boolean.TRUE.equals(scripts), other);
		}
	}

	/**
	 * A source of the schema: its name, its dialect, the mapping of its entities, what its engine can do and the
	 * entities the stage reads from it.
	 *
	 * @param name its name
	 * @param dialect its dialect: PostgreSQL, MySQL, MongoDB, …
	 * @param mapping the mapping of its entities (their tables and columns: {@code schema().mapping(mapping)}), or null
	 *     from a gateway before 9.5
	 * @param capabilities what its engine can do, or null from a gateway before 9.6
	 * @param entities the entities the stage of who calls reads from it, or null from a gateway before 9.6
	 */
	public record Source(String name, String dialect, String mapping, Capabilities capabilities, List<String> entities) {
		/**
		 * @param name its name
		 * @param dialect its dialect
		 */
		public Source(String name, String dialect) {
			this(name, dialect, null);
		}

		/**
		 * @param name its name
		 * @param dialect its dialect
		 * @param mapping the mapping of its entities
		 */
		public Source(String name, String dialect, String mapping) {
			this(name, dialect, mapping, null, null);
		}
	}

	/**
	 * What the engine of a source can do.
	 *
	 * @param transactions the writes of a script commit or roll back together
	 * @param locks rows can be locked for update
	 * @param joins an include or a navigation is solved by the database in one query
	 * @param sequences the database has sequences, besides auto-increment columns
	 */
	public record Capabilities(boolean transactions, boolean locks, boolean joins, boolean sequences) {
	}

	/**
	 * What {@link SchemaOperations#search} answers: one line per match; more beyond 40, didYouMean when nothing matches.
	 *
	 * @param matches one line per match
	 * @param more how many more there are, beyond 40
	 * @param hint how to ask for less
	 * @param didYouMean the closest names, when nothing matches
	 */
	public record DomainSearch(List<String> matches, Integer more, String hint, List<String> didYouMean) {
	}

	/**
	 * What {@link SchemaOperations#describe} answers: two lines per entity, the names that don't exist apart.
	 *
	 * @param entities two lines per entity
	 * @param notFound the names that don't exist, with the closest ones
	 */
	public record DescribedEntities(List<String> entities, List<Suggestion> notFound) {
	}

	/**
	 * A query of the projects of the application ({@code [<namespace>.]<query>}) of the schema: its parameters and its model, never its text.
	 *
	 * @param name its name
	 * @param description what it is for
	 * @param parameters its parameters, with their types
	 * @param model what it returns, with the types
	 * @param writes whether it writes
	 */
	public record NamedQuery(String name, String description, List<ObjectNode> parameters, List<ObjectNode> model, boolean writes) {
	}

	/**
	 * The state of a write that waits for a person to approve it: pending, approved, done (with its result), failed,
	 * rejected (with the reason) or expired.
	 *
	 * @param id its id
	 * @param status pending, approved, done, failed, rejected or expired
	 * @param result the result of the write, when done
	 * @param error why it failed
	 * @param reason why it was rejected
	 * @param expiresAt when it expires
	 */
	public record Approval(String id, String status, JsonNode result, String error, String reason, String expiresAt) {
	}

	/**
	 * What a write that waits for a person answers at once: nothing changed yet; {@link GatewayClient#approval} tells its state.
	 *
	 * @param approval its id
	 * @param status pending
	 * @param expiresAt when it expires
	 * @param message what to do
	 */
	public record ApprovalPending(String approval, String status, String expiresAt, String message) {
	}

	/**
	 * A notification of a subscription: type is data.changed, query.changed or subscription.failed, params all of it
	 * (action, keys and count of a write of the entity; the result of the query again).
	 *
	 * @param type data.changed, query.changed or subscription.failed
	 * @param subscription the id of the subscription
	 * @param params all of it
	 */
	public record GatewayEvent(String type, String subscription, ObjectNode params) {
	}

	/**
	 * What {@link GeneralOperations#ping} answers.
	 *
	 * @param message pong
	 * @param time the time of the gateway (null on MCP)
	 */
	public record Pong(String message, String time) {
	}

	/**
	 * The state of a schema of the gateway.
	 *
	 * @param path its route
	 * @param status its status: ready, …
	 * @param since since when, or null
	 * @param restarts how many times it restarted, or null
	 * @param error why it failed, or null
	 */
	public record SchemaState(String path, String status, String since, Integer restarts, String error) {
	}

	/**
	 * A property whose value is the key of a file of a storage ({@code docs/FILES_AND_PANELS.md}).
	 *
	 * @param entity its entity
	 * @param property the property
	 * @param storage the storage of its files
	 * @param maxBytes the largest file its storage takes
	 * @param types the types (MIME) its storage takes, or null for any
	 */
	public record FileProperty(String entity, String property, String storage, long maxBytes, List<String> types) {
	}

	/**
	 * What to upload.
	 *
	 * @param name its name (for the extension of its key), or null
	 * @param type its type (MIME), or null
	 * @param size its size in bytes
	 */
	public record FileUploadRequest(String name, String type, long size) {
	}

	/**
	 * A URL signed to upload a file: a request with that method and those headers to the URL, with the bytes as its
	 * body; then keep {@code key} in the property with an update.
	 *
	 * @param key the key of the file, to keep in the property
	 * @param url the URL to upload it to
	 * @param method the method of the request
	 * @param headers the headers of the request, or null
	 * @param expiresAt when the URL expires
	 */
	public record FileUpload(String key, String url, String method, Map<String, String> headers, String expiresAt) {
	}

	/**
	 * A URL signed to read the file a row names.
	 *
	 * @param url the URL
	 * @param expiresAt when it expires
	 */
	public record FileUrl(String url, String expiresAt) {
	}
}
