package io.github.lambdaorm.gateway.jpa.adapter;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import io.github.lambdaorm.gateway.jpa.core.domain.PersistenceError;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;

/** The schema generation of JPA through the gateway (P1c, G10): what runs without a gateway */
class GatewaySchemaGenerationTest {
	@Test
	void nothingRunsWithoutTheProperties() {
		assertFalse(GatewaySchemaGeneration.requested(Map.of()));
		assertFalse(GatewaySchemaGeneration.requested(Map.of(GatewaySchemaGeneration.DATABASE_ACTION, "none")));
		assertTrue(GatewaySchemaGeneration.requested(Map.of(GatewaySchemaGeneration.SCRIPTS_ACTION, "create")));
		// with none, run does nothing (no gateway is asked)
		GatewaySchemaGeneration.run(Map.of(), List.of());
	}

	@Test
	void aScriptOfTheClientOrNoManagementSaySo() {
		String create = GatewaySchemaGeneration.DATABASE_ACTION;
		PersistenceError e = assertThrows(PersistenceError.class, () -> GatewaySchemaGeneration.run(
			Map.of(create, "create", GatewaySchemaGeneration.CREATE_SOURCE, "script"), List.of()));
		assertTrue(e.getMessage().contains("SQL of the client"), e.getMessage());
		e = assertThrows(PersistenceError.class, () -> GatewaySchemaGeneration.run(
			Map.of(create, "create", GatewaySchemaGeneration.SQL_LOAD_SCRIPT_SOURCE, "load.sql"), List.of()));
		assertTrue(e.getMessage().contains("SQL of the client"), e.getMessage());
		e = assertThrows(PersistenceError.class, () -> GatewaySchemaGeneration.run(Map.of(create, "create"), List.of()));
		assertTrue(e.getMessage().contains(GatewaySchemaGeneration.ADMIN_URL), e.getMessage());
		e = assertThrows(PersistenceError.class, () -> GatewaySchemaGeneration.requested(Map.of(create, "update")));
		assertTrue(e.getMessage().contains("drop-and-create"), e.getMessage());
	}

	@Test
	void theSchemaIsThePathOfTheUrl() {
		assertEquals("tck", GatewaySchemaGeneration.schemaOf(Map.of(Bootstrap.URL, "http://gateway:9291/tck")));
		assertEquals("", GatewaySchemaGeneration.schemaOf(Map.of(Bootstrap.URL, "http://gateway:9291")));
		assertEquals("shop", GatewaySchemaGeneration.schemaOf(Map.of(Bootstrap.URL, "http://g/tck", GatewaySchemaGeneration.ADMIN_SCHEMA, "shop")));
	}
}
