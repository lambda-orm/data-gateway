package lab.shop.lab;

import java.util.ArrayList;
import java.util.List;

/** The results of the scenarios: each one ok, FAIL, or GAP (a known gap that failed), with its time */
public final class Results {
	/** A scenario: its group, its name, its status, its time and what it found */
	public record Result(String group, String name, String status, long ms, String detail) {
	}

	/** A scenario: what it found, or an exception (an {@link AssertionError} of {@link Results#expect}) */
	@FunctionalInterface
	public interface Scenario {
		String run() throws Exception;
	}

	public final List<Result> all = new ArrayList<>();

	/** A scenario of a group: FAIL when it throws */
	public void run(String group, String name, Scenario scenario) {
		run(group, name, scenario, "FAIL");
	}

	/** A known gap: GAP (not FAIL) when it throws */
	public void gap(String group, String name, Scenario scenario) {
		run(group, name, scenario, "GAP");
	}

	private void run(String group, String name, Scenario scenario, String failed) {
		long start = System.nanoTime();
		String status;
		String detail;
		try {
			detail = scenario.run();
			status = "ok";
		} catch (Throwable e) {
			status = failed;
			detail = describe(e);
		}
		long ms = (System.nanoTime() - start) / 1_000_000;
		Result r = new Result(group, name, status, ms, detail == null ? "" : detail);
		all.add(r);
		System.out.printf("%-4s %-12s %-62s %7d ms  %s%n", status, group, name, ms, r.detail().length() > 160 ? r.detail().substring(0, 160) + "…" : r.detail());
	}

	/** An exception and its causes, in one line */
	static String describe(Throwable e) {
		StringBuilder s = new StringBuilder();
		for (Throwable t = e; t != null && s.length() < 600; t = t.getCause() == t ? null : t.getCause()) {
			if (!s.isEmpty()) s.append(" ← ");
			String message = String.valueOf(t.getMessage()).replace('\n', ' ');
			s.append(t.getClass().getSimpleName()).append(": ").append(message.length() > 240 ? message.substring(0, 240) + "…" : message);
		}
		return s.toString();
	}

	/** A condition of a scenario */
	public static void expect(boolean ok, String what) {
		if (!ok) throw new AssertionError(what);
	}

	/** @return the scenarios that failed (GAP doesn't count) */
	public long failed() {
		return all.stream().filter(r -> r.status().equals("FAIL")).count();
	}
}
