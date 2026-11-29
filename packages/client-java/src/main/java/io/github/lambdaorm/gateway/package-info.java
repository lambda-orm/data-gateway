/**
 * The Java client of the λORM Data Gateway: one API, five transports. The scheme of the connection string chooses
 * REST ({@code http://}, {@code https://}), JSON-RPC over WebSocket ({@code ws://}, {@code wss://}), MCP Streamable
 * HTTP ({@code mcp+http://}), MCP HTTP+SSE ({@code mcp+sse://}) or MCP over WebSocket ({@code mcp+ws://}); the same
 * query gives the same result, and the same error the same code, whichever you use. Start with
 * {@link io.github.lambdaorm.gateway.GatewayClient#connect}.
 */
package io.github.lambdaorm.gateway;
