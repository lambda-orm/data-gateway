package io.github.lambdaorm.gateway.jpa.adapter;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import io.github.lambdaorm.gateway.GatewayClient;
import io.github.lambdaorm.gateway.GatewayException;
import io.github.lambdaorm.gateway.QueryOptions;
import io.github.lambdaorm.gateway.RowStream;
import io.github.lambdaorm.gateway.ScriptOptions;
import io.github.lambdaorm.gateway.jpa.core.application.port.Gateway;
import io.github.lambdaorm.gateway.jpa.core.domain.DomainEntity;
import io.github.lambdaorm.gateway.jpa.core.domain.PersistenceError;
import io.github.lambdaorm.gateway.jpa.core.domain.Scope;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.function.Consumer;
import java.util.function.Supplier;

/** The port {@link Gateway} on a connection of the Java client: REST, WebSocket or MCP, as its url says */
public final class ClientGateway implements Gateway {
	/** the rows of each batch of a read in streaming */
	private static final int STREAM_BATCH = 1000;
	/** the error of the gateway for a query it can't give so */
	private static final String NOT_STREAMED = "StreamNotSupportedError";

	private final GatewayClient client;

	/** @param client the connection */
	public ClientGateway(GatewayClient client) {
		this.client = client;
	}

	/** @return the connection */
	public GatewayClient client() {
		return client;
	}

	@Override
	public List<DomainEntity> entities() {
		return call(() -> {
			List<DomainEntity> entities = new ArrayList<>();
			for (JsonNode e : client.schema().entities()) entities.add(DomainEntity.of(e));
			return entities;
		});
	}

	@Override
	public List<DomainEntity> entities(String view) {
		return call(() -> {
			List<DomainEntity> entities = new ArrayList<>();
			for (JsonNode e : client.schema().entities(view)) entities.add(DomainEntity.of(e));
			return entities;
		});
	}

	/**
	 * The mapping of the entities of a stage: the mappings of its sources ({@code /sources}, gateway ≥ 9.5; before,
	 * the only mapping of the schema), the table and columns of each entity ({@code /mappings/{mapping}}).
	 */
	@Override
	public Map<String, io.github.lambdaorm.gateway.jpa.core.domain.EntityMapping> mappings(String stage) {
		return call(() -> {
			List<String> names = new ArrayList<>();
			java.util.Set<String> sources = new java.util.LinkedHashSet<>();
			for (JsonNode s : client.schema().stages()) {
				if (stage != null && !stage.equals(s.path("name").asText())) continue;
				s.path("sources").forEach(x -> sources.add(x.path("name").asText()));
				if (stage == null) break;
			}
			for (io.github.lambdaorm.gateway.Models.Source s : client.schema().sources()) {
				if (sources.contains(s.name()) && s.mapping() != null && !names.contains(s.mapping())) names.add(s.mapping());
			}
			if (names.isEmpty()) {
				// a gateway before 9.5: the only mapping of the schema
				List<com.fasterxml.jackson.databind.node.ObjectNode> all = client.schema().mappings();
				if (all.size() == 1) names.add(all.get(0).path("name").asText());
			}
			Map<String, io.github.lambdaorm.gateway.jpa.core.domain.EntityMapping> out = new java.util.LinkedHashMap<>();
			for (String name : names) {
				for (JsonNode e : client.schema().mapping(name).path("entities")) {
					String entity = e.path("name").asText();
					Map<String, String> columns = new java.util.LinkedHashMap<>();
					for (JsonNode p : e.path("properties")) {
						String property = p.path("name").asText();
						columns.put(property, p.hasNonNull("mapping") ? p.get("mapping").asText() : property);
					}
					String table = e.hasNonNull("mapping") ? e.get("mapping").asText() : entity;
					out.putIfAbsent(entity, new io.github.lambdaorm.gateway.jpa.core.domain.EntityMapping(entity, table, columns));
				}
			}
			return out;
		});
	}

	/** What the source of each entity can do: {@code /sources} (gateway ≥ 9.6; before, nothing) */
	@Override
	public Map<String, io.github.lambdaorm.gateway.jpa.core.domain.SourceCapabilities> capabilities() {
		return call(() -> {
			Map<String, io.github.lambdaorm.gateway.jpa.core.domain.SourceCapabilities> out = new java.util.LinkedHashMap<>();
			for (io.github.lambdaorm.gateway.Models.Source s : client.schema().sources()) {
				io.github.lambdaorm.gateway.Models.Capabilities c = s.capabilities();
				if (c == null || s.entities() == null) continue;
				for (String entity : s.entities()) {
					out.putIfAbsent(entity, new io.github.lambdaorm.gateway.jpa.core.domain.SourceCapabilities(s.name(), s.dialect(), c.transactions(), c.locks(),
							c.joins(), c.sequences()));
				}
			}
			return out;
		});
	}

