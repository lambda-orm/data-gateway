package support;

import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.Objects;

/**
 * What is supported, by running it. A feature has cases; each one says if it works ({@link #yes}) or not ({@link #no},
 * with a part of the error it has to give). The run fails when a case doesn't do what it says, so what is written is
 * what happened. A feature is "yes" when all its cases work, "no" when none does, "partial" otherwise.
 */
final class Matrix {
	interface Body {
		void run() throws Exception;
	}

	record Case(String name, boolean works, String error) {
	}

	record Feature(String area, String id, String title, List<Case> cases) {
		String status() {
			long works = cases.stream().filter(Case::works).count();
			return works == cases.size() ? "yes" : works == 0 ? "no" : "partial";
		}
	}

	private final List<Feature> features = new ArrayList<>();
	private String area;
	private String only = System.getenv("ONLY");
	int failed;

	void area(String name) {
		area = name;
		System.out.println("== " + name);
	}

	void feature(String id, String title) {
		features.add(new Feature(area, id, title, new ArrayList<>()));
	}

	private boolean skipped() {
		return only != null && !only.isBlank() && !features.get(features.size() - 1).id().startsWith(only);
	}

	void yes(String name, Body body) {
		Feature f = features.get(features.size() - 1);
		if (skipped()) return;
		try {
			body.run();
			System.out.println("ok   " + f.id() + ": " + name);
			f.cases().add(new Case(name, true, null));
		} catch (Throwable e) {
			failed++;
			System.out.println("FAIL " + f.id() + ": " + name + " — " + chain(e));
			f.cases().add(new Case(name, false, chain(e)));
		}
	}

	void no(String name, String error, Body body) {
		Feature f = features.get(features.size() - 1);
		if (skipped()) return;
		try {
			body.run();
			failed++;
			System.out.println("FAIL " + f.id() + ": " + name + " — it works now: say it");
			f.cases().add(new Case(name, true, null));
		} catch (Throwable e) {
			boolean said = chain(e).contains(error);
			if (!said || error.isEmpty()) failed++;
			System.out.println((said && !error.isEmpty() ? "ok   " : "FAIL ") + f.id() + ": not there, " + name + (said && !error.isEmpty() ? "" : " — another error: " + chain(e)));
			f.cases().add(new Case(name, false, chain(e)));
		}
	}

	static String chain(Throwable e) {
		StringBuilder s = new StringBuilder();
		for (Throwable t = e; t != null && s.length() < 700; t = t.getCause()) {
			s.append(s.isEmpty() ? "" : " ← ").append(t.getClass().getSimpleName()).append(": ").append(t.getMessage());
		}
		return s.toString().replace('\n', ' ');
	}

	static void is(Object actual, Object expected) {
		if (!Objects.equals(text(actual), text(expected))) throw new AssertionError("expected " + text(expected) + ", got " + text(actual));
	}

	static void that(boolean ok, String what) {
		if (!ok) throw new AssertionError(what);
	}

	/** the numbers without their zeros at the end, the arrays as lists: 3, 3L and 3.00 are the same */
	static String text(Object o) {
		if (o instanceof Object[] a) return text(List.of(java.util.Arrays.stream(a).map(Matrix::text).toArray()));
		if (o instanceof List<?> l) return l.stream().map(Matrix::text).toList().toString();
		if (o instanceof Number n) {
			BigDecimal d = new BigDecimal(n.toString()).setScale(4, java.math.RoundingMode.HALF_UP).stripTrailingZeros();
			return d.signum() == 0 ? "0" : d.toPlainString();
		}
		return String.valueOf(o);
	}

	private static String json(String s) {
		return s == null ? "null" : '"' + s.replace("\\", "\\\\").replace("\"", "\\\"").replace("\t", " ") + '"';
	}

	/** the errors are not written: they have names and numbers that change */
	void write(Path file, String jpa) throws java.io.IOException {
		StringBuilder s = new StringBuilder("{\n\t\"jpa\": " + json(jpa) + ",\n\t\"features\": [");
		for (int i = 0; i < features.size(); i++) {
			Feature f = features.get(i);
			s.append(i == 0 ? "\n" : ",\n").append("\t\t{ \"area\": ").append(json(f.area())).append(", \"id\": ").append(json(f.id())).append(", \"title\": ")
				.append(json(f.title())).append(", \"status\": ").append(json(f.status())).append(", \"cases\": [");
			for (int j = 0; j < f.cases().size(); j++) {
				Case c = f.cases().get(j);
				s.append(j == 0 ? "\n" : ",\n").append("\t\t\t{ \"name\": ").append(json(c.name())).append(", \"works\": ").append(c.works()).append(" }");
			}
			s.append("\n\t\t] }");
		}
		Files.write(file, s.append("\n\t]\n}\n").toString().getBytes(StandardCharsets.UTF_8));
	}

	int size() {
		return features.stream().mapToInt(f -> f.cases().size()).sum();
	}
}
