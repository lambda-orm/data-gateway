package io.github.lambdaorm.gateway;

import com.fasterxml.jackson.databind.JsonNode;
import java.util.List;

/** A subscription started: its id, and for a query its result now. */
public final class Subscription implements AutoCloseable {
	private final GatewayClient client;
	private final String id;
	private final JsonNode result;
	private final List<AutoCloseable> offs;

	Subscription(GatewayClient client, String id, JsonNode result, List<AutoCloseable> offs) {
		this.client = client;
		this.id = id;
		this.result = result;
		this.offs = offs;
	}

	/** @return the id of the subscription */
	public String id() {
		return id;
	}

	/** @return for a query, its result now */
	public JsonNode result() {
		return result;
	}

	static void off(List<AutoCloseable> offs) {
		for (AutoCloseable off : offs) {
			try {
				off.close();
			} catch (Exception e) {
				// it was not listening
			}
		}
	}

	/** Ends the subscription. */
	public void unsubscribe() {
		off(offs);
		client.call("unsubscribe", GatewayClient.args("subscription", id));
	}

	/** Ends the subscription. */
	@Override
	public void close() {
		unsubscribe();
	}
}
