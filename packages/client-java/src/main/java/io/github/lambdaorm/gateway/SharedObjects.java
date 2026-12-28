package io.github.lambdaorm.gateway;

import com.fasterxml.jackson.core.JsonParser;
import com.fasterxml.jackson.databind.BeanDescription;
import com.fasterxml.jackson.databind.DeserializationConfig;
import com.fasterxml.jackson.databind.DeserializationContext;
import com.fasterxml.jackson.databind.JsonDeserializer;
import com.fasterxml.jackson.databind.deser.BeanDeserializerModifier;
import com.fasterxml.jackson.databind.deser.std.DelegatingDeserializer;
import com.fasterxml.jackson.databind.util.NameTransformer;
import java.io.IOException;
import java.lang.reflect.Modifier;

/**
 * An object that is in several rows (the customer of its orders, a nation) is read once, and all of them have the same
 * object: only of the rows of {@link RowsParser}, that say which ones they are. By default only the records, that don't
 * change; with {@link GatewayOptions.Builder#sharedObjects}, any class.
 */
final class SharedObjects extends BeanDeserializerModifier {
	private static final long serialVersionUID = 1L;
	private final boolean any;

	SharedObjects(boolean any) {
		this.any = any;
	}

	@Override
	public JsonDeserializer<?> modifyDeserializer(DeserializationConfig config, BeanDescription description, JsonDeserializer<?> deserializer) {
		Class<?> type = description.getBeanClass();
		if (!any && !type.isRecord()) return deserializer;
		// Jackson needs to see the deserializer of an inner class as it is: it gives it the object it is in
		if (type.isMemberClass() && !Modifier.isStatic(type.getModifiers())) return deserializer;
		return new Once(deserializer);
	}

	private static final class Once extends DelegatingDeserializer {
		private static final long serialVersionUID = 1L;

		Once(JsonDeserializer<?> deserializer) {
			super(deserializer);
		}

		@Override
		protected JsonDeserializer<?> newDelegatingInstance(JsonDeserializer<?> deserializer) {
			return new Once(deserializer);
		}

		@Override
		@SuppressWarnings("unchecked")
		public JsonDeserializer<Object> unwrappingDeserializer(NameTransformer transformer) {
			return (JsonDeserializer<Object>) _delegatee.unwrappingDeserializer(transformer);
		}

		@Override
		public Object deserialize(JsonParser parser, DeserializationContext context) throws IOException {
			if (!(parser instanceof RowsParser rows)) return _delegatee.deserialize(parser, context);
			int number = rows.shared();
			if (number < 0) return _delegatee.deserialize(parser, context);
			Object known = rows.read(number, _delegatee);
			if (known != null) {
				rows.leave();
				return known;
			}
			Object value = _delegatee.deserialize(parser, context);
			rows.read(number, _delegatee, value);
			return value;
		}
	}
}
