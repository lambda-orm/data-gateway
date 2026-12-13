package lab.shop.lab;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.io.File;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * The report of the lab: the results of the gateway and of Hibernate (results/gateway.json, results/hibernate.json)
 * side by side, to stdout and to results/RESULT_&lt;time&gt;.md.
 */
public final class Report {
	private Report() {
	}

	public static void main(String[] args) throws Exception {
		ObjectMapper json = new ObjectMapper();
		Map<String, JsonNode> runs = new LinkedHashMap<>();
		for (String provider : List.of("gateway", "gateway-script", "gateway-interactive", "hibernate")) {
			File f = new File("results/" + provider + ".json");
			if (f.exists()) runs.put(provider, json.readTree(f));
		}
		if (runs.isEmpty()) throw new IllegalStateException("no results/*.json");
		StringBuilder md = new StringBuilder();
		String now = LocalDateTime.now().format(DateTimeFormatter.ISO_LOCAL_DATE_TIME).substring(0, 19);
		md.append("# The Spring lab: the shop on the provider of the Data Gateway and on Hibernate (").append(now.substring(0, 10)).append(")\n\n");
		md.append("`run.sh`: the same application (Spring Boot, Spring Data JPA, a REST API) on each provider, against the same Postgres. ");
		md.append("A check is `ok`, `FAIL`, or `GAP` (a known gap of the provider that failed). Times in ms.\n\n");
		md.append("| | ").append(String.join(" | ", runs.keySet())).append(" |\n|---|").append("---|".repeat(runs.size())).append("\n");
		md.append("| versions | ");
		for (JsonNode r : runs.values()) {
			List<String> v = new ArrayList<>();
			r.path("versions").fields().forEachRemaining(e -> v.add(e.getKey() + " " + e.getValue().asText()));
			md.append(String.join(", ", v)).append(" | ");
		}
		md.append("\n| size | ");
		for (JsonNode r : runs.values()) {
			List<String> v = new ArrayList<>();
			r.path("size").fields().forEachRemaining(e -> v.add(e.getKey() + " " + e.getValue().asText()));
			md.append(String.join(", ", v)).append(" | ");
		}
		md.append("\n| checks | ");
		for (JsonNode r : runs.values()) {
			Map<String, Integer> counts = new LinkedHashMap<>(Map.of("ok", 0, "FAIL", 0, "GAP", 0));
			r.path("results").forEach(x -> counts.merge(x.path("status").asText(), 1, Integer::sum));
			md.append(counts.get("ok")).append(" ok, ").append(counts.get("FAIL")).append(" FAIL, ").append(counts.get("GAP")).append(" GAP | ");
		}
		md.append("\n| total | ");
		for (JsonNode r : runs.values()) md.append(r.path("totalMs").asLong()).append(" ms | ");
		md.append("\n\n");
		// the checks, in the order of the first run
		JsonNode first = runs.values().iterator().next();
		md.append("| Group | Check |");
		for (String p : runs.keySet()) md.append(" ").append(p).append(" | ms |");
		md.append(" Detail |\n|---|---|").append("---|---:|".repeat(runs.size())).append("---|\n");
		for (JsonNode check : first.path("results")) {
			String group = check.path("group").asText();
			String name = check.path("name").asText();
			md.append("| ").append(group).append(" | ").append(name.replace("|", "\\|")).append(" |");
			List<String> details = new ArrayList<>();
			for (Map.Entry<String, JsonNode> run : runs.entrySet()) {
				JsonNode found = null;
				for (JsonNode x : run.getValue().path("results")) {
					if (x.path("group").asText().equals(group) && x.path("name").asText().equals(name)) found = x;
				}
				if (found == null) {
					md.append(" — | — |");
					continue;
				}
				String status = found.path("status").asText();
				md.append(" ").append(status.equals("ok") ? "ok" : "**" + status + "**").append(" | ").append(found.path("ms").asLong()).append(" |");
				String detail = found.path("detail").asText();
				if (!detail.isEmpty()) details.add((runs.size() > 1 ? run.getKey() + ": " : "") + detail);
			}
			md.append(" ").append(String.join("; ", details).replace("|", "\\|")).append(" |\n");
		}
		System.out.print(md);
		Path out = Path.of("results", "RESULT_" + now.replace(':', '-') + ".md");
		Files.writeString(out, md.toString());
		System.out.println("\nwritten: " + out);
	}
}
