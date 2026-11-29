package io.github.lambdaorm.gateway;

import java.util.List;

/**
 * A name of a query that doesn't exist, with the closest ones of the schema.
 *
 * @param name the name that doesn't exist
 * @param didYouMean the closest ones
 */
public record Suggestion(String name, List<String> didYouMean) {
}
