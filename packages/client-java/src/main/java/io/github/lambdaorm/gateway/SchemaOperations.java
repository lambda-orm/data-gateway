package io.github.lambdaorm.gateway;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.node.ObjectNode;
import io.github.lambdaorm.gateway.Models.DescribedEntities;
import io.github.lambdaorm.gateway.Models.DomainSearch;
import io.github.lambdaorm.gateway.Models.Source;
import io.github.lambdaorm.gateway.Models.VersionInfo;
import java.util.List;

/** The schema as the gateway loaded it. A name that doesn't exist fails with {@link ErrorCode#NOT_FOUND}. */
public final class SchemaOperations {
	private static final TypeReference<List<ObjectNode>> OBJECTS = new TypeReference<>() {
	};

	private final GatewayClient c;

	SchemaOperations(GatewayClient c) {
		this.c = c;
	}

	/** @return the whole schema */
	public ObjectNode get() {
		return c.call("schema", GatewayClient.args(), ObjectNode.class);
	}

	/** @return the version of the schema */
	public VersionInfo version() {
		return c.call("schemaVersion", GatewayClient.args(), VersionInfo.class);
	}

	/** @return the domain of the schema: its entities and enums */
	public ObjectNode domain() {
		return c.call("domain", GatewayClient.args(), ObjectNode.class);
	}

	/** @return the entities of the domain */
	public List<ObjectNode> entities() {
		return c.call("entities", GatewayClient.args(), OBJECTS);
	}

	/**
	 * @param view a view the credential may use ({@code view.role}), or null: the one of the connection
	 * @return the entities of the domain of the view: those it has, with the properties it shows (gateway ≥ 9.5)
	 */
	public List<ObjectNode> entities(String view) {
		return c.call("entities", view == null ? GatewayClient.args() : GatewayClient.args("view", view), OBJECTS);
	}

	/**
	 * @param entity its name
	 * @return an entity of the domain
	 */
	public ObjectNode entity(String entity) {
		return c.call("entity", GatewayClient.args("entity", entity), ObjectNode.class);
	}

	/**
	 * @param text what the names contain
	 * @return the entities, properties and relations whose name contains the text, as compact lines
	 */
	public DomainSearch search(String text) {
		return c.call("search", GatewayClient.args("text", text), DomainSearch.class);
	}

	/**
	 * @param entities their names
	 * @return some entities, two lines each; the names that don't exist apart, with the closest ones
	 */
	public DescribedEntities describe(List<String> entities) {
		return c.call("describe", GatewayClient.args("entities", entities), DescribedEntities.class);
	}

	/** @return the enums of the domain */
	public List<ObjectNode> enums() {
		return c.call("enums", GatewayClient.args(), OBJECTS);
	}

	/**
	 * @param name its name
	 * @return an enum of the domain
	 */
	public ObjectNode enumOf(String name) {
		return c.call("enum", GatewayClient.args("enum", name), ObjectNode.class);
	}

	/** @return the sources of the schema */
	public List<Source> sources() {
		return c.call("sources", GatewayClient.args(), new TypeReference<List<Source>>() {
		});
	}

	/**
	 * @param source its name
	 * @return a source of the schema
	 */
	public Source source(String source) {
		return c.call("source", GatewayClient.args("source", source), Source.class);
	}

	/** @return the mappings of the schema */
	public List<ObjectNode> mappings() {
		return c.call("mappings", GatewayClient.args(), OBJECTS);
	}

	/**
	 * @param mapping its name
	 * @return a mapping of the schema
	 */
	public ObjectNode mapping(String mapping) {
		return c.call("mapping", GatewayClient.args("mapping", mapping), ObjectNode.class);
	}

	/**
	 * @param mapping the name of the mapping
	 * @param entity the name of the entity
	 * @return an entity of a mapping
	 */
	public ObjectNode entityMapping(String mapping, String entity) {
		return c.call("entityMapping", GatewayClient.args("mapping", mapping, "entity", entity), ObjectNode.class);
	}

	/** @return the stages of the schema */
	public List<ObjectNode> stages() {
		return c.call("stages", GatewayClient.args(), OBJECTS);
	}

	/**
	 * @param stage its name
	 * @return a stage of the schema
	 */
	public ObjectNode stage(String stage) {
		return c.call("stage", GatewayClient.args("stage", stage), ObjectNode.class);
	}

	/** @return the views of the schema the credential can use */
	public List<String> views() {
		return c.call("views", GatewayClient.args(), new TypeReference<List<String>>() {
		});
	}

	/** @return the declarations of TypeScript of the domain (REST and WebSocket) */
	public String typings() {
		return c.call("typings", GatewayClient.args(), String.class);
	}
}
