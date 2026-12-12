package e2e;

/** The result of a query of JPQL with NEW */
public record LineSummary(Long orderId, Integer lineNo, String product) {
}
