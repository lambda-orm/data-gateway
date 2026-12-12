package e2e;

import jakarta.persistence.Embeddable;

@Embeddable
public record Contact(String kind, String value) {
}
