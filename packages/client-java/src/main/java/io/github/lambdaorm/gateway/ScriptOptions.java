package io.github.lambdaorm.gateway;

import com.fasterxml.jackson.annotation.JsonAutoDetect;
import com.fasterxml.jackson.annotation.JsonInclude;
import java.util.Map;

/** The options of a script: those of a query, and its limits. */
@JsonInclude(JsonInclude.Include.NON_NULL)
@JsonAutoDetect(fieldVisibility = JsonAutoDetect.Visibility.ANY, getterVisibility = JsonAutoDetect.Visibility.NONE,
	isGetterVisibility = JsonAutoDetect.Visibility.NONE)
public final class ScriptOptions extends QueryOptions {
	Integer timeout;
	Integer maxIterations;

	/** No options: those of the connection. */
	public ScriptOptions() {
	}

	@Override
	QueryOptions copy() {
		ScriptOptions other = (ScriptOptions) copyInto(new ScriptOptions());
		other.timeout = timeout;
		other.maxIterations = maxIterations;
		return other;
	}

	/**
	 * @param timeout in milliseconds: past it the loops of the script stop and its transaction rolls back
	 * @return this
	 */
	public ScriptOptions timeout(int timeout) {
		this.timeout = timeout;
		return this;
	}

	/**
	 * @param maxIterations of all the loops of the script together
	 * @return this
	 */
	public ScriptOptions maxIterations(int maxIterations) {
		this.maxIterations = maxIterations;
		return this;
	}

	@Override
	public ScriptOptions stage(String stage) {
		super.stage(stage);
		return this;
	}

	@Override
	public ScriptOptions view(String view) {
		super.view(view);
		return this;
	}

	@Override
	public ScriptOptions chunkSize(int chunkSize) {
		super.chunkSize(chunkSize);
		return this;
	}

	@Override
	public ScriptOptions tryAllCan(boolean tryAllCan) {
		super.tryAllCan(tryAllCan);
		return this;
	}

	@Override
	public ScriptOptions context(Map<String, Object> context) {
		super.context(context);
		return this;
	}

	@Override
	public ScriptOptions includeNull(boolean includeNull) {
		super.includeNull(includeNull);
		return this;
	}

	@Override
	public ScriptOptions includeEmpty(boolean includeEmpty) {
		super.includeEmpty(includeEmpty);
		return this;
	}

	@Override
	public ScriptOptions maxRows(int maxRows) {
		super.maxRows(maxRows);
		return this;
	}
}