	/** What the credential may do with each entity: the {@code access} of {@code /whoami} (HTTP only; else nothing) */
	@Override
	public Map<String, io.github.lambdaorm.gateway.jpa.core.domain.EntityAccess> access() {
		return call(() -> {
			Map<String, io.github.lambdaorm.gateway.jpa.core.domain.EntityAccess> out = new java.util.LinkedHashMap<>();
			Object access = client.whoami().other().get("access");
			if (access instanceof Map<?, ?> all) {
				all.forEach((entity, rights) -> {
					if (rights instanceof Map<?, ?> r) {
						out.put(entity.toString(),
								new io.github.lambdaorm.gateway.jpa.core.domain.EntityAccess(Boolean.TRUE.equals(r.get("read")), Boolean.TRUE.equals(r.get("write"))));
					}
				});
			}
			return out;
		});
	}

	/** An interactive transaction of the gateway (G1): client.begin in the stage and view of the scope */
	@Override
	public Transaction begin(Scope scope) {
		QueryOptions options = new QueryOptions();
		if (scope != null && scope.stage() != null) options.stage(scope.stage());
		if (scope != null && scope.view() != null) options.view(scope.view());
		io.github.lambdaorm.gateway.Transaction tx = call(() -> client.begin(options));
		return new Transaction() {
			@Override
			public JsonNode query(String query, Map<String, ?> data) {
				return call(() -> tx.execute(query, data));
			}

			@Override
			public JsonNode rows(String query, Map<String, ?> data, Consumer<JsonNode> each) {
				return call(() -> tx.readRows(query, data, each));
			}

			@Override
			public JsonNode script(String script, ObjectNode data) {
				return call(() -> tx.executeScript(script, data));
			}

			@Override
			public void commit() {
				call(() -> {
					tx.commit();
					return null;
				});
			}

			@Override
			public void rollback() {
				call(() -> {
					tx.rollback();
					return null;
				});
			}
		};
	}

	private static QueryOptions options(Scope scope) {
		if (scope == null || scope.stage() == null && scope.view() == null) return null;
		QueryOptions options = new QueryOptions();
		if (scope.stage() != null) options.stage(scope.stage());
		if (scope.view() != null) options.view(scope.view());
		return options;
	}

	@Override
	public JsonNode query(String query, Map<String, ?> data, Scope scope) {
		return call(() -> client.execute(query, data, options(scope)));
	}

	@Override
	public JsonNode rows(String query, Map<String, ?> data, Scope scope, Consumer<JsonNode> each) {
		return call(() -> client.readRows(query, data, options(scope), each));
	}

	@Override
	public Rows stream(String query, Map<String, ?> data, Scope scope) {
		QueryOptions options = options(scope);
		RowStream[] stream = new RowStream[1];
		JsonNode[] first = new JsonNode[1];
		try {
			stream[0] = client.stream(query, data, (options == null ? new QueryOptions() : options).batchSize(STREAM_BATCH));
			first[0] = call(() -> stream[0].nextBatch());
		} catch (GatewayException e) {
			if (e.is(io.github.lambdaorm.gateway.ErrorCode.UNSUPPORTED) || NOT_STREAMED.equals(e.name())) return null;
			throw error(e);
		} catch (PersistenceError e) {
			if (NOT_STREAMED.equals(e.name())) return null;
			throw e;
		}
		return new Rows() {
			@Override
			public JsonNode next() {
				JsonNode batch = first[0];
				first[0] = null;
				return batch != null ? batch : call(() -> stream[0].nextBatch());
			}

			@Override
			public void close() {
				stream[0].close();
			}
		};
	}

	@Override
	public JsonNode call(String name, JsonNode parameters, Scope scope) {
		return call(() -> client.callProcedure(name, parameters, options(scope)));
	}

	@Override
	public JsonNode script(String script, ObjectNode data, Scope scope, Integer timeout) {
		ScriptOptions options = new ScriptOptions();
		if (timeout != null) options.timeout(timeout);
		if (scope != null && scope.stage() != null) options.stage(scope.stage());
		if (scope != null && scope.view() != null) options.view(scope.view());
		return call(() -> client.executeScript(script, data, options));
	}

	private static <T> T call(Supplier<T> call) {
		try {
			return call.get();
		} catch (GatewayException e) {
			throw error(e);
		}
	}

	private static PersistenceError error(GatewayException e) {
		return new PersistenceError(PersistenceError.Kind.GATEWAY, e.getMessage(), e.status(), e).name(e.name())
			.code(e.category() != null ? e.category() : SourceErrors.classify(e.code() == null ? null : e.code().text(), e.getMessage()));
	}
}
