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
	 * A source of the schema: its name and its dialect.
	 *
	 * @param name its name
	 * @param dialect its dialect: PostgreSQL, MySQL, MongoDB, …
	 */
	public record Source(String name, String dialect) {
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

}
