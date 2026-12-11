package e2e;

import jakarta.persistence.AttributeConverter;
import jakarta.persistence.Converter;

@Converter(autoApply = true)
public class SkuConverter implements AttributeConverter<Sku, String> {
	@Override
	public String convertToDatabaseColumn(Sku sku) {
		return sku == null ? null : "SKU-" + sku.code();
	}

	@Override
	public Sku convertToEntityAttribute(String text) {
		return text == null ? null : new Sku(text.substring(4));
	}
}
