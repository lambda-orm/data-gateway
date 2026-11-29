package io.github.lambdaorm.gateway;

/** The transport of a connection: the scheme of its URL. */
public enum Transport {
	/** The REST API: {@code http://}, {@code https://} */
	HTTP("http"),
	/** JSON-RPC 2.0 over WebSocket, with notifications: {@code ws://}, {@code wss://} */
	WEBSOCKET("ws"),
	/** MCP Streamable HTTP: {@code mcp+http://}, {@code mcp+https://} */
	MCP_HTTP("mcp+http"),
	/** MCP HTTP+SSE, the legacy one: {@code mcp+sse://}, {@code mcp+sses://} */
	MCP_SSE("mcp+sse"),
	/** MCP over WebSocket (not standard): {@code mcp+ws://}, {@code mcp+wss://} */
	MCP_WEBSOCKET("mcp+ws");

	private final String text;

	Transport(String text) {
		this.text = text;
	}

	/** @return the name the other clients give it: {@code http}, {@code ws}, {@code mcp+http}, {@code mcp+sse}, {@code mcp+ws} */
	public String text() {
		return text;
	}

	@Override
	public String toString() {
		return text;
	}
}
