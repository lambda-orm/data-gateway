package io.github.lambdaorm.gateway;

import io.github.lambdaorm.gateway.Models.Health;
import io.github.lambdaorm.gateway.Models.VersionInfo;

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
}
