package e2e;

import jakarta.persistence.AttributeConverter;
import jakarta.persistence.Converter;

@Converter
public class YesNo implements AttributeConverter<Boolean, String> {
	@Override
	public String convertToDatabaseColumn(Boolean value) {
		return value == null ? null : value ? "Y" : "N";
	}

	@Override
	public Boolean convertToEntityAttribute(String text) {
		return text == null ? null : "Y".equals(text);
	}
}
