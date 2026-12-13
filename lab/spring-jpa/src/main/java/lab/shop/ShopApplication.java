package lab.shop;

import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.data.jpa.repository.config.EnableJpaAuditing;
import org.springframework.data.jpa.repository.config.EnableJpaRepositories;

/** The shop: a REST API of a catalog and its orders on Spring Data JPA */
@SpringBootApplication
@EnableJpaRepositories
@EnableJpaAuditing
public class ShopApplication {
}
