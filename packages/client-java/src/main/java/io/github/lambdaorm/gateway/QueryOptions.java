package io.github.lambdaorm.gateway;

import com.fasterxml.jackson.annotation.JsonAutoDetect;
import com.fasterxml.jackson.annotation.JsonInclude;
import java.util.Map;

/**
 * The options of a query (QueryOptions of λORM). The stage of the connection ({@link GatewayOptions.Builder#stage},
 * {@code ?stage=}) fills the stage when it is empty.
 *
 * <pre>{@code
 * new QueryOptions().stage("default").view("sales")
 * }</pre>
 */
@JsonInclude(JsonInclude.Include.NON_NULL)
@JsonAutoDetect(fieldVisibility = JsonAutoDetect.Visibility.ANY, getterVisibility = JsonAutoDetect.Visibility.NONE,
	isGetterVisibility = JsonAutoDetect.Visibility.NONE)
public class QueryOptions {
	String stage;
	String view;
	Integer chunkSize;
	Boolean tryAllCan;
	Map<String, Object> context;
	Integer maxRows;

	/** No options: those of the connection. */
	public QueryOptions() {
	}

	QueryOptions copyInto(QueryOptions other) {
		other.stage = stage;
		other.view = view;
		other.chunkSize = chunkSize;
		other.tryAllCan = tryAllCan;
		other.context = context;
		other.maxRows = maxRows;
		return other;
	}

	QueryOptions copy() {
		return copyInto(new QueryOptions());
	}

	/** @return the stage the query runs on, or null */
	public String stage() {
		return stage;
	}

	/**
	 * @param stage the stage the query runs on
	 * @return this
	 */
	public QueryOptions stage(String stage) {
		this.stage = stage;
		return this;
	}

	/**
	 * @param view the view of the schema the query sees
	 * @return this
	 */
	public QueryOptions view(String view) {
		this.view = view;
		return this;
	}

	/**
	 * @param chunkSize the rows of each sentence of an include
	 * @return this
	 */
	public QueryOptions chunkSize(int chunkSize) {
		this.chunkSize = chunkSize;
		return this;
	}

	/**
	 * @param tryAllCan tries every constraint and answers all that fail
	 * @return this
	 */
	public QueryOptions tryAllCan(boolean tryAllCan) {
		this.tryAllCan = tryAllCan;
		return this;
	}

	/**
	 * @param context the context of the query (what its defaults and its constraints read)
	 * @return this
	 */
	public QueryOptions context(Map<String, Object> context) {
		this.context = context;
		return this;
	}

	/**
	 * @param maxRows a query across sources: the rows it can bring to sort or group in memory
	 * @return this
	 */
	public QueryOptions maxRows(int maxRows) {
		this.maxRows = maxRows;
		return this;
	}
}
