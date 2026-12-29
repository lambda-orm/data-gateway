package io.github.lambdaorm.gateway;

import com.fasterxml.jackson.databind.JavaType;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import java.util.ArrayList;
import java.util.List;
import java.util.function.Supplier;

/**
 * A read in streaming (the gateway ≥ 8.2): its rows a batch at a time as the gateway reads them, without the whole
 * result in memory on either side.
 *
 * <pre>{@code
 * try (RowStream stream = gw.stream("Orders.include(p => p.details)", null, new QueryOptions().batchSize(500))) {
 *     for (ArrayNode batch = stream.nextBatch(); batch != null; batch = stream.nextBatch()) {
 *         ...
 *     }
 * }
 * }</pre>
 *
 * <p>Closing it before its end stops the read in the gateway. An error after the first rows (the gateway's, with the
 * same code as execute's) comes from {@link #nextBatch()}; a stream cut before its end is {@link ErrorCode#TRANSPORT}.
 */
public final class RowStream implements AutoCloseable {
	/** Where the batches come from: the lines of NDJSON of REST, the query.rows of the WebSocket */
	interface Source extends AutoCloseable {
		/** The next batch, or null at the end */
		ArrayNode next();

		/** The next batch, its rows read into a type; or null at the end */
		default <T> List<T> next(JavaType row, ObjectMapper mapper) {
			ArrayNode batch = next();
			if (batch == null) return null;
			List<T> rows = new ArrayList<>(batch.size());
			for (JsonNode node : batch) rows.add(mapper.convertValue(node, row));
			return rows;
		}

		@Override
		void close();
	}

	private final Source source;
	private final Transport transport;
	private final ObjectMapper mapper;
	private boolean done;

	RowStream(Source source, Transport transport, ObjectMapper mapper) {
		this.source = source;
		this.transport = transport;
		this.mapper = mapper;
	}

	/**
	 * Waits for the next batch.
	 *
	 * @return its rows, or null at the end
	 * @throws GatewayException an error of the gateway after the first rows, or a stream cut before its end
	 */
	public ArrayNode nextBatch() {
		return next(source::next);
	}

	private <B> B next(Supplier<B> read) {
		if (done) return null;
		try {
			B batch = read.get();
			if (batch == null) done = true;
			return batch;
		} catch (GatewayException e) {
			done = true;
			source.close();
			throw e.at(transport, "stream");
		}
	}

	/**
	 * The next batch with its rows decoded into a type.
	 *
	 * @param <T> the type of a row
	 * @param type the class of a row
	 * @return its rows, or null at the end
	 */
	public <T> List<T> nextBatch(Class<T> type) {
		JavaType row = mapper.constructType(type);
		return next(() -> source.next(row, mapper));
	}

	/** Stops the stream: before its end, the read in the gateway stops too. */
	@Override
	public void close() {
		done = true;
		source.close();
	}
}
