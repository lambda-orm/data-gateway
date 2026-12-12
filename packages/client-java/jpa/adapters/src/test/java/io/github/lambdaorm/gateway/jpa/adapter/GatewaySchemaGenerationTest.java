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
	void theScriptsKeepIfNotExistsUnlessTheUnitSaysNot() {
		String create = "CREATE TABLE IF NOT EXISTS SCHEMAGENSIMPLE (ID INTEGER NOT NULL)";
		assertEquals(create, GatewaySchemaGeneration.script(create, true));
		assertEquals("CREATE TABLE SCHEMAGENSIMPLE (ID INTEGER NOT NULL)", GatewaySchemaGeneration.script(create, false));
		assertEquals("create unique index I ON T (a)", GatewaySchemaGeneration.script("create unique index if not exists I ON T (a)", false));
		assertEquals("DROP TABLE IF EXISTS T", GatewaySchemaGeneration.script("DROP TABLE IF EXISTS T", false));
	}

	@Test
	void theSchemaIsThePathOfTheUrl() {
		assertEquals("tck", GatewaySchemaGeneration.schemaOf(Map.of(Bootstrap.URL, "http://gateway:9291/tck")));
		assertEquals("", GatewaySchemaGeneration.schemaOf(Map.of(Bootstrap.URL, "http://gateway:9291")));
		assertEquals("shop", GatewaySchemaGeneration.schemaOf(Map.of(Bootstrap.URL, "http://g/tck", GatewaySchemaGeneration.ADMIN_SCHEMA, "shop")));
	}
}
