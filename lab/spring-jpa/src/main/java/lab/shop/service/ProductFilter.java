package lab.shop.service;

import java.math.BigDecimal;

/** The filter of the search of products: each part when it is given */
public record ProductFilter(String text, String category, BigDecimal minPrice, BigDecimal maxPrice, Boolean active, String tag) {
}
