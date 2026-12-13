package io.github.lambdaorm.gateway.query;

import java.util.function.Function;

/** A date or a date with its time: a property, a function of dates. */
public class DateExpr extends ComparableExpr {
	DateExpr(Function<Renderer, String> text) {
		super(text);
	}

	/** A property of type date or dateTime: {@code p.orderDate} */
	protected DateExpr(String path) {
		super(path(path));
	}

	/** @return {@code year(a)} */
	public NumberExpr<Integer> year() {
		return new NumberExpr<>(call("year", this));
	}

	/** @return {@code month(a)} */
	public NumberExpr<Integer> month() {
		return new NumberExpr<>(call("month", this));
	}

	/** @return {@code day(a)} */
	public NumberExpr<Integer> day() {
		return new NumberExpr<>(call("day", this));
	}

	/** @return {@code addDay(a, days)} */
	public DateExpr addDay(Object days) {
		return new DateExpr(call("addDay", this, days));
	}

	/** @return {@code addMonth(a, months)} */
	public DateExpr addMonth(Object months) {
		return new DateExpr(call("addMonth", this, months));
	}

	/** @return {@code dayDiff(a, other)} */
	public NumberExpr<Integer> dayDiff(Object other) {
		return new NumberExpr<>(call("dayDiff", this, other));
	}

	@Override
	public DateExpr max() {
		return new DateExpr(call("max", this));
	}

	@Override
	public DateExpr min() {
		return new DateExpr(call("min", this));
	}
}
