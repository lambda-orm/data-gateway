package io.github.lambdaorm.gateway;

import com.fasterxml.jackson.databind.node.ObjectNode;

/** The data of a stage. */
public final class StageOperations {
	private final GatewayClient c;

	StageOperations(GatewayClient c) {
		this.c = c;
	}

	/**
	 * @param stage its name
	 * @return whether the stage has its tables
	 */
	public boolean exists(String stage) {
		ObjectNode answer = c.call("stageExists", GatewayClient.args("stage", stage), ObjectNode.class);
		return answer != null && answer.path("exists").asBoolean(false);
	}

	/**
	 * @param stage its name
	 * @return the data of the stage (SchemaData of λORM)
	 */
	public ObjectNode export(String stage) {
		return c.call("stageExport", GatewayClient.args("stage", stage), ObjectNode.class);
	}

	/**
	 * Loads data (SchemaData of λORM, as export gives it) into the stage.
	 *
	 * @param stage its name
	 * @param data the data
	 */
	public void importData(String stage, Object data) {
		c.call("stageImport", GatewayClient.args("stage", stage, "data", data));
	}
}
