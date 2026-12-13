package lab.shop.repo;

import java.math.BigDecimal;

/** The sales of a category: the DTO of a query (SELECT NEW) */
public record CategorySales(String category, BigDecimal amount, Long orders) {
}
