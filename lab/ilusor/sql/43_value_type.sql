-- ValueType (the enum of the model): the type of a value is boolean, number, string, enum or trigger, and null when
-- it has none of its own. cat_properties.data_type becomes value_type (the name of the other five) and required;
-- the '' that meant "none" become null; a CHECK per column says the values of the enum. Once; it fails if it was
-- already run (data_type is renamed).
SET ROLE catalog;
BEGIN;
ALTER TABLE iot_catalog.cat_properties RENAME COLUMN data_type TO value_type;
ALTER TABLE iot_catalog.cat_properties ALTER COLUMN value_type SET NOT NULL;

UPDATE iot_catalog.cat_capability_properties SET value_type = NULL WHERE value_type = '';
UPDATE iot_catalog.cat_capability_controls SET value_type = NULL WHERE value_type = '';
UPDATE iot_catalog.cat_connection_type_properties SET value_type = NULL WHERE value_type = '';
UPDATE iot_catalog.cat_area_type_capability_properties SET value_type = NULL WHERE value_type = '';
UPDATE iot_catalog.cat_capability_actions SET result_value_type = NULL WHERE result_value_type = '';

ALTER TABLE iot_catalog.cat_properties ADD CONSTRAINT cat_ck_properties_value_type
  CHECK (value_type IN ('boolean','number','string','enum','trigger'));
ALTER TABLE iot_catalog.cat_capability_properties ADD CONSTRAINT cat_ck_capability_properties_value_type
  CHECK (value_type IN ('boolean','number','string','enum','trigger'));
ALTER TABLE iot_catalog.cat_capability_controls ADD CONSTRAINT cat_ck_capability_controls_value_type
  CHECK (value_type IN ('boolean','number','string','enum','trigger'));
ALTER TABLE iot_catalog.cat_connection_type_properties ADD CONSTRAINT cat_ck_connection_type_properties_value_type
  CHECK (value_type IN ('boolean','number','string','enum','trigger'));
ALTER TABLE iot_catalog.cat_area_type_capability_properties ADD CONSTRAINT cat_ck_area_type_capability_properties_value_type
  CHECK (value_type IN ('boolean','number','string','enum','trigger'));
ALTER TABLE iot_catalog.cat_capability_actions ADD CONSTRAINT cat_ck_capability_actions_result_value_type
  CHECK (result_value_type IN ('boolean','number','string','enum','trigger'));
COMMIT;
