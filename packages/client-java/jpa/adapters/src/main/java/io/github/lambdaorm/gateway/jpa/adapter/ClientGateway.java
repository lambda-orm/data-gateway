package io.github.lambdaorm.gateway.jpa.adapter;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import io.github.lambdaorm.gateway.GatewayClient;
import io.github.lambdaorm.gateway.GatewayException;
import io.github.lambdaorm.gateway.QueryOptions;
import io.github.lambdaorm.gateway.ScriptOptions;
import io.github.lambdaorm.gateway.jpa.core.application.port.Gateway;
import io.github.lambdaorm.gateway.jpa.core.domain.DomainEntity;
import io.github.lambdaorm.gateway.jpa.core.domain.PersistenceError;
import io.github.lambdaorm.gateway.jpa.core.domain.Scope;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.function.Supplier;

/** The port {@link Gateway} on a connection of the Java client: REST, WebSocket or MCP, as its url says */
public final class ClientGateway implements Gateway {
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

	@Override
	public JsonNode query(String query, Map<String, ?> data, Scope scope) {
		QueryOptions options = null;
		if (scope != null && (scope.stage() != null || scope.view() != null)) {
			options = new QueryOptions();
			if (scope.stage() != null) options.stage(scope.stage());
			if (scope.view() != null) options.view(scope.view());
		}
		QueryOptions o = options;
		return call(() -> client.execute(query, data, o));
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
			throw new PersistenceError(PersistenceError.Kind.GATEWAY, e.getMessage(), e.status(), e).name(e.name())
				.code(SourceErrors.classify(e.code() == null ? null : e.code().text(), e.getMessage()));
		}
	}
}
