package io.github.lambdaorm.gateway;

import com.fasterxml.jackson.core.type.TypeReference;
import io.github.lambdaorm.gateway.Models.Health;
import io.github.lambdaorm.gateway.Models.Pong;
import io.github.lambdaorm.gateway.Models.SchemaState;
import io.github.lambdaorm.gateway.Models.VersionInfo;
import java.util.List;

/** The gateway. */
public final class GeneralOperations {
	private final GatewayClient c;

	GeneralOperations(GatewayClient c) {
		this.c = c;
	}

	/** @return the version of the gateway */
	public VersionInfo version() {
		return c.call("version", GatewayClient.args(), VersionInfo.class);
	}

	/** @return whether the gateway is up */
	public Health health() {
		return c.call("health", GatewayClient.args(), Health.class);
	}

	/** @return that the gateway answers, without checking the schema: "pong" (on MCP, MCP's own ping) */
	public Pong ping() {
		return c.call("ping", GatewayClient.args(), Pong.class);
	}

	/** @return the schemas of the gateway and their state: on a connection to its root (a URL without a schema), REST and WebSocket */
	public List<SchemaState> schemas() {
		return c.call("schemas", GatewayClient.args(), new TypeReference<List<SchemaState>>() {
		});
	}
}
