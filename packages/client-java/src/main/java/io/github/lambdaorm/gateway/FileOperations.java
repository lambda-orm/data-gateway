package io.github.lambdaorm.gateway;

import com.fasterxml.jackson.core.type.TypeReference;
import io.github.lambdaorm.gateway.Models.FileProperty;
import io.github.lambdaorm.gateway.Models.FileUpload;
import io.github.lambdaorm.gateway.Models.FileUploadRequest;
import io.github.lambdaorm.gateway.Models.FileUrl;
import java.util.List;

/**
 * The files of some properties (gateway {@code files.properties}, {@code docs/FILES_AND_PANELS.md}): the gateway signs
 * short-lived URLs, the bytes go between the caller and the storage. REST and WebSocket.
 */
public final class FileOperations {
	private final GatewayClient c;

	FileOperations(GatewayClient c) {
		this.c = c;
	}

	/** @return the properties that keep files that the credential sees */
	public List<FileProperty> list() {
		return c.call("files", GatewayClient.args(), new TypeReference<List<FileProperty>>() {
		});
	}

	/**
	 * A URL to upload a file to the property (write on its entity; its type and size within what its storage takes).
	 *
	 * @param entity the entity
	 * @param property the property that keeps the file
	 * @param file its name, type and size
	 * @return the URL signed to upload it, and the key to keep in the property
	 */
	public FileUpload upload(String entity, String property, FileUploadRequest file) {
		String name = file.name() == null || file.name().isEmpty() ? null : file.name();
		String type = file.type() == null || file.type().isEmpty() ? null : file.type();
		return c.call("fileUpload", GatewayClient.args("entity", entity, "property", property, "name", name, "type", type, "size", file.size()),
			FileUpload.class);
	}

	/**
	 * @param entity the entity
	 * @param property the property that keeps the file
	 * @param key the key a row of the entity keeps in the property
	 * @return a URL signed to read the file
	 */
	public FileUrl url(String entity, String property, String key) {
		return c.call("fileUrl", GatewayClient.args("entity", entity, "property", property, "key", key), FileUrl.class);
	}
}
