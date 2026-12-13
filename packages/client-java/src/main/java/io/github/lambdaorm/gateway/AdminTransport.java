package io.github.lambdaorm.gateway;

/** How an {@link AdminClient} reaches the management port of a gateway. */
public enum AdminTransport {
	/** The REST API of {@code /admin} (the default) */
	REST("rest"),
	/**
	 * The MCP of management ({@code POST /admin/mcp}): each method is the tool of its endpoint; login and logout stay on
	 * REST, and the methods without a tool are {@link ErrorCode#UNSUPPORTED}
	 */
	MCP("mcp");

	private final String text;

	AdminTransport(String text) {
		this.text = text;
	}

	/** @return its name as the other clients write it: {@code rest}, {@code mcp} */
	public String text() {
		return text;
	}

	@Override
	public String toString() {
		return text;
	}
}
