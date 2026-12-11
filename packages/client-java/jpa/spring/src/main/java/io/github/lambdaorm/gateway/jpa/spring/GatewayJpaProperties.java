package io.github.lambdaorm.gateway.jpa.spring;

import java.util.LinkedHashMap;
import java.util.Map;
import org.springframework.boot.context.properties.ConfigurationProperties;

/**
 * The properties of the provider of JPA on the λORM Data Gateway in Spring Boot ({@code spring.lambdaorm.gateway.*}):
 * the gateway (its URL with the schema, its credential), the stage and the view, and the rest of the provider.
 */
@ConfigurationProperties("spring.lambdaorm.gateway")
public class GatewayJpaProperties {
	/** the URL of the gateway with its schema: http://localhost:9291/northwind */
	private String url;
	/** the API key of the credential */
	private String apiKey;
	/** the token (bearer) of the credential */
	private String token;
	/** the stage of λORM of the queries, or that of the connection */
	private String stage;
	/** the view of λORM (a view.role) of the queries, or that of the connection */
	private String view;
	/** how many collections not read (LAZY) a read reads at once */
	private Integer batchSize;
	/** the log of the queries (DEBUG of io.github.lambdaorm.gateway.jpa.query) shows their values */
	private boolean logValues;
	/** an EntityManager for each web request (lazy collections read in the views), as Spring Boot does */
	private boolean openInView = true;
	/** other properties of the persistence unit */
	private Map<String, String> properties = new LinkedHashMap<>();

	/** @return the URL */
	public String getUrl() {
		return url;
	}

	/** @param url the URL */
	public void setUrl(String url) {
		this.url = url;
	}

	/** @return the API key */
	public String getApiKey() {
		return apiKey;
	}

	/** @param apiKey the API key */
	public void setApiKey(String apiKey) {
		this.apiKey = apiKey;
	}

	/** @return the token */
	public String getToken() {
		return token;
	}

	/** @param token the token */
	public void setToken(String token) {
		this.token = token;
	}

	/** @return the stage */
	public String getStage() {
		return stage;
	}

	/** @param stage the stage */
	public void setStage(String stage) {
		this.stage = stage;
	}

	/** @return the view */
	public String getView() {
		return view;
	}

	/** @param view the view */
	public void setView(String view) {
		this.view = view;
	}

	/** @return the batch size */
	public Integer getBatchSize() {
		return batchSize;
	}

	/** @param batchSize the batch size */
	public void setBatchSize(Integer batchSize) {
		this.batchSize = batchSize;
	}

	/** @return the log shows the values */
	public boolean isLogValues() {
		return logValues;
	}

	/** @param logValues the log shows the values */
	public void setLogValues(boolean logValues) {
		this.logValues = logValues;
	}

	/** @return an EntityManager for each web request */
	public boolean isOpenInView() {
		return openInView;
	}

	/** @param openInView an EntityManager for each web request */
	public void setOpenInView(boolean openInView) {
		this.openInView = openInView;
	}

	/** @return other properties */
	public Map<String, String> getProperties() {
		return properties;
	}

	/** @param properties other properties */
	public void setProperties(Map<String, String> properties) {
		this.properties = properties;
	}
}
