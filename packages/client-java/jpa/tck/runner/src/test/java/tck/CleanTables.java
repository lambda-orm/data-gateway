package tck;

import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Statement;
import java.util.ArrayList;
import java.util.List;
import org.junit.jupiter.api.extension.BeforeEachCallback;
import org.junit.jupiter.api.extension.ExtensionContext;

/**
 * Empties every table of the database of the TCK before each test (registered for all of them by the autodetection of
 * JUnit, enabled in junit-platform.properties: surefire's configurationParameters doesn't reach the tests). The TCK
 * cleans what a test leaves with SQL ({@code createNativeQuery("DELETE FROM …")}), which the gateway doesn't run (§5.4
 * of the analysis): the runner does it, by JDBC, outside the provider.
 */
public class CleanTables implements BeforeEachCallback {
	private static String truncate;
	private static int count = -1;

	@Override
	public void beforeEach(ExtensionContext context) throws SQLException {
		String url = System.getenv("TCK_JDBC_URL");
		if (url == null) return;
		try (Connection c = DriverManager.getConnection(url, "cts1", "cts1"); Statement s = c.createStatement()) {
			// the tables again when there are others: the schema generation of JPA creates some (se.schemaGeneration)
			int now;
			try (ResultSet r = s.executeQuery("select count(*) from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE'")) {
				r.next();
				now = r.getInt(1);
			}
			if (truncate == null || now != count) {
				List<String> tables = new ArrayList<>();
				try (ResultSet r = s.executeQuery("select table_name from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE'")) {
					while (r.next()) tables.add('"' + r.getString(1) + '"');
				}
				truncate = "truncate table " + String.join(", ", tables) + " restart identity cascade";
				count = now;
			}
			s.execute(truncate);
		}
	}
}
