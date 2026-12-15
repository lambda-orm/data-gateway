-- The review of the domain (README: "La revisión del dominio"): what the database needs before `lambdaorm push -s ddl`
-- brings it to the model. Once, after 46_enums_undefined.sql; it can be repeated (every step checks what it changes).
--  1. The '' that meant "none" in the references of a capability control become null: they get foreign keys.
--  2. The audit columns (Audited: created_at, created_by, updated_at, updated_by) get a default in the database, so
--     that whoever writes a row without them (a service, a script) still writes one, and their nulls get it: push makes
--     them NOT NULL. The three entities that become Audited (DeviceConnections, DeviceLinks, IntegrationTasks) get them.
--  3. loc_subjects.identity_id is the uuid of an identity (Subjects.identity).
BEGIN;
SET ROLE catalog;
UPDATE iot_catalog.cat_capability_controls SET property_id = NULL WHERE property_id = '';
UPDATE iot_catalog.cat_capability_controls SET status_property_id = NULL WHERE status_property_id = '';
UPDATE iot_catalog.cat_capability_controls SET options_property_id = NULL WHERE options_property_id = '';
UPDATE iot_catalog.cat_capability_controls SET action_id = NULL WHERE action_id = '';
SET ROLE catalog;
ALTER TABLE common.cmn_countries ALTER COLUMN created_at SET DEFAULT now(), ALTER COLUMN created_by SET DEFAULT CURRENT_USER,
  ALTER COLUMN updated_at SET DEFAULT now(), ALTER COLUMN updated_by SET DEFAULT CURRENT_USER;
UPDATE common.cmn_countries SET created_at = coalesce(created_at, now()), created_by = coalesce(created_by, CURRENT_USER),
  updated_at = coalesce(updated_at, created_at, now()), updated_by = coalesce(updated_by, created_by, CURRENT_USER)
  WHERE created_at IS NULL OR created_by IS NULL OR updated_at IS NULL OR updated_by IS NULL;
ALTER TABLE common.cmn_currencies ALTER COLUMN created_at SET DEFAULT now(), ALTER COLUMN created_by SET DEFAULT CURRENT_USER,
  ALTER COLUMN updated_at SET DEFAULT now(), ALTER COLUMN updated_by SET DEFAULT CURRENT_USER;
UPDATE common.cmn_currencies SET created_at = coalesce(created_at, now()), created_by = coalesce(created_by, CURRENT_USER),
  updated_at = coalesce(updated_at, created_at, now()), updated_by = coalesce(updated_by, created_by, CURRENT_USER)
  WHERE created_at IS NULL OR created_by IS NULL OR updated_at IS NULL OR updated_by IS NULL;
ALTER TABLE common.cmn_document_types ALTER COLUMN created_at SET DEFAULT now(), ALTER COLUMN created_by SET DEFAULT CURRENT_USER,
  ALTER COLUMN updated_at SET DEFAULT now(), ALTER COLUMN updated_by SET DEFAULT CURRENT_USER;
UPDATE common.cmn_document_types SET created_at = coalesce(created_at, now()), created_by = coalesce(created_by, CURRENT_USER),
  updated_at = coalesce(updated_at, created_at, now()), updated_by = coalesce(updated_by, created_by, CURRENT_USER)
  WHERE created_at IS NULL OR created_by IS NULL OR updated_at IS NULL OR updated_by IS NULL;
ALTER TABLE common.cmn_languages ALTER COLUMN created_at SET DEFAULT now(), ALTER COLUMN created_by SET DEFAULT CURRENT_USER,
  ALTER COLUMN updated_at SET DEFAULT now(), ALTER COLUMN updated_by SET DEFAULT CURRENT_USER;
UPDATE common.cmn_languages SET created_at = coalesce(created_at, now()), created_by = coalesce(created_by, CURRENT_USER),
  updated_at = coalesce(updated_at, created_at, now()), updated_by = coalesce(updated_by, created_by, CURRENT_USER)
  WHERE created_at IS NULL OR created_by IS NULL OR updated_at IS NULL OR updated_by IS NULL;
ALTER TABLE iot_catalog.cat_area_categories ALTER COLUMN created_at SET DEFAULT now(), ALTER COLUMN created_by SET DEFAULT CURRENT_USER,
  ALTER COLUMN updated_at SET DEFAULT now(), ALTER COLUMN updated_by SET DEFAULT CURRENT_USER;
UPDATE iot_catalog.cat_area_categories SET created_at = coalesce(created_at, now()), created_by = coalesce(created_by, CURRENT_USER),
  updated_at = coalesce(updated_at, created_at, now()), updated_by = coalesce(updated_by, created_by, CURRENT_USER)
  WHERE created_at IS NULL OR created_by IS NULL OR updated_at IS NULL OR updated_by IS NULL;
ALTER TABLE iot_catalog.cat_area_type_capabilities ALTER COLUMN created_at SET DEFAULT now(), ALTER COLUMN created_by SET DEFAULT CURRENT_USER,
  ALTER COLUMN updated_at SET DEFAULT now(), ALTER COLUMN updated_by SET DEFAULT CURRENT_USER;
UPDATE iot_catalog.cat_area_type_capabilities SET created_at = coalesce(created_at, now()), created_by = coalesce(created_by, CURRENT_USER),
  updated_at = coalesce(updated_at, created_at, now()), updated_by = coalesce(updated_by, created_by, CURRENT_USER)
  WHERE created_at IS NULL OR created_by IS NULL OR updated_at IS NULL OR updated_by IS NULL;
ALTER TABLE iot_catalog.cat_area_type_cases ALTER COLUMN created_at SET DEFAULT now(), ALTER COLUMN created_by SET DEFAULT CURRENT_USER,
  ALTER COLUMN updated_at SET DEFAULT now(), ALTER COLUMN updated_by SET DEFAULT CURRENT_USER;
UPDATE iot_catalog.cat_area_type_cases SET created_at = coalesce(created_at, now()), created_by = coalesce(created_by, CURRENT_USER),
  updated_at = coalesce(updated_at, created_at, now()), updated_by = coalesce(updated_by, created_by, CURRENT_USER)
  WHERE created_at IS NULL OR created_by IS NULL OR updated_at IS NULL OR updated_by IS NULL;
ALTER TABLE iot_catalog.cat_area_type_scenes ALTER COLUMN created_at SET DEFAULT now(), ALTER COLUMN created_by SET DEFAULT CURRENT_USER,
  ALTER COLUMN updated_at SET DEFAULT now(), ALTER COLUMN updated_by SET DEFAULT CURRENT_USER;
UPDATE iot_catalog.cat_area_type_scenes SET created_at = coalesce(created_at, now()), created_by = coalesce(created_by, CURRENT_USER),
  updated_at = coalesce(updated_at, created_at, now()), updated_by = coalesce(updated_by, created_by, CURRENT_USER)
  WHERE created_at IS NULL OR created_by IS NULL OR updated_at IS NULL OR updated_by IS NULL;
ALTER TABLE iot_catalog.cat_area_types ALTER COLUMN created_at SET DEFAULT now(), ALTER COLUMN created_by SET DEFAULT CURRENT_USER,
  ALTER COLUMN updated_at SET DEFAULT now(), ALTER COLUMN updated_by SET DEFAULT CURRENT_USER;
UPDATE iot_catalog.cat_area_types SET created_at = coalesce(created_at, now()), created_by = coalesce(created_by, CURRENT_USER),
  updated_at = coalesce(updated_at, created_at, now()), updated_by = coalesce(updated_by, created_by, CURRENT_USER)
  WHERE created_at IS NULL OR created_by IS NULL OR updated_at IS NULL OR updated_by IS NULL;
ALTER TABLE iot_catalog.cat_capabilities ALTER COLUMN created_at SET DEFAULT now(), ALTER COLUMN created_by SET DEFAULT CURRENT_USER,
  ALTER COLUMN updated_at SET DEFAULT now(), ALTER COLUMN updated_by SET DEFAULT CURRENT_USER;
UPDATE iot_catalog.cat_capabilities SET created_at = coalesce(created_at, now()), created_by = coalesce(created_by, CURRENT_USER),
  updated_at = coalesce(updated_at, created_at, now()), updated_by = coalesce(updated_by, created_by, CURRENT_USER)
  WHERE created_at IS NULL OR created_by IS NULL OR updated_at IS NULL OR updated_by IS NULL;
ALTER TABLE iot_catalog.cat_capability_actions ALTER COLUMN created_at SET DEFAULT now(), ALTER COLUMN created_by SET DEFAULT CURRENT_USER,
  ALTER COLUMN updated_at SET DEFAULT now(), ALTER COLUMN updated_by SET DEFAULT CURRENT_USER;
UPDATE iot_catalog.cat_capability_actions SET created_at = coalesce(created_at, now()), created_by = coalesce(created_by, CURRENT_USER),
  updated_at = coalesce(updated_at, created_at, now()), updated_by = coalesce(updated_by, created_by, CURRENT_USER)
  WHERE created_at IS NULL OR created_by IS NULL OR updated_at IS NULL OR updated_by IS NULL;
ALTER TABLE iot_catalog.cat_capability_controls ALTER COLUMN created_at SET DEFAULT now(), ALTER COLUMN created_by SET DEFAULT CURRENT_USER,
  ALTER COLUMN updated_at SET DEFAULT now(), ALTER COLUMN updated_by SET DEFAULT CURRENT_USER;
UPDATE iot_catalog.cat_capability_controls SET created_at = coalesce(created_at, now()), created_by = coalesce(created_by, CURRENT_USER),
  updated_at = coalesce(updated_at, created_at, now()), updated_by = coalesce(updated_by, created_by, CURRENT_USER)
  WHERE created_at IS NULL OR created_by IS NULL OR updated_at IS NULL OR updated_by IS NULL;
ALTER TABLE iot_catalog.cat_capability_properties ALTER COLUMN created_at SET DEFAULT now(), ALTER COLUMN created_by SET DEFAULT CURRENT_USER,
  ALTER COLUMN updated_at SET DEFAULT now(), ALTER COLUMN updated_by SET DEFAULT CURRENT_USER;
UPDATE iot_catalog.cat_capability_properties SET created_at = coalesce(created_at, now()), created_by = coalesce(created_by, CURRENT_USER),
  updated_at = coalesce(updated_at, created_at, now()), updated_by = coalesce(updated_by, created_by, CURRENT_USER)
  WHERE created_at IS NULL OR created_by IS NULL OR updated_at IS NULL OR updated_by IS NULL;
ALTER TABLE iot_catalog.cat_case_handler_device_types ALTER COLUMN created_at SET DEFAULT now(), ALTER COLUMN created_by SET DEFAULT CURRENT_USER,
  ALTER COLUMN updated_at SET DEFAULT now(), ALTER COLUMN updated_by SET DEFAULT CURRENT_USER;
UPDATE iot_catalog.cat_case_handler_device_types SET created_at = coalesce(created_at, now()), created_by = coalesce(created_by, CURRENT_USER),
  updated_at = coalesce(updated_at, created_at, now()), updated_by = coalesce(updated_by, created_by, CURRENT_USER)
  WHERE created_at IS NULL OR created_by IS NULL OR updated_at IS NULL OR updated_by IS NULL;
ALTER TABLE iot_catalog.cat_case_parameters ALTER COLUMN created_at SET DEFAULT now(), ALTER COLUMN created_by SET DEFAULT CURRENT_USER,
  ALTER COLUMN updated_at SET DEFAULT now(), ALTER COLUMN updated_by SET DEFAULT CURRENT_USER;
UPDATE iot_catalog.cat_case_parameters SET created_at = coalesce(created_at, now()), created_by = coalesce(created_by, CURRENT_USER),
  updated_at = coalesce(updated_at, created_at, now()), updated_by = coalesce(updated_by, created_by, CURRENT_USER)
  WHERE created_at IS NULL OR created_by IS NULL OR updated_at IS NULL OR updated_by IS NULL;
ALTER TABLE iot_catalog.cat_case_properties ALTER COLUMN created_at SET DEFAULT now(), ALTER COLUMN created_by SET DEFAULT CURRENT_USER,
  ALTER COLUMN updated_at SET DEFAULT now(), ALTER COLUMN updated_by SET DEFAULT CURRENT_USER;
UPDATE iot_catalog.cat_case_properties SET created_at = coalesce(created_at, now()), created_by = coalesce(created_by, CURRENT_USER),
  updated_at = coalesce(updated_at, created_at, now()), updated_by = coalesce(updated_by, created_by, CURRENT_USER)
  WHERE created_at IS NULL OR created_by IS NULL OR updated_at IS NULL OR updated_by IS NULL;
ALTER TABLE iot_catalog.cat_cases ALTER COLUMN created_at SET DEFAULT now(), ALTER COLUMN created_by SET DEFAULT CURRENT_USER,
  ALTER COLUMN updated_at SET DEFAULT now(), ALTER COLUMN updated_by SET DEFAULT CURRENT_USER;
UPDATE iot_catalog.cat_cases SET created_at = coalesce(created_at, now()), created_by = coalesce(created_by, CURRENT_USER),
  updated_at = coalesce(updated_at, created_at, now()), updated_by = coalesce(updated_by, created_by, CURRENT_USER)
  WHERE created_at IS NULL OR created_by IS NULL OR updated_at IS NULL OR updated_by IS NULL;
ALTER TABLE iot_catalog.cat_categories ALTER COLUMN created_at SET DEFAULT now(), ALTER COLUMN created_by SET DEFAULT CURRENT_USER,
  ALTER COLUMN updated_at SET DEFAULT now(), ALTER COLUMN updated_by SET DEFAULT CURRENT_USER;
UPDATE iot_catalog.cat_categories SET created_at = coalesce(created_at, now()), created_by = coalesce(created_by, CURRENT_USER),
  updated_at = coalesce(updated_at, created_at, now()), updated_by = coalesce(updated_by, created_by, CURRENT_USER)
  WHERE created_at IS NULL OR created_by IS NULL OR updated_at IS NULL OR updated_by IS NULL;
ALTER TABLE iot_catalog.cat_connection_type_properties ALTER COLUMN created_at SET DEFAULT now(), ALTER COLUMN created_by SET DEFAULT CURRENT_USER,
  ALTER COLUMN updated_at SET DEFAULT now(), ALTER COLUMN updated_by SET DEFAULT CURRENT_USER;
UPDATE iot_catalog.cat_connection_type_properties SET created_at = coalesce(created_at, now()), created_by = coalesce(created_by, CURRENT_USER),
  updated_at = coalesce(updated_at, created_at, now()), updated_by = coalesce(updated_by, created_by, CURRENT_USER)
  WHERE created_at IS NULL OR created_by IS NULL OR updated_at IS NULL OR updated_by IS NULL;
ALTER TABLE iot_catalog.cat_connection_types ALTER COLUMN created_at SET DEFAULT now(), ALTER COLUMN created_by SET DEFAULT CURRENT_USER,
  ALTER COLUMN updated_at SET DEFAULT now(), ALTER COLUMN updated_by SET DEFAULT CURRENT_USER;
UPDATE iot_catalog.cat_connection_types SET created_at = coalesce(created_at, now()), created_by = coalesce(created_by, CURRENT_USER),
  updated_at = coalesce(updated_at, created_at, now()), updated_by = coalesce(updated_by, created_by, CURRENT_USER)
  WHERE created_at IS NULL OR created_by IS NULL OR updated_at IS NULL OR updated_by IS NULL;
ALTER TABLE iot_catalog.cat_device_model_action_codes ALTER COLUMN created_at SET DEFAULT now(), ALTER COLUMN created_by SET DEFAULT CURRENT_USER,
  ALTER COLUMN updated_at SET DEFAULT now(), ALTER COLUMN updated_by SET DEFAULT CURRENT_USER;
UPDATE iot_catalog.cat_device_model_action_codes SET created_at = coalesce(created_at, now()), created_by = coalesce(created_by, CURRENT_USER),
  updated_at = coalesce(updated_at, created_at, now()), updated_by = coalesce(updated_by, created_by, CURRENT_USER)
  WHERE created_at IS NULL OR created_by IS NULL OR updated_at IS NULL OR updated_by IS NULL;
ALTER TABLE iot_catalog.cat_device_model_capabilities ALTER COLUMN created_at SET DEFAULT now(), ALTER COLUMN created_by SET DEFAULT CURRENT_USER,
  ALTER COLUMN updated_at SET DEFAULT now(), ALTER COLUMN updated_by SET DEFAULT CURRENT_USER;
UPDATE iot_catalog.cat_device_model_capabilities SET created_at = coalesce(created_at, now()), created_by = coalesce(created_by, CURRENT_USER),
  updated_at = coalesce(updated_at, created_at, now()), updated_by = coalesce(updated_by, created_by, CURRENT_USER)
  WHERE created_at IS NULL OR created_by IS NULL OR updated_at IS NULL OR updated_by IS NULL;
ALTER TABLE iot_catalog.cat_device_model_capability_actions ALTER COLUMN created_at SET DEFAULT now(), ALTER COLUMN created_by SET DEFAULT CURRENT_USER,
  ALTER COLUMN updated_at SET DEFAULT now(), ALTER COLUMN updated_by SET DEFAULT CURRENT_USER;
UPDATE iot_catalog.cat_device_model_capability_actions SET created_at = coalesce(created_at, now()), created_by = coalesce(created_by, CURRENT_USER),
  updated_at = coalesce(updated_at, created_at, now()), updated_by = coalesce(updated_by, created_by, CURRENT_USER)
  WHERE created_at IS NULL OR created_by IS NULL OR updated_at IS NULL OR updated_by IS NULL;
ALTER TABLE iot_catalog.cat_device_model_capability_properties ALTER COLUMN created_at SET DEFAULT now(), ALTER COLUMN created_by SET DEFAULT CURRENT_USER,
  ALTER COLUMN updated_at SET DEFAULT now(), ALTER COLUMN updated_by SET DEFAULT CURRENT_USER;
UPDATE iot_catalog.cat_device_model_capability_properties SET created_at = coalesce(created_at, now()), created_by = coalesce(created_by, CURRENT_USER),
  updated_at = coalesce(updated_at, created_at, now()), updated_by = coalesce(updated_by, created_by, CURRENT_USER)
  WHERE created_at IS NULL OR created_by IS NULL OR updated_at IS NULL OR updated_by IS NULL;
ALTER TABLE iot_catalog.cat_device_model_connection_types ALTER COLUMN created_at SET DEFAULT now(), ALTER COLUMN created_by SET DEFAULT CURRENT_USER,
  ALTER COLUMN updated_at SET DEFAULT now(), ALTER COLUMN updated_by SET DEFAULT CURRENT_USER;
UPDATE iot_catalog.cat_device_model_connection_types SET created_at = coalesce(created_at, now()), created_by = coalesce(created_by, CURRENT_USER),
  updated_at = coalesce(updated_at, created_at, now()), updated_by = coalesce(updated_by, created_by, CURRENT_USER)
  WHERE created_at IS NULL OR created_by IS NULL OR updated_at IS NULL OR updated_by IS NULL;
ALTER TABLE iot_catalog.cat_device_model_disabled_controls ALTER COLUMN created_at SET DEFAULT now(), ALTER COLUMN created_by SET DEFAULT CURRENT_USER,
  ALTER COLUMN updated_at SET DEFAULT now(), ALTER COLUMN updated_by SET DEFAULT CURRENT_USER;
UPDATE iot_catalog.cat_device_model_disabled_controls SET created_at = coalesce(created_at, now()), created_by = coalesce(created_by, CURRENT_USER),
  updated_at = coalesce(updated_at, created_at, now()), updated_by = coalesce(updated_by, created_by, CURRENT_USER)
  WHERE created_at IS NULL OR created_by IS NULL OR updated_at IS NULL OR updated_by IS NULL;
ALTER TABLE iot_catalog.cat_device_model_link_requirements ALTER COLUMN created_at SET DEFAULT now(), ALTER COLUMN created_by SET DEFAULT CURRENT_USER,
  ALTER COLUMN updated_at SET DEFAULT now(), ALTER COLUMN updated_by SET DEFAULT CURRENT_USER;
UPDATE iot_catalog.cat_device_model_link_requirements SET created_at = coalesce(created_at, now()), created_by = coalesce(created_by, CURRENT_USER),
  updated_at = coalesce(updated_at, created_at, now()), updated_by = coalesce(updated_by, created_by, CURRENT_USER)
  WHERE created_at IS NULL OR created_by IS NULL OR updated_at IS NULL OR updated_by IS NULL;
ALTER TABLE iot_catalog.cat_device_model_prices ALTER COLUMN created_at SET DEFAULT now(), ALTER COLUMN created_by SET DEFAULT CURRENT_USER,
  ALTER COLUMN updated_at SET DEFAULT now(), ALTER COLUMN updated_by SET DEFAULT CURRENT_USER;
UPDATE iot_catalog.cat_device_model_prices SET created_at = coalesce(created_at, now()), created_by = coalesce(created_by, CURRENT_USER),
  updated_at = coalesce(updated_at, created_at, now()), updated_by = coalesce(updated_by, created_by, CURRENT_USER)
  WHERE created_at IS NULL OR created_by IS NULL OR updated_at IS NULL OR updated_by IS NULL;
ALTER TABLE iot_catalog.cat_device_model_virtuals ALTER COLUMN created_at SET DEFAULT now(), ALTER COLUMN created_by SET DEFAULT CURRENT_USER,
  ALTER COLUMN updated_at SET DEFAULT now(), ALTER COLUMN updated_by SET DEFAULT CURRENT_USER;
UPDATE iot_catalog.cat_device_model_virtuals SET created_at = coalesce(created_at, now()), created_by = coalesce(created_by, CURRENT_USER),
  updated_at = coalesce(updated_at, created_at, now()), updated_by = coalesce(updated_by, created_by, CURRENT_USER)
  WHERE created_at IS NULL OR created_by IS NULL OR updated_at IS NULL OR updated_by IS NULL;
ALTER TABLE iot_catalog.cat_device_models ALTER COLUMN created_at SET DEFAULT now(), ALTER COLUMN created_by SET DEFAULT CURRENT_USER,
  ALTER COLUMN updated_at SET DEFAULT now(), ALTER COLUMN updated_by SET DEFAULT CURRENT_USER;
UPDATE iot_catalog.cat_device_models SET created_at = coalesce(created_at, now()), created_by = coalesce(created_by, CURRENT_USER),
  updated_at = coalesce(updated_at, created_at, now()), updated_by = coalesce(updated_by, created_by, CURRENT_USER)
  WHERE created_at IS NULL OR created_by IS NULL OR updated_at IS NULL OR updated_by IS NULL;
ALTER TABLE iot_catalog.cat_device_recognition_context_modalities ALTER COLUMN created_at SET DEFAULT now(), ALTER COLUMN created_by SET DEFAULT CURRENT_USER,
  ALTER COLUMN updated_at SET DEFAULT now(), ALTER COLUMN updated_by SET DEFAULT CURRENT_USER;
UPDATE iot_catalog.cat_device_recognition_context_modalities SET created_at = coalesce(created_at, now()), created_by = coalesce(created_by, CURRENT_USER),
  updated_at = coalesce(updated_at, created_at, now()), updated_by = coalesce(updated_by, created_by, CURRENT_USER)
  WHERE created_at IS NULL OR created_by IS NULL OR updated_at IS NULL OR updated_by IS NULL;
ALTER TABLE iot_catalog.cat_device_recognition_context_values ALTER COLUMN created_at SET DEFAULT now(), ALTER COLUMN created_by SET DEFAULT CURRENT_USER,
  ALTER COLUMN updated_at SET DEFAULT now(), ALTER COLUMN updated_by SET DEFAULT CURRENT_USER;
UPDATE iot_catalog.cat_device_recognition_context_values SET created_at = coalesce(created_at, now()), created_by = coalesce(created_by, CURRENT_USER),
  updated_at = coalesce(updated_at, created_at, now()), updated_by = coalesce(updated_by, created_by, CURRENT_USER)
  WHERE created_at IS NULL OR created_by IS NULL OR updated_at IS NULL OR updated_by IS NULL;
ALTER TABLE iot_catalog.cat_device_recognition_contexts ALTER COLUMN created_at SET DEFAULT now(), ALTER COLUMN created_by SET DEFAULT CURRENT_USER,
  ALTER COLUMN updated_at SET DEFAULT now(), ALTER COLUMN updated_by SET DEFAULT CURRENT_USER;
UPDATE iot_catalog.cat_device_recognition_contexts SET created_at = coalesce(created_at, now()), created_by = coalesce(created_by, CURRENT_USER),
  updated_at = coalesce(updated_at, created_at, now()), updated_by = coalesce(updated_by, created_by, CURRENT_USER)
  WHERE created_at IS NULL OR created_by IS NULL OR updated_at IS NULL OR updated_by IS NULL;
ALTER TABLE iot_catalog.cat_device_types ALTER COLUMN created_at SET DEFAULT now(), ALTER COLUMN created_by SET DEFAULT CURRENT_USER,
  ALTER COLUMN updated_at SET DEFAULT now(), ALTER COLUMN updated_by SET DEFAULT CURRENT_USER;
UPDATE iot_catalog.cat_device_types SET created_at = coalesce(created_at, now()), created_by = coalesce(created_by, CURRENT_USER),
  updated_at = coalesce(updated_at, created_at, now()), updated_by = coalesce(updated_by, created_by, CURRENT_USER)
  WHERE created_at IS NULL OR created_by IS NULL OR updated_at IS NULL OR updated_by IS NULL;
ALTER TABLE iot_catalog.cat_file_categories ALTER COLUMN created_at SET DEFAULT now(), ALTER COLUMN created_by SET DEFAULT CURRENT_USER,
  ALTER COLUMN updated_at SET DEFAULT now(), ALTER COLUMN updated_by SET DEFAULT CURRENT_USER;
UPDATE iot_catalog.cat_file_categories SET created_at = coalesce(created_at, now()), created_by = coalesce(created_by, CURRENT_USER),
  updated_at = coalesce(updated_at, created_at, now()), updated_by = coalesce(updated_by, created_by, CURRENT_USER)
  WHERE created_at IS NULL OR created_by IS NULL OR updated_at IS NULL OR updated_by IS NULL;
ALTER TABLE iot_catalog.cat_files_detail_types ALTER COLUMN created_at SET DEFAULT now(), ALTER COLUMN created_by SET DEFAULT CURRENT_USER,
  ALTER COLUMN updated_at SET DEFAULT now(), ALTER COLUMN updated_by SET DEFAULT CURRENT_USER;
UPDATE iot_catalog.cat_files_detail_types SET created_at = coalesce(created_at, now()), created_by = coalesce(created_by, CURRENT_USER),
  updated_at = coalesce(updated_at, created_at, now()), updated_by = coalesce(updated_by, created_by, CURRENT_USER)
  WHERE created_at IS NULL OR created_by IS NULL OR updated_at IS NULL OR updated_by IS NULL;
ALTER TABLE iot_catalog.cat_floor_plan_fixture_catalog_entries ALTER COLUMN created_at SET DEFAULT now(), ALTER COLUMN created_by SET DEFAULT CURRENT_USER,
  ALTER COLUMN updated_at SET DEFAULT now(), ALTER COLUMN updated_by SET DEFAULT CURRENT_USER;
UPDATE iot_catalog.cat_floor_plan_fixture_catalog_entries SET created_at = coalesce(created_at, now()), created_by = coalesce(created_by, CURRENT_USER),
  updated_at = coalesce(updated_at, created_at, now()), updated_by = coalesce(updated_by, created_by, CURRENT_USER)
  WHERE created_at IS NULL OR created_by IS NULL OR updated_at IS NULL OR updated_by IS NULL;
ALTER TABLE iot_catalog.cat_location_template_properties ALTER COLUMN created_at SET DEFAULT now(), ALTER COLUMN created_by SET DEFAULT CURRENT_USER,
  ALTER COLUMN updated_at SET DEFAULT now(), ALTER COLUMN updated_by SET DEFAULT CURRENT_USER;
UPDATE iot_catalog.cat_location_template_properties SET created_at = coalesce(created_at, now()), created_by = coalesce(created_by, CURRENT_USER),
  updated_at = coalesce(updated_at, created_at, now()), updated_by = coalesce(updated_by, created_by, CURRENT_USER)
  WHERE created_at IS NULL OR created_by IS NULL OR updated_at IS NULL OR updated_by IS NULL;
ALTER TABLE iot_catalog.cat_location_templates ALTER COLUMN created_at SET DEFAULT now(), ALTER COLUMN created_by SET DEFAULT CURRENT_USER,
  ALTER COLUMN updated_at SET DEFAULT now(), ALTER COLUMN updated_by SET DEFAULT CURRENT_USER;
UPDATE iot_catalog.cat_location_templates SET created_at = coalesce(created_at, now()), created_by = coalesce(created_by, CURRENT_USER),
  updated_at = coalesce(updated_at, created_at, now()), updated_by = coalesce(updated_by, created_by, CURRENT_USER)
  WHERE created_at IS NULL OR created_by IS NULL OR updated_at IS NULL OR updated_by IS NULL;
ALTER TABLE iot_catalog.cat_location_types ALTER COLUMN created_at SET DEFAULT now(), ALTER COLUMN created_by SET DEFAULT CURRENT_USER,
  ALTER COLUMN updated_at SET DEFAULT now(), ALTER COLUMN updated_by SET DEFAULT CURRENT_USER;
UPDATE iot_catalog.cat_location_types SET created_at = coalesce(created_at, now()), created_by = coalesce(created_by, CURRENT_USER),
  updated_at = coalesce(updated_at, created_at, now()), updated_by = coalesce(updated_by, created_by, CURRENT_USER)
  WHERE created_at IS NULL OR created_by IS NULL OR updated_at IS NULL OR updated_by IS NULL;
ALTER TABLE iot_catalog.cat_magnitudes ALTER COLUMN created_at SET DEFAULT now(), ALTER COLUMN created_by SET DEFAULT CURRENT_USER,
  ALTER COLUMN updated_at SET DEFAULT now(), ALTER COLUMN updated_by SET DEFAULT CURRENT_USER;
UPDATE iot_catalog.cat_magnitudes SET created_at = coalesce(created_at, now()), created_by = coalesce(created_by, CURRENT_USER),
  updated_at = coalesce(updated_at, created_at, now()), updated_by = coalesce(updated_by, created_by, CURRENT_USER)
  WHERE created_at IS NULL OR created_by IS NULL OR updated_at IS NULL OR updated_by IS NULL;
ALTER TABLE iot_catalog.cat_mode_scenes ALTER COLUMN created_at SET DEFAULT now(), ALTER COLUMN created_by SET DEFAULT CURRENT_USER,
  ALTER COLUMN updated_at SET DEFAULT now(), ALTER COLUMN updated_by SET DEFAULT CURRENT_USER;
UPDATE iot_catalog.cat_mode_scenes SET created_at = coalesce(created_at, now()), created_by = coalesce(created_by, CURRENT_USER),
  updated_at = coalesce(updated_at, created_at, now()), updated_by = coalesce(updated_by, created_by, CURRENT_USER)
  WHERE created_at IS NULL OR created_by IS NULL OR updated_at IS NULL OR updated_by IS NULL;
ALTER TABLE iot_catalog.cat_modes ALTER COLUMN created_at SET DEFAULT now(), ALTER COLUMN created_by SET DEFAULT CURRENT_USER,
  ALTER COLUMN updated_at SET DEFAULT now(), ALTER COLUMN updated_by SET DEFAULT CURRENT_USER;
UPDATE iot_catalog.cat_modes SET created_at = coalesce(created_at, now()), created_by = coalesce(created_by, CURRENT_USER),
  updated_at = coalesce(updated_at, created_at, now()), updated_by = coalesce(updated_by, created_by, CURRENT_USER)
  WHERE created_at IS NULL OR created_by IS NULL OR updated_at IS NULL OR updated_by IS NULL;
ALTER TABLE iot_catalog.cat_notification_levels ALTER COLUMN created_at SET DEFAULT now(), ALTER COLUMN created_by SET DEFAULT CURRENT_USER,
  ALTER COLUMN updated_at SET DEFAULT now(), ALTER COLUMN updated_by SET DEFAULT CURRENT_USER;
UPDATE iot_catalog.cat_notification_levels SET created_at = coalesce(created_at, now()), created_by = coalesce(created_by, CURRENT_USER),
  updated_at = coalesce(updated_at, created_at, now()), updated_by = coalesce(updated_by, created_by, CURRENT_USER)
  WHERE created_at IS NULL OR created_by IS NULL OR updated_at IS NULL OR updated_by IS NULL;
ALTER TABLE iot_catalog.cat_presets ALTER COLUMN created_at SET DEFAULT now(), ALTER COLUMN created_by SET DEFAULT CURRENT_USER,
  ALTER COLUMN updated_at SET DEFAULT now(), ALTER COLUMN updated_by SET DEFAULT CURRENT_USER;
UPDATE iot_catalog.cat_presets SET created_at = coalesce(created_at, now()), created_by = coalesce(created_by, CURRENT_USER),
  updated_at = coalesce(updated_at, created_at, now()), updated_by = coalesce(updated_by, created_by, CURRENT_USER)
  WHERE created_at IS NULL OR created_by IS NULL OR updated_at IS NULL OR updated_by IS NULL;
ALTER TABLE iot_catalog.cat_properties ALTER COLUMN created_at SET DEFAULT now(), ALTER COLUMN created_by SET DEFAULT CURRENT_USER,
  ALTER COLUMN updated_at SET DEFAULT now(), ALTER COLUMN updated_by SET DEFAULT CURRENT_USER;
UPDATE iot_catalog.cat_properties SET created_at = coalesce(created_at, now()), created_by = coalesce(created_by, CURRENT_USER),
  updated_at = coalesce(updated_at, created_at, now()), updated_by = coalesce(updated_by, created_by, CURRENT_USER)
  WHERE created_at IS NULL OR created_by IS NULL OR updated_at IS NULL OR updated_by IS NULL;
ALTER TABLE iot_catalog.cat_property_aliases ALTER COLUMN created_at SET DEFAULT now(), ALTER COLUMN created_by SET DEFAULT CURRENT_USER,
  ALTER COLUMN updated_at SET DEFAULT now(), ALTER COLUMN updated_by SET DEFAULT CURRENT_USER;
UPDATE iot_catalog.cat_property_aliases SET created_at = coalesce(created_at, now()), created_by = coalesce(created_by, CURRENT_USER),
  updated_at = coalesce(updated_at, created_at, now()), updated_by = coalesce(updated_by, created_by, CURRENT_USER)
  WHERE created_at IS NULL OR created_by IS NULL OR updated_at IS NULL OR updated_by IS NULL;
ALTER TABLE iot_catalog.cat_property_enum_values ALTER COLUMN created_at SET DEFAULT now(), ALTER COLUMN created_by SET DEFAULT CURRENT_USER,
  ALTER COLUMN updated_at SET DEFAULT now(), ALTER COLUMN updated_by SET DEFAULT CURRENT_USER;
UPDATE iot_catalog.cat_property_enum_values SET created_at = coalesce(created_at, now()), created_by = coalesce(created_by, CURRENT_USER),
  updated_at = coalesce(updated_at, created_at, now()), updated_by = coalesce(updated_by, created_by, CURRENT_USER)
  WHERE created_at IS NULL OR created_by IS NULL OR updated_at IS NULL OR updated_by IS NULL;
ALTER TABLE iot_catalog.cat_property_notifications ALTER COLUMN created_at SET DEFAULT now(), ALTER COLUMN created_by SET DEFAULT CURRENT_USER,
  ALTER COLUMN updated_at SET DEFAULT now(), ALTER COLUMN updated_by SET DEFAULT CURRENT_USER;
UPDATE iot_catalog.cat_property_notifications SET created_at = coalesce(created_at, now()), created_by = coalesce(created_by, CURRENT_USER),
  updated_at = coalesce(updated_at, created_at, now()), updated_by = coalesce(updated_by, created_by, CURRENT_USER)
  WHERE created_at IS NULL OR created_by IS NULL OR updated_at IS NULL OR updated_by IS NULL;
ALTER TABLE iot_catalog.cat_property_rate_thresholds ALTER COLUMN created_at SET DEFAULT now(), ALTER COLUMN created_by SET DEFAULT CURRENT_USER,
  ALTER COLUMN updated_at SET DEFAULT now(), ALTER COLUMN updated_by SET DEFAULT CURRENT_USER;
UPDATE iot_catalog.cat_property_rate_thresholds SET created_at = coalesce(created_at, now()), created_by = coalesce(created_by, CURRENT_USER),
  updated_at = coalesce(updated_at, created_at, now()), updated_by = coalesce(updated_by, created_by, CURRENT_USER)
  WHERE created_at IS NULL OR created_by IS NULL OR updated_at IS NULL OR updated_by IS NULL;
ALTER TABLE iot_catalog.cat_property_threshold_bands ALTER COLUMN created_at SET DEFAULT now(), ALTER COLUMN created_by SET DEFAULT CURRENT_USER,
  ALTER COLUMN updated_at SET DEFAULT now(), ALTER COLUMN updated_by SET DEFAULT CURRENT_USER;
UPDATE iot_catalog.cat_property_threshold_bands SET created_at = coalesce(created_at, now()), created_by = coalesce(created_by, CURRENT_USER),
  updated_at = coalesce(updated_at, created_at, now()), updated_by = coalesce(updated_by, created_by, CURRENT_USER)
  WHERE created_at IS NULL OR created_by IS NULL OR updated_at IS NULL OR updated_by IS NULL;
ALTER TABLE iot_catalog.cat_scene_capabilities ALTER COLUMN created_at SET DEFAULT now(), ALTER COLUMN created_by SET DEFAULT CURRENT_USER,
  ALTER COLUMN updated_at SET DEFAULT now(), ALTER COLUMN updated_by SET DEFAULT CURRENT_USER;
UPDATE iot_catalog.cat_scene_capabilities SET created_at = coalesce(created_at, now()), created_by = coalesce(created_by, CURRENT_USER),
  updated_at = coalesce(updated_at, created_at, now()), updated_by = coalesce(updated_by, created_by, CURRENT_USER)
  WHERE created_at IS NULL OR created_by IS NULL OR updated_at IS NULL OR updated_by IS NULL;
ALTER TABLE iot_catalog.cat_scene_presets ALTER COLUMN created_at SET DEFAULT now(), ALTER COLUMN created_by SET DEFAULT CURRENT_USER,
  ALTER COLUMN updated_at SET DEFAULT now(), ALTER COLUMN updated_by SET DEFAULT CURRENT_USER;
UPDATE iot_catalog.cat_scene_presets SET created_at = coalesce(created_at, now()), created_by = coalesce(created_by, CURRENT_USER),
  updated_at = coalesce(updated_at, created_at, now()), updated_by = coalesce(updated_by, created_by, CURRENT_USER)
  WHERE created_at IS NULL OR created_by IS NULL OR updated_at IS NULL OR updated_by IS NULL;
ALTER TABLE iot_catalog.cat_scenes ALTER COLUMN created_at SET DEFAULT now(), ALTER COLUMN created_by SET DEFAULT CURRENT_USER,
  ALTER COLUMN updated_at SET DEFAULT now(), ALTER COLUMN updated_by SET DEFAULT CURRENT_USER;
UPDATE iot_catalog.cat_scenes SET created_at = coalesce(created_at, now()), created_by = coalesce(created_by, CURRENT_USER),
  updated_at = coalesce(updated_at, created_at, now()), updated_by = coalesce(updated_by, created_by, CURRENT_USER)
  WHERE created_at IS NULL OR created_by IS NULL OR updated_at IS NULL OR updated_by IS NULL;
ALTER TABLE iot_catalog.cat_service_manifests ALTER COLUMN created_at SET DEFAULT now(), ALTER COLUMN created_by SET DEFAULT CURRENT_USER,
  ALTER COLUMN updated_at SET DEFAULT now(), ALTER COLUMN updated_by SET DEFAULT CURRENT_USER;
UPDATE iot_catalog.cat_service_manifests SET created_at = coalesce(created_at, now()), created_by = coalesce(created_by, CURRENT_USER),
  updated_at = coalesce(updated_at, created_at, now()), updated_by = coalesce(updated_by, created_by, CURRENT_USER)
  WHERE created_at IS NULL OR created_by IS NULL OR updated_at IS NULL OR updated_by IS NULL;
ALTER TABLE iot_catalog.cat_subject_categories ALTER COLUMN created_at SET DEFAULT now(), ALTER COLUMN created_by SET DEFAULT CURRENT_USER,
  ALTER COLUMN updated_at SET DEFAULT now(), ALTER COLUMN updated_by SET DEFAULT CURRENT_USER;
UPDATE iot_catalog.cat_subject_categories SET created_at = coalesce(created_at, now()), created_by = coalesce(created_by, CURRENT_USER),
  updated_at = coalesce(updated_at, created_at, now()), updated_by = coalesce(updated_by, created_by, CURRENT_USER)
  WHERE created_at IS NULL OR created_by IS NULL OR updated_at IS NULL OR updated_by IS NULL;
ALTER TABLE iot_catalog.cat_subject_recognition_context_modalities ALTER COLUMN created_at SET DEFAULT now(), ALTER COLUMN created_by SET DEFAULT CURRENT_USER,
  ALTER COLUMN updated_at SET DEFAULT now(), ALTER COLUMN updated_by SET DEFAULT CURRENT_USER;
UPDATE iot_catalog.cat_subject_recognition_context_modalities SET created_at = coalesce(created_at, now()), created_by = coalesce(created_by, CURRENT_USER),
  updated_at = coalesce(updated_at, created_at, now()), updated_by = coalesce(updated_by, created_by, CURRENT_USER)
  WHERE created_at IS NULL OR created_by IS NULL OR updated_at IS NULL OR updated_by IS NULL;
ALTER TABLE iot_catalog.cat_subject_recognition_context_values ALTER COLUMN created_at SET DEFAULT now(), ALTER COLUMN created_by SET DEFAULT CURRENT_USER,
  ALTER COLUMN updated_at SET DEFAULT now(), ALTER COLUMN updated_by SET DEFAULT CURRENT_USER;
UPDATE iot_catalog.cat_subject_recognition_context_values SET created_at = coalesce(created_at, now()), created_by = coalesce(created_by, CURRENT_USER),
  updated_at = coalesce(updated_at, created_at, now()), updated_by = coalesce(updated_by, created_by, CURRENT_USER)
  WHERE created_at IS NULL OR created_by IS NULL OR updated_at IS NULL OR updated_by IS NULL;
ALTER TABLE iot_catalog.cat_subject_recognition_contexts ALTER COLUMN created_at SET DEFAULT now(), ALTER COLUMN created_by SET DEFAULT CURRENT_USER,
  ALTER COLUMN updated_at SET DEFAULT now(), ALTER COLUMN updated_by SET DEFAULT CURRENT_USER;
UPDATE iot_catalog.cat_subject_recognition_contexts SET created_at = coalesce(created_at, now()), created_by = coalesce(created_by, CURRENT_USER),
  updated_at = coalesce(updated_at, created_at, now()), updated_by = coalesce(updated_by, created_by, CURRENT_USER)
  WHERE created_at IS NULL OR created_by IS NULL OR updated_at IS NULL OR updated_by IS NULL;
ALTER TABLE iot_catalog.cat_subject_types ALTER COLUMN created_at SET DEFAULT now(), ALTER COLUMN created_by SET DEFAULT CURRENT_USER,
  ALTER COLUMN updated_at SET DEFAULT now(), ALTER COLUMN updated_by SET DEFAULT CURRENT_USER;
UPDATE iot_catalog.cat_subject_types SET created_at = coalesce(created_at, now()), created_by = coalesce(created_by, CURRENT_USER),
  updated_at = coalesce(updated_at, created_at, now()), updated_by = coalesce(updated_by, created_by, CURRENT_USER)
  WHERE created_at IS NULL OR created_by IS NULL OR updated_at IS NULL OR updated_by IS NULL;
ALTER TABLE iot_catalog.cat_threshold_states ALTER COLUMN created_at SET DEFAULT now(), ALTER COLUMN created_by SET DEFAULT CURRENT_USER,
  ALTER COLUMN updated_at SET DEFAULT now(), ALTER COLUMN updated_by SET DEFAULT CURRENT_USER;
UPDATE iot_catalog.cat_threshold_states SET created_at = coalesce(created_at, now()), created_by = coalesce(created_by, CURRENT_USER),
  updated_at = coalesce(updated_at, created_at, now()), updated_by = coalesce(updated_by, created_by, CURRENT_USER)
  WHERE created_at IS NULL OR created_by IS NULL OR updated_at IS NULL OR updated_by IS NULL;
ALTER TABLE iot_catalog.cat_thresholds ALTER COLUMN created_at SET DEFAULT now(), ALTER COLUMN created_by SET DEFAULT CURRENT_USER,
  ALTER COLUMN updated_at SET DEFAULT now(), ALTER COLUMN updated_by SET DEFAULT CURRENT_USER;
UPDATE iot_catalog.cat_thresholds SET created_at = coalesce(created_at, now()), created_by = coalesce(created_by, CURRENT_USER),
  updated_at = coalesce(updated_at, created_at, now()), updated_by = coalesce(updated_by, created_by, CURRENT_USER)
  WHERE created_at IS NULL OR created_by IS NULL OR updated_at IS NULL OR updated_by IS NULL;
ALTER TABLE iot_catalog.cat_undefined_properties ALTER COLUMN created_at SET DEFAULT now(), ALTER COLUMN created_by SET DEFAULT CURRENT_USER,
  ALTER COLUMN updated_at SET DEFAULT now(), ALTER COLUMN updated_by SET DEFAULT CURRENT_USER;
UPDATE iot_catalog.cat_undefined_properties SET created_at = coalesce(created_at, now()), created_by = coalesce(created_by, CURRENT_USER),
  updated_at = coalesce(updated_at, created_at, now()), updated_by = coalesce(updated_by, created_by, CURRENT_USER)
  WHERE created_at IS NULL OR created_by IS NULL OR updated_at IS NULL OR updated_by IS NULL;
ALTER TABLE iot_catalog.cat_unit_systems ALTER COLUMN created_at SET DEFAULT now(), ALTER COLUMN created_by SET DEFAULT CURRENT_USER,
  ALTER COLUMN updated_at SET DEFAULT now(), ALTER COLUMN updated_by SET DEFAULT CURRENT_USER;
UPDATE iot_catalog.cat_unit_systems SET created_at = coalesce(created_at, now()), created_by = coalesce(created_by, CURRENT_USER),
  updated_at = coalesce(updated_at, created_at, now()), updated_by = coalesce(updated_by, created_by, CURRENT_USER)
  WHERE created_at IS NULL OR created_by IS NULL OR updated_at IS NULL OR updated_by IS NULL;
ALTER TABLE iot_catalog.cat_unit_unit_systems ALTER COLUMN created_at SET DEFAULT now(), ALTER COLUMN created_by SET DEFAULT CURRENT_USER,
  ALTER COLUMN updated_at SET DEFAULT now(), ALTER COLUMN updated_by SET DEFAULT CURRENT_USER;
UPDATE iot_catalog.cat_unit_unit_systems SET created_at = coalesce(created_at, now()), created_by = coalesce(created_by, CURRENT_USER),
  updated_at = coalesce(updated_at, created_at, now()), updated_by = coalesce(updated_by, created_by, CURRENT_USER)
  WHERE created_at IS NULL OR created_by IS NULL OR updated_at IS NULL OR updated_by IS NULL;
ALTER TABLE iot_catalog.cat_units ALTER COLUMN created_at SET DEFAULT now(), ALTER COLUMN created_by SET DEFAULT CURRENT_USER,
  ALTER COLUMN updated_at SET DEFAULT now(), ALTER COLUMN updated_by SET DEFAULT CURRENT_USER;
UPDATE iot_catalog.cat_units SET created_at = coalesce(created_at, now()), created_by = coalesce(created_by, CURRENT_USER),
  updated_at = coalesce(updated_at, created_at, now()), updated_by = coalesce(updated_by, created_by, CURRENT_USER)
  WHERE created_at IS NULL OR created_by IS NULL OR updated_at IS NULL OR updated_by IS NULL;
ALTER TABLE iot_catalog.cat_zone_categories ALTER COLUMN created_at SET DEFAULT now(), ALTER COLUMN created_by SET DEFAULT CURRENT_USER,
  ALTER COLUMN updated_at SET DEFAULT now(), ALTER COLUMN updated_by SET DEFAULT CURRENT_USER;
UPDATE iot_catalog.cat_zone_categories SET created_at = coalesce(created_at, now()), created_by = coalesce(created_by, CURRENT_USER),
  updated_at = coalesce(updated_at, created_at, now()), updated_by = coalesce(updated_by, created_by, CURRENT_USER)
  WHERE created_at IS NULL OR created_by IS NULL OR updated_at IS NULL OR updated_by IS NULL;
ALTER TABLE iot_catalog.cat_zone_type_properties ALTER COLUMN created_at SET DEFAULT now(), ALTER COLUMN created_by SET DEFAULT CURRENT_USER,
  ALTER COLUMN updated_at SET DEFAULT now(), ALTER COLUMN updated_by SET DEFAULT CURRENT_USER;
UPDATE iot_catalog.cat_zone_type_properties SET created_at = coalesce(created_at, now()), created_by = coalesce(created_by, CURRENT_USER),
  updated_at = coalesce(updated_at, created_at, now()), updated_by = coalesce(updated_by, created_by, CURRENT_USER)
  WHERE created_at IS NULL OR created_by IS NULL OR updated_at IS NULL OR updated_by IS NULL;
ALTER TABLE iot_catalog.cat_zone_types ALTER COLUMN created_at SET DEFAULT now(), ALTER COLUMN created_by SET DEFAULT CURRENT_USER,
  ALTER COLUMN updated_at SET DEFAULT now(), ALTER COLUMN updated_by SET DEFAULT CURRENT_USER;
UPDATE iot_catalog.cat_zone_types SET created_at = coalesce(created_at, now()), created_by = coalesce(created_by, CURRENT_USER),
  updated_at = coalesce(updated_at, created_at, now()), updated_by = coalesce(updated_by, created_by, CURRENT_USER)
  WHERE created_at IS NULL OR created_by IS NULL OR updated_at IS NULL OR updated_by IS NULL;
SET ROLE customers;
ALTER TABLE crm.crm_companies ALTER COLUMN created_at SET DEFAULT now(), ALTER COLUMN created_by SET DEFAULT CURRENT_USER,
  ALTER COLUMN updated_at SET DEFAULT now(), ALTER COLUMN updated_by SET DEFAULT CURRENT_USER;
UPDATE crm.crm_companies SET created_at = coalesce(created_at, now()), created_by = coalesce(created_by, CURRENT_USER),
  updated_at = coalesce(updated_at, created_at, now()), updated_by = coalesce(updated_by, created_by, CURRENT_USER)
  WHERE created_at IS NULL OR created_by IS NULL OR updated_at IS NULL OR updated_by IS NULL;
ALTER TABLE crm.crm_company_branches ALTER COLUMN created_at SET DEFAULT now(), ALTER COLUMN created_by SET DEFAULT CURRENT_USER,
  ALTER COLUMN updated_at SET DEFAULT now(), ALTER COLUMN updated_by SET DEFAULT CURRENT_USER;
UPDATE crm.crm_company_branches SET created_at = coalesce(created_at, now()), created_by = coalesce(created_by, CURRENT_USER),
  updated_at = coalesce(updated_at, created_at, now()), updated_by = coalesce(updated_by, created_by, CURRENT_USER)
  WHERE created_at IS NULL OR created_by IS NULL OR updated_at IS NULL OR updated_by IS NULL;
ALTER TABLE crm.crm_company_brands ALTER COLUMN created_at SET DEFAULT now(), ALTER COLUMN created_by SET DEFAULT CURRENT_USER,
  ALTER COLUMN updated_at SET DEFAULT now(), ALTER COLUMN updated_by SET DEFAULT CURRENT_USER;
UPDATE crm.crm_company_brands SET created_at = coalesce(created_at, now()), created_by = coalesce(created_by, CURRENT_USER),
  updated_at = coalesce(updated_at, created_at, now()), updated_by = coalesce(updated_by, created_by, CURRENT_USER)
  WHERE created_at IS NULL OR created_by IS NULL OR updated_at IS NULL OR updated_by IS NULL;
ALTER TABLE crm.crm_company_documents ALTER COLUMN created_at SET DEFAULT now(), ALTER COLUMN created_by SET DEFAULT CURRENT_USER,
  ALTER COLUMN updated_at SET DEFAULT now(), ALTER COLUMN updated_by SET DEFAULT CURRENT_USER;
UPDATE crm.crm_company_documents SET created_at = coalesce(created_at, now()), created_by = coalesce(created_by, CURRENT_USER),
  updated_at = coalesce(updated_at, created_at, now()), updated_by = coalesce(updated_by, created_by, CURRENT_USER)
  WHERE created_at IS NULL OR created_by IS NULL OR updated_at IS NULL OR updated_by IS NULL;
ALTER TABLE crm.crm_company_identities ALTER COLUMN created_at SET DEFAULT now(), ALTER COLUMN created_by SET DEFAULT CURRENT_USER,
  ALTER COLUMN updated_at SET DEFAULT now(), ALTER COLUMN updated_by SET DEFAULT CURRENT_USER;
UPDATE crm.crm_company_identities SET created_at = coalesce(created_at, now()), created_by = coalesce(created_by, CURRENT_USER),
  updated_at = coalesce(updated_at, created_at, now()), updated_by = coalesce(updated_by, created_by, CURRENT_USER)
  WHERE created_at IS NULL OR created_by IS NULL OR updated_at IS NULL OR updated_by IS NULL;
ALTER TABLE crm.crm_company_partnerships ALTER COLUMN created_at SET DEFAULT now(), ALTER COLUMN created_by SET DEFAULT CURRENT_USER,
  ALTER COLUMN updated_at SET DEFAULT now(), ALTER COLUMN updated_by SET DEFAULT CURRENT_USER;
UPDATE crm.crm_company_partnerships SET created_at = coalesce(created_at, now()), created_by = coalesce(created_by, CURRENT_USER),
  updated_at = coalesce(updated_at, created_at, now()), updated_by = coalesce(updated_by, created_by, CURRENT_USER)
  WHERE created_at IS NULL OR created_by IS NULL OR updated_at IS NULL OR updated_by IS NULL;
ALTER TABLE crm.crm_company_prices ALTER COLUMN created_at SET DEFAULT now(), ALTER COLUMN created_by SET DEFAULT CURRENT_USER,
  ALTER COLUMN updated_at SET DEFAULT now(), ALTER COLUMN updated_by SET DEFAULT CURRENT_USER;
UPDATE crm.crm_company_prices SET created_at = coalesce(created_at, now()), created_by = coalesce(created_by, CURRENT_USER),
  updated_at = coalesce(updated_at, created_at, now()), updated_by = coalesce(updated_by, created_by, CURRENT_USER)
  WHERE created_at IS NULL OR created_by IS NULL OR updated_at IS NULL OR updated_by IS NULL;
ALTER TABLE crm.crm_company_qualifications ALTER COLUMN created_at SET DEFAULT now(), ALTER COLUMN created_by SET DEFAULT CURRENT_USER,
  ALTER COLUMN updated_at SET DEFAULT now(), ALTER COLUMN updated_by SET DEFAULT CURRENT_USER;
UPDATE crm.crm_company_qualifications SET created_at = coalesce(created_at, now()), created_by = coalesce(created_by, CURRENT_USER),
  updated_at = coalesce(updated_at, created_at, now()), updated_by = coalesce(updated_by, created_by, CURRENT_USER)
  WHERE created_at IS NULL OR created_by IS NULL OR updated_at IS NULL OR updated_by IS NULL;
ALTER TABLE crm.crm_company_works ALTER COLUMN created_at SET DEFAULT now(), ALTER COLUMN created_by SET DEFAULT CURRENT_USER,
  ALTER COLUMN updated_at SET DEFAULT now(), ALTER COLUMN updated_by SET DEFAULT CURRENT_USER;
UPDATE crm.crm_company_works SET created_at = coalesce(created_at, now()), created_by = coalesce(created_by, CURRENT_USER),
  updated_at = coalesce(updated_at, created_at, now()), updated_by = coalesce(updated_by, created_by, CURRENT_USER)
  WHERE created_at IS NULL OR created_by IS NULL OR updated_at IS NULL OR updated_by IS NULL;
ALTER TABLE crm.crm_contact_messages ALTER COLUMN created_at SET DEFAULT now(), ALTER COLUMN created_by SET DEFAULT CURRENT_USER,
  ALTER COLUMN updated_at SET DEFAULT now(), ALTER COLUMN updated_by SET DEFAULT CURRENT_USER;
UPDATE crm.crm_contact_messages SET created_at = coalesce(created_at, now()), created_by = coalesce(created_by, CURRENT_USER),
  updated_at = coalesce(updated_at, created_at, now()), updated_by = coalesce(updated_by, created_by, CURRENT_USER)
  WHERE created_at IS NULL OR created_by IS NULL OR updated_at IS NULL OR updated_by IS NULL;
ALTER TABLE crm.crm_country_document_types ALTER COLUMN created_at SET DEFAULT now(), ALTER COLUMN created_by SET DEFAULT CURRENT_USER,
  ALTER COLUMN updated_at SET DEFAULT now(), ALTER COLUMN updated_by SET DEFAULT CURRENT_USER;
UPDATE crm.crm_country_document_types SET created_at = coalesce(created_at, now()), created_by = coalesce(created_by, CURRENT_USER),
  updated_at = coalesce(updated_at, created_at, now()), updated_by = coalesce(updated_by, created_by, CURRENT_USER)
  WHERE created_at IS NULL OR created_by IS NULL OR updated_at IS NULL OR updated_by IS NULL;
ALTER TABLE crm.crm_country_qualification_implies ALTER COLUMN created_at SET DEFAULT now(), ALTER COLUMN created_by SET DEFAULT CURRENT_USER,
  ALTER COLUMN updated_at SET DEFAULT now(), ALTER COLUMN updated_by SET DEFAULT CURRENT_USER;
UPDATE crm.crm_country_qualification_implies SET created_at = coalesce(created_at, now()), created_by = coalesce(created_by, CURRENT_USER),
  updated_at = coalesce(updated_at, created_at, now()), updated_by = coalesce(updated_by, created_by, CURRENT_USER)
  WHERE created_at IS NULL OR created_by IS NULL OR updated_at IS NULL OR updated_by IS NULL;
ALTER TABLE crm.crm_country_qualifications ALTER COLUMN created_at SET DEFAULT now(), ALTER COLUMN created_by SET DEFAULT CURRENT_USER,
  ALTER COLUMN updated_at SET DEFAULT now(), ALTER COLUMN updated_by SET DEFAULT CURRENT_USER;
UPDATE crm.crm_country_qualifications SET created_at = coalesce(created_at, now()), created_by = coalesce(created_by, CURRENT_USER),
  updated_at = coalesce(updated_at, created_at, now()), updated_by = coalesce(updated_by, created_by, CURRENT_USER)
  WHERE created_at IS NULL OR created_by IS NULL OR updated_at IS NULL OR updated_by IS NULL;
ALTER TABLE crm.crm_country_work_requirements ALTER COLUMN created_at SET DEFAULT now(), ALTER COLUMN created_by SET DEFAULT CURRENT_USER,
  ALTER COLUMN updated_at SET DEFAULT now(), ALTER COLUMN updated_by SET DEFAULT CURRENT_USER;
UPDATE crm.crm_country_work_requirements SET created_at = coalesce(created_at, now()), created_by = coalesce(created_by, CURRENT_USER),
  updated_at = coalesce(updated_at, created_at, now()), updated_by = coalesce(updated_by, created_by, CURRENT_USER)
  WHERE created_at IS NULL OR created_by IS NULL OR updated_at IS NULL OR updated_by IS NULL;
ALTER TABLE crm.crm_country_works ALTER COLUMN created_at SET DEFAULT now(), ALTER COLUMN created_by SET DEFAULT CURRENT_USER,
  ALTER COLUMN updated_at SET DEFAULT now(), ALTER COLUMN updated_by SET DEFAULT CURRENT_USER;
UPDATE crm.crm_country_works SET created_at = coalesce(created_at, now()), created_by = coalesce(created_by, CURRENT_USER),
  updated_at = coalesce(updated_at, created_at, now()), updated_by = coalesce(updated_by, created_by, CURRENT_USER)
  WHERE created_at IS NULL OR created_by IS NULL OR updated_at IS NULL OR updated_by IS NULL;
ALTER TABLE crm.crm_customer_identities ALTER COLUMN created_at SET DEFAULT now(), ALTER COLUMN created_by SET DEFAULT CURRENT_USER,
  ALTER COLUMN updated_at SET DEFAULT now(), ALTER COLUMN updated_by SET DEFAULT CURRENT_USER;
UPDATE crm.crm_customer_identities SET created_at = coalesce(created_at, now()), created_by = coalesce(created_by, CURRENT_USER),
  updated_at = coalesce(updated_at, created_at, now()), updated_by = coalesce(updated_by, created_by, CURRENT_USER)
  WHERE created_at IS NULL OR created_by IS NULL OR updated_at IS NULL OR updated_by IS NULL;
ALTER TABLE crm.crm_customers ALTER COLUMN created_at SET DEFAULT now(), ALTER COLUMN created_by SET DEFAULT CURRENT_USER,
  ALTER COLUMN updated_at SET DEFAULT now(), ALTER COLUMN updated_by SET DEFAULT CURRENT_USER;
UPDATE crm.crm_customers SET created_at = coalesce(created_at, now()), created_by = coalesce(created_by, CURRENT_USER),
  updated_at = coalesce(updated_at, created_at, now()), updated_by = coalesce(updated_by, created_by, CURRENT_USER)
  WHERE created_at IS NULL OR created_by IS NULL OR updated_at IS NULL OR updated_by IS NULL;
ALTER TABLE crm.crm_invitations ALTER COLUMN created_at SET DEFAULT now(), ALTER COLUMN created_by SET DEFAULT CURRENT_USER,
  ALTER COLUMN updated_at SET DEFAULT now(), ALTER COLUMN updated_by SET DEFAULT CURRENT_USER;
UPDATE crm.crm_invitations SET created_at = coalesce(created_at, now()), created_by = coalesce(created_by, CURRENT_USER),
  updated_at = coalesce(updated_at, created_at, now()), updated_by = coalesce(updated_by, created_by, CURRENT_USER)
  WHERE created_at IS NULL OR created_by IS NULL OR updated_at IS NULL OR updated_by IS NULL;
ALTER TABLE crm.crm_locations ALTER COLUMN created_at SET DEFAULT now(), ALTER COLUMN created_by SET DEFAULT CURRENT_USER,
  ALTER COLUMN updated_at SET DEFAULT now(), ALTER COLUMN updated_by SET DEFAULT CURRENT_USER;
UPDATE crm.crm_locations SET created_at = coalesce(created_at, now()), created_by = coalesce(created_by, CURRENT_USER),
  updated_at = coalesce(updated_at, created_at, now()), updated_by = coalesce(updated_by, created_by, CURRENT_USER)
  WHERE created_at IS NULL OR created_by IS NULL OR updated_at IS NULL OR updated_by IS NULL;
ALTER TABLE crm.crm_partnership_works ALTER COLUMN created_at SET DEFAULT now(), ALTER COLUMN created_by SET DEFAULT CURRENT_USER,
  ALTER COLUMN updated_at SET DEFAULT now(), ALTER COLUMN updated_by SET DEFAULT CURRENT_USER;
UPDATE crm.crm_partnership_works SET created_at = coalesce(created_at, now()), created_by = coalesce(created_by, CURRENT_USER),
  updated_at = coalesce(updated_at, created_at, now()), updated_by = coalesce(updated_by, created_by, CURRENT_USER)
  WHERE created_at IS NULL OR created_by IS NULL OR updated_at IS NULL OR updated_by IS NULL;
ALTER TABLE crm.crm_works ALTER COLUMN created_at SET DEFAULT now(), ALTER COLUMN created_by SET DEFAULT CURRENT_USER,
  ALTER COLUMN updated_at SET DEFAULT now(), ALTER COLUMN updated_by SET DEFAULT CURRENT_USER;
UPDATE crm.crm_works SET created_at = coalesce(created_at, now()), created_by = coalesce(created_by, CURRENT_USER),
  updated_at = coalesce(updated_at, created_at, now()), updated_by = coalesce(updated_by, created_by, CURRENT_USER)
  WHERE created_at IS NULL OR created_by IS NULL OR updated_at IS NULL OR updated_by IS NULL;
ALTER TABLE iam.iam_cloud_role_screens ALTER COLUMN created_at SET DEFAULT now(), ALTER COLUMN created_by SET DEFAULT CURRENT_USER,
  ALTER COLUMN updated_at SET DEFAULT now(), ALTER COLUMN updated_by SET DEFAULT CURRENT_USER;
UPDATE iam.iam_cloud_role_screens SET created_at = coalesce(created_at, now()), created_by = coalesce(created_by, CURRENT_USER),
  updated_at = coalesce(updated_at, created_at, now()), updated_by = coalesce(updated_by, created_by, CURRENT_USER)
  WHERE created_at IS NULL OR created_by IS NULL OR updated_at IS NULL OR updated_by IS NULL;
ALTER TABLE iam.iam_cloud_roles ALTER COLUMN created_at SET DEFAULT now(), ALTER COLUMN created_by SET DEFAULT CURRENT_USER,
  ALTER COLUMN updated_at SET DEFAULT now(), ALTER COLUMN updated_by SET DEFAULT CURRENT_USER;
UPDATE iam.iam_cloud_roles SET created_at = coalesce(created_at, now()), created_by = coalesce(created_by, CURRENT_USER),
  updated_at = coalesce(updated_at, created_at, now()), updated_by = coalesce(updated_by, created_by, CURRENT_USER)
  WHERE created_at IS NULL OR created_by IS NULL OR updated_at IS NULL OR updated_by IS NULL;
ALTER TABLE iam.iam_identities ALTER COLUMN created_at SET DEFAULT now(), ALTER COLUMN created_by SET DEFAULT CURRENT_USER,
  ALTER COLUMN updated_at SET DEFAULT now(), ALTER COLUMN updated_by SET DEFAULT CURRENT_USER;
UPDATE iam.iam_identities SET created_at = coalesce(created_at, now()), created_by = coalesce(created_by, CURRENT_USER),
  updated_at = coalesce(updated_at, created_at, now()), updated_by = coalesce(updated_by, created_by, CURRENT_USER)
  WHERE created_at IS NULL OR created_by IS NULL OR updated_at IS NULL OR updated_by IS NULL;
ALTER TABLE iam.iam_phone_verifications ALTER COLUMN created_at SET DEFAULT now(), ALTER COLUMN created_by SET DEFAULT CURRENT_USER,
  ALTER COLUMN updated_at SET DEFAULT now(), ALTER COLUMN updated_by SET DEFAULT CURRENT_USER;
UPDATE iam.iam_phone_verifications SET created_at = coalesce(created_at, now()), created_by = coalesce(created_by, CURRENT_USER),
  updated_at = coalesce(updated_at, created_at, now()), updated_by = coalesce(updated_by, created_by, CURRENT_USER)
  WHERE created_at IS NULL OR created_by IS NULL OR updated_at IS NULL OR updated_by IS NULL;
ALTER TABLE sales.sal_country_tax_rates ALTER COLUMN created_at SET DEFAULT now(), ALTER COLUMN created_by SET DEFAULT CURRENT_USER,
  ALTER COLUMN updated_at SET DEFAULT now(), ALTER COLUMN updated_by SET DEFAULT CURRENT_USER;
UPDATE sales.sal_country_tax_rates SET created_at = coalesce(created_at, now()), created_by = coalesce(created_by, CURRENT_USER),
  updated_at = coalesce(updated_at, created_at, now()), updated_by = coalesce(updated_by, created_by, CURRENT_USER)
  WHERE created_at IS NULL OR created_by IS NULL OR updated_at IS NULL OR updated_by IS NULL;
ALTER TABLE sales.sal_installation_events ALTER COLUMN created_at SET DEFAULT now(), ALTER COLUMN created_by SET DEFAULT CURRENT_USER,
  ALTER COLUMN updated_at SET DEFAULT now(), ALTER COLUMN updated_by SET DEFAULT CURRENT_USER;
UPDATE sales.sal_installation_events SET created_at = coalesce(created_at, now()), created_by = coalesce(created_by, CURRENT_USER),
  updated_at = coalesce(updated_at, created_at, now()), updated_by = coalesce(updated_by, created_by, CURRENT_USER)
  WHERE created_at IS NULL OR created_by IS NULL OR updated_at IS NULL OR updated_by IS NULL;
ALTER TABLE sales.sal_installation_files ALTER COLUMN created_at SET DEFAULT now(), ALTER COLUMN created_by SET DEFAULT CURRENT_USER,
  ALTER COLUMN updated_at SET DEFAULT now(), ALTER COLUMN updated_by SET DEFAULT CURRENT_USER;
UPDATE sales.sal_installation_files SET created_at = coalesce(created_at, now()), created_by = coalesce(created_by, CURRENT_USER),
  updated_at = coalesce(updated_at, created_at, now()), updated_by = coalesce(updated_by, created_by, CURRENT_USER)
  WHERE created_at IS NULL OR created_by IS NULL OR updated_at IS NULL OR updated_by IS NULL;
ALTER TABLE sales.sal_installation_works ALTER COLUMN created_at SET DEFAULT now(), ALTER COLUMN created_by SET DEFAULT CURRENT_USER,
  ALTER COLUMN updated_at SET DEFAULT now(), ALTER COLUMN updated_by SET DEFAULT CURRENT_USER;
UPDATE sales.sal_installation_works SET created_at = coalesce(created_at, now()), created_by = coalesce(created_by, CURRENT_USER),
  updated_at = coalesce(updated_at, created_at, now()), updated_by = coalesce(updated_by, created_by, CURRENT_USER)
  WHERE created_at IS NULL OR created_by IS NULL OR updated_at IS NULL OR updated_by IS NULL;
ALTER TABLE sales.sal_installations ALTER COLUMN created_at SET DEFAULT now(), ALTER COLUMN created_by SET DEFAULT CURRENT_USER,
  ALTER COLUMN updated_at SET DEFAULT now(), ALTER COLUMN updated_by SET DEFAULT CURRENT_USER;
UPDATE sales.sal_installations SET created_at = coalesce(created_at, now()), created_by = coalesce(created_by, CURRENT_USER),
  updated_at = coalesce(updated_at, created_at, now()), updated_by = coalesce(updated_by, created_by, CURRENT_USER)
  WHERE created_at IS NULL OR created_by IS NULL OR updated_at IS NULL OR updated_by IS NULL;
SET ROLE perception;
ALTER TABLE perception.per_gallery_vectors ALTER COLUMN created_at SET DEFAULT now(), ALTER COLUMN created_by SET DEFAULT CURRENT_USER,
  ALTER COLUMN updated_at SET DEFAULT now(), ALTER COLUMN updated_by SET DEFAULT CURRENT_USER;
UPDATE perception.per_gallery_vectors SET created_at = coalesce(created_at, now()), created_by = coalesce(created_by, CURRENT_USER),
  updated_at = coalesce(updated_at, created_at, now()), updated_by = coalesce(updated_by, created_by, CURRENT_USER)
  WHERE created_at IS NULL OR created_by IS NULL OR updated_at IS NULL OR updated_by IS NULL;
ALTER TABLE perception.per_profiles ALTER COLUMN created_at SET DEFAULT now(), ALTER COLUMN created_by SET DEFAULT CURRENT_USER,
  ALTER COLUMN updated_at SET DEFAULT now(), ALTER COLUMN updated_by SET DEFAULT CURRENT_USER;
UPDATE perception.per_profiles SET created_at = coalesce(created_at, now()), created_by = coalesce(created_by, CURRENT_USER),
  updated_at = coalesce(updated_at, created_at, now()), updated_by = coalesce(updated_by, created_by, CURRENT_USER)
  WHERE created_at IS NULL OR created_by IS NULL OR updated_at IS NULL OR updated_by IS NULL;
ALTER TABLE perception.per_recognition_vectors ALTER COLUMN created_at SET DEFAULT now(), ALTER COLUMN created_by SET DEFAULT CURRENT_USER,
  ALTER COLUMN updated_at SET DEFAULT now(), ALTER COLUMN updated_by SET DEFAULT CURRENT_USER;
UPDATE perception.per_recognition_vectors SET created_at = coalesce(created_at, now()), created_by = coalesce(created_by, CURRENT_USER),
  updated_at = coalesce(updated_at, created_at, now()), updated_by = coalesce(updated_by, created_by, CURRENT_USER)
  WHERE created_at IS NULL OR created_by IS NULL OR updated_at IS NULL OR updated_by IS NULL;
ALTER TABLE perception.per_scan_jobs ALTER COLUMN created_at SET DEFAULT now(), ALTER COLUMN created_by SET DEFAULT CURRENT_USER,
  ALTER COLUMN updated_at SET DEFAULT now(), ALTER COLUMN updated_by SET DEFAULT CURRENT_USER;
UPDATE perception.per_scan_jobs SET created_at = coalesce(created_at, now()), created_by = coalesce(created_by, CURRENT_USER),
  updated_at = coalesce(updated_at, created_at, now()), updated_by = coalesce(updated_by, created_by, CURRENT_USER)
  WHERE created_at IS NULL OR created_by IS NULL OR updated_at IS NULL OR updated_by IS NULL;
SET ROLE location;
ALTER TABLE iot_location.loc_area_files ALTER COLUMN created_at SET DEFAULT now(), ALTER COLUMN created_by SET DEFAULT CURRENT_USER,
  ALTER COLUMN updated_at SET DEFAULT now(), ALTER COLUMN updated_by SET DEFAULT CURRENT_USER;
UPDATE iot_location.loc_area_files SET created_at = coalesce(created_at, now()), created_by = coalesce(created_by, CURRENT_USER),
  updated_at = coalesce(updated_at, created_at, now()), updated_by = coalesce(updated_by, created_by, CURRENT_USER)
  WHERE created_at IS NULL OR created_by IS NULL OR updated_at IS NULL OR updated_by IS NULL;
ALTER TABLE iot_location.loc_area_objects ALTER COLUMN created_at SET DEFAULT now(), ALTER COLUMN created_by SET DEFAULT CURRENT_USER,
  ALTER COLUMN updated_at SET DEFAULT now(), ALTER COLUMN updated_by SET DEFAULT CURRENT_USER;
UPDATE iot_location.loc_area_objects SET created_at = coalesce(created_at, now()), created_by = coalesce(created_by, CURRENT_USER),
  updated_at = coalesce(updated_at, created_at, now()), updated_by = coalesce(updated_by, created_by, CURRENT_USER)
  WHERE created_at IS NULL OR created_by IS NULL OR updated_at IS NULL OR updated_by IS NULL;
ALTER TABLE iot_location.loc_area_scan_passes ALTER COLUMN created_at SET DEFAULT now(), ALTER COLUMN created_by SET DEFAULT CURRENT_USER,
  ALTER COLUMN updated_at SET DEFAULT now(), ALTER COLUMN updated_by SET DEFAULT CURRENT_USER;
UPDATE iot_location.loc_area_scan_passes SET created_at = coalesce(created_at, now()), created_by = coalesce(created_by, CURRENT_USER),
  updated_at = coalesce(updated_at, created_at, now()), updated_by = coalesce(updated_by, created_by, CURRENT_USER)
  WHERE created_at IS NULL OR created_by IS NULL OR updated_at IS NULL OR updated_by IS NULL;
ALTER TABLE iot_location.loc_area_scans ALTER COLUMN created_at SET DEFAULT now(), ALTER COLUMN created_by SET DEFAULT CURRENT_USER,
  ALTER COLUMN updated_at SET DEFAULT now(), ALTER COLUMN updated_by SET DEFAULT CURRENT_USER;
UPDATE iot_location.loc_area_scans SET created_at = coalesce(created_at, now()), created_by = coalesce(created_by, CURRENT_USER),
  updated_at = coalesce(updated_at, created_at, now()), updated_by = coalesce(updated_by, created_by, CURRENT_USER)
  WHERE created_at IS NULL OR created_by IS NULL OR updated_at IS NULL OR updated_by IS NULL;
ALTER TABLE iot_location.loc_areas ALTER COLUMN created_at SET DEFAULT now(), ALTER COLUMN created_by SET DEFAULT CURRENT_USER,
  ALTER COLUMN updated_at SET DEFAULT now(), ALTER COLUMN updated_by SET DEFAULT CURRENT_USER;
UPDATE iot_location.loc_areas SET created_at = coalesce(created_at, now()), created_by = coalesce(created_by, CURRENT_USER),
  updated_at = coalesce(updated_at, created_at, now()), updated_by = coalesce(updated_by, created_by, CURRENT_USER)
  WHERE created_at IS NULL OR created_by IS NULL OR updated_at IS NULL OR updated_by IS NULL;
ALTER TABLE iot_location.loc_biometric_samples ALTER COLUMN created_at SET DEFAULT now(), ALTER COLUMN created_by SET DEFAULT CURRENT_USER,
  ALTER COLUMN updated_at SET DEFAULT now(), ALTER COLUMN updated_by SET DEFAULT CURRENT_USER;
UPDATE iot_location.loc_biometric_samples SET created_at = coalesce(created_at, now()), created_by = coalesce(created_by, CURRENT_USER),
  updated_at = coalesce(updated_at, created_at, now()), updated_by = coalesce(updated_by, created_by, CURRENT_USER)
  WHERE created_at IS NULL OR created_by IS NULL OR updated_at IS NULL OR updated_by IS NULL;
ALTER TABLE iot_location.loc_catalog_copies ALTER COLUMN created_at SET DEFAULT now(), ALTER COLUMN created_by SET DEFAULT CURRENT_USER,
  ALTER COLUMN updated_at SET DEFAULT now(), ALTER COLUMN updated_by SET DEFAULT CURRENT_USER;
UPDATE iot_location.loc_catalog_copies SET created_at = coalesce(created_at, now()), created_by = coalesce(created_by, CURRENT_USER),
  updated_at = coalesce(updated_at, created_at, now()), updated_by = coalesce(updated_by, created_by, CURRENT_USER)
  WHERE created_at IS NULL OR created_by IS NULL OR updated_at IS NULL OR updated_by IS NULL;
ALTER TABLE iot_location.loc_catalog_copy_kinds ALTER COLUMN created_at SET DEFAULT now(), ALTER COLUMN created_by SET DEFAULT CURRENT_USER,
  ALTER COLUMN updated_at SET DEFAULT now(), ALTER COLUMN updated_by SET DEFAULT CURRENT_USER;
UPDATE iot_location.loc_catalog_copy_kinds SET created_at = coalesce(created_at, now()), created_by = coalesce(created_by, CURRENT_USER),
  updated_at = coalesce(updated_at, created_at, now()), updated_by = coalesce(updated_by, created_by, CURRENT_USER)
  WHERE created_at IS NULL OR created_by IS NULL OR updated_at IS NULL OR updated_by IS NULL;
ALTER TABLE iot_location.loc_configuration_changes ALTER COLUMN created_at SET DEFAULT now(), ALTER COLUMN created_by SET DEFAULT CURRENT_USER,
  ALTER COLUMN updated_at SET DEFAULT now(), ALTER COLUMN updated_by SET DEFAULT CURRENT_USER;
UPDATE iot_location.loc_configuration_changes SET created_at = coalesce(created_at, now()), created_by = coalesce(created_by, CURRENT_USER),
  updated_at = coalesce(updated_at, created_at, now()), updated_by = coalesce(updated_by, created_by, CURRENT_USER)
  WHERE created_at IS NULL OR created_by IS NULL OR updated_at IS NULL OR updated_by IS NULL;
ALTER TABLE iot_location.loc_configurations ALTER COLUMN created_at SET DEFAULT now(), ALTER COLUMN created_by SET DEFAULT CURRENT_USER,
  ALTER COLUMN updated_at SET DEFAULT now(), ALTER COLUMN updated_by SET DEFAULT CURRENT_USER;
UPDATE iot_location.loc_configurations SET created_at = coalesce(created_at, now()), created_by = coalesce(created_by, CURRENT_USER),
  updated_at = coalesce(updated_at, created_at, now()), updated_by = coalesce(updated_by, created_by, CURRENT_USER)
  WHERE created_at IS NULL OR created_by IS NULL OR updated_at IS NULL OR updated_by IS NULL;
ALTER TABLE iot_location.loc_detection_events ALTER COLUMN created_at SET DEFAULT now(), ALTER COLUMN created_by SET DEFAULT CURRENT_USER,
  ALTER COLUMN updated_at SET DEFAULT now(), ALTER COLUMN updated_by SET DEFAULT CURRENT_USER;
UPDATE iot_location.loc_detection_events SET created_at = coalesce(created_at, now()), created_by = coalesce(created_by, CURRENT_USER),
  updated_at = coalesce(updated_at, created_at, now()), updated_by = coalesce(updated_by, created_by, CURRENT_USER)
  WHERE created_at IS NULL OR created_by IS NULL OR updated_at IS NULL OR updated_by IS NULL;
ALTER TABLE iot_location.loc_device_connections ADD COLUMN IF NOT EXISTS created_at timestamptz(3) DEFAULT now(),
  ADD COLUMN IF NOT EXISTS created_by varchar(128) DEFAULT CURRENT_USER,
  ADD COLUMN IF NOT EXISTS updated_at timestamptz(3) DEFAULT now(),
  ADD COLUMN IF NOT EXISTS updated_by varchar(128) DEFAULT CURRENT_USER;
ALTER TABLE iot_location.loc_device_diagram_layouts ALTER COLUMN created_at SET DEFAULT now(), ALTER COLUMN created_by SET DEFAULT CURRENT_USER,
  ALTER COLUMN updated_at SET DEFAULT now(), ALTER COLUMN updated_by SET DEFAULT CURRENT_USER;
UPDATE iot_location.loc_device_diagram_layouts SET created_at = coalesce(created_at, now()), created_by = coalesce(created_by, CURRENT_USER),
  updated_at = coalesce(updated_at, created_at, now()), updated_by = coalesce(updated_by, created_by, CURRENT_USER)
  WHERE created_at IS NULL OR created_by IS NULL OR updated_at IS NULL OR updated_by IS NULL;
ALTER TABLE iot_location.loc_device_files ALTER COLUMN created_at SET DEFAULT now(), ALTER COLUMN created_by SET DEFAULT CURRENT_USER,
  ALTER COLUMN updated_at SET DEFAULT now(), ALTER COLUMN updated_by SET DEFAULT CURRENT_USER;
UPDATE iot_location.loc_device_files SET created_at = coalesce(created_at, now()), created_by = coalesce(created_by, CURRENT_USER),
  updated_at = coalesce(updated_at, created_at, now()), updated_by = coalesce(updated_by, created_by, CURRENT_USER)
  WHERE created_at IS NULL OR created_by IS NULL OR updated_at IS NULL OR updated_by IS NULL;
ALTER TABLE iot_location.loc_device_links ADD COLUMN IF NOT EXISTS created_at timestamptz(3) DEFAULT now(),
  ADD COLUMN IF NOT EXISTS created_by varchar(128) DEFAULT CURRENT_USER,
  ADD COLUMN IF NOT EXISTS updated_at timestamptz(3) DEFAULT now(),
  ADD COLUMN IF NOT EXISTS updated_by varchar(128) DEFAULT CURRENT_USER;
ALTER TABLE iot_location.loc_device_state_samples ALTER COLUMN created_at SET DEFAULT now(), ALTER COLUMN created_by SET DEFAULT CURRENT_USER,
  ALTER COLUMN updated_at SET DEFAULT now(), ALTER COLUMN updated_by SET DEFAULT CURRENT_USER;
UPDATE iot_location.loc_device_state_samples SET created_at = coalesce(created_at, now()), created_by = coalesce(created_by, CURRENT_USER),
  updated_at = coalesce(updated_at, created_at, now()), updated_by = coalesce(updated_by, created_by, CURRENT_USER)
  WHERE created_at IS NULL OR created_by IS NULL OR updated_at IS NULL OR updated_by IS NULL;
ALTER TABLE iot_location.loc_devices ALTER COLUMN created_at SET DEFAULT now(), ALTER COLUMN created_by SET DEFAULT CURRENT_USER,
  ALTER COLUMN updated_at SET DEFAULT now(), ALTER COLUMN updated_by SET DEFAULT CURRENT_USER;
UPDATE iot_location.loc_devices SET created_at = coalesce(created_at, now()), created_by = coalesce(created_by, CURRENT_USER),
  updated_at = coalesce(updated_at, created_at, now()), updated_by = coalesce(updated_by, created_by, CURRENT_USER)
  WHERE created_at IS NULL OR created_by IS NULL OR updated_at IS NULL OR updated_by IS NULL;
ALTER TABLE iot_location.loc_edge_hub_configurations ALTER COLUMN created_at SET DEFAULT now(), ALTER COLUMN created_by SET DEFAULT CURRENT_USER,
  ALTER COLUMN updated_at SET DEFAULT now(), ALTER COLUMN updated_by SET DEFAULT CURRENT_USER;
UPDATE iot_location.loc_edge_hub_configurations SET created_at = coalesce(created_at, now()), created_by = coalesce(created_by, CURRENT_USER),
  updated_at = coalesce(updated_at, created_at, now()), updated_by = coalesce(updated_by, created_by, CURRENT_USER)
  WHERE created_at IS NULL OR created_by IS NULL OR updated_at IS NULL OR updated_by IS NULL;
ALTER TABLE iot_location.loc_file_analyses ALTER COLUMN created_at SET DEFAULT now(), ALTER COLUMN created_by SET DEFAULT CURRENT_USER,
  ALTER COLUMN updated_at SET DEFAULT now(), ALTER COLUMN updated_by SET DEFAULT CURRENT_USER;
UPDATE iot_location.loc_file_analyses SET created_at = coalesce(created_at, now()), created_by = coalesce(created_by, CURRENT_USER),
  updated_at = coalesce(updated_at, created_at, now()), updated_by = coalesce(updated_by, created_by, CURRENT_USER)
  WHERE created_at IS NULL OR created_by IS NULL OR updated_at IS NULL OR updated_by IS NULL;
ALTER TABLE iot_location.loc_file_details ALTER COLUMN created_at SET DEFAULT now(), ALTER COLUMN created_by SET DEFAULT CURRENT_USER,
  ALTER COLUMN updated_at SET DEFAULT now(), ALTER COLUMN updated_by SET DEFAULT CURRENT_USER;
UPDATE iot_location.loc_file_details SET created_at = coalesce(created_at, now()), created_by = coalesce(created_by, CURRENT_USER),
  updated_at = coalesce(updated_at, created_at, now()), updated_by = coalesce(updated_by, created_by, CURRENT_USER)
  WHERE created_at IS NULL OR created_by IS NULL OR updated_at IS NULL OR updated_by IS NULL;
ALTER TABLE iot_location.loc_file_history ALTER COLUMN created_at SET DEFAULT now(), ALTER COLUMN created_by SET DEFAULT CURRENT_USER,
  ALTER COLUMN updated_at SET DEFAULT now(), ALTER COLUMN updated_by SET DEFAULT CURRENT_USER;
UPDATE iot_location.loc_file_history SET created_at = coalesce(created_at, now()), created_by = coalesce(created_by, CURRENT_USER),
  updated_at = coalesce(updated_at, created_at, now()), updated_by = coalesce(updated_by, created_by, CURRENT_USER)
  WHERE created_at IS NULL OR created_by IS NULL OR updated_at IS NULL OR updated_by IS NULL;
ALTER TABLE iot_location.loc_file_links ALTER COLUMN created_at SET DEFAULT now(), ALTER COLUMN created_by SET DEFAULT CURRENT_USER,
  ALTER COLUMN updated_at SET DEFAULT now(), ALTER COLUMN updated_by SET DEFAULT CURRENT_USER;
UPDATE iot_location.loc_file_links SET created_at = coalesce(created_at, now()), created_by = coalesce(created_by, CURRENT_USER),
  updated_at = coalesce(updated_at, created_at, now()), updated_by = coalesce(updated_by, created_by, CURRENT_USER)
  WHERE created_at IS NULL OR created_by IS NULL OR updated_at IS NULL OR updated_by IS NULL;
ALTER TABLE iot_location.loc_files ALTER COLUMN created_at SET DEFAULT now(), ALTER COLUMN created_by SET DEFAULT CURRENT_USER,
  ALTER COLUMN updated_at SET DEFAULT now(), ALTER COLUMN updated_by SET DEFAULT CURRENT_USER;
UPDATE iot_location.loc_files SET created_at = coalesce(created_at, now()), created_by = coalesce(created_by, CURRENT_USER),
  updated_at = coalesce(updated_at, created_at, now()), updated_by = coalesce(updated_by, created_by, CURRENT_USER)
  WHERE created_at IS NULL OR created_by IS NULL OR updated_at IS NULL OR updated_by IS NULL;
ALTER TABLE iot_location.loc_floor_plan_area_shapes ALTER COLUMN created_at SET DEFAULT now(), ALTER COLUMN created_by SET DEFAULT CURRENT_USER,
  ALTER COLUMN updated_at SET DEFAULT now(), ALTER COLUMN updated_by SET DEFAULT CURRENT_USER;
UPDATE iot_location.loc_floor_plan_area_shapes SET created_at = coalesce(created_at, now()), created_by = coalesce(created_by, CURRENT_USER),
  updated_at = coalesce(updated_at, created_at, now()), updated_by = coalesce(updated_by, created_by, CURRENT_USER)
  WHERE created_at IS NULL OR created_by IS NULL OR updated_at IS NULL OR updated_by IS NULL;
ALTER TABLE iot_location.loc_floor_plan_nodes ALTER COLUMN created_at SET DEFAULT now(), ALTER COLUMN created_by SET DEFAULT CURRENT_USER,
  ALTER COLUMN updated_at SET DEFAULT now(), ALTER COLUMN updated_by SET DEFAULT CURRENT_USER;
UPDATE iot_location.loc_floor_plan_nodes SET created_at = coalesce(created_at, now()), created_by = coalesce(created_by, CURRENT_USER),
  updated_at = coalesce(updated_at, created_at, now()), updated_by = coalesce(updated_by, created_by, CURRENT_USER)
  WHERE created_at IS NULL OR created_by IS NULL OR updated_at IS NULL OR updated_by IS NULL;
ALTER TABLE iot_location.loc_floor_plan_versions ALTER COLUMN created_at SET DEFAULT now(), ALTER COLUMN created_by SET DEFAULT CURRENT_USER,
  ALTER COLUMN updated_at SET DEFAULT now(), ALTER COLUMN updated_by SET DEFAULT CURRENT_USER;
UPDATE iot_location.loc_floor_plan_versions SET created_at = coalesce(created_at, now()), created_by = coalesce(created_by, CURRENT_USER),
  updated_at = coalesce(updated_at, created_at, now()), updated_by = coalesce(updated_by, created_by, CURRENT_USER)
  WHERE created_at IS NULL OR created_by IS NULL OR updated_at IS NULL OR updated_by IS NULL;
ALTER TABLE iot_location.loc_floor_plan_vertices ALTER COLUMN created_at SET DEFAULT now(), ALTER COLUMN created_by SET DEFAULT CURRENT_USER,
  ALTER COLUMN updated_at SET DEFAULT now(), ALTER COLUMN updated_by SET DEFAULT CURRENT_USER;
UPDATE iot_location.loc_floor_plan_vertices SET created_at = coalesce(created_at, now()), created_by = coalesce(created_by, CURRENT_USER),
  updated_at = coalesce(updated_at, created_at, now()), updated_by = coalesce(updated_by, created_by, CURRENT_USER)
  WHERE created_at IS NULL OR created_by IS NULL OR updated_at IS NULL OR updated_by IS NULL;
ALTER TABLE iot_location.loc_floor_plan_walls ALTER COLUMN created_at SET DEFAULT now(), ALTER COLUMN created_by SET DEFAULT CURRENT_USER,
  ALTER COLUMN updated_at SET DEFAULT now(), ALTER COLUMN updated_by SET DEFAULT CURRENT_USER;
UPDATE iot_location.loc_floor_plan_walls SET created_at = coalesce(created_at, now()), created_by = coalesce(created_by, CURRENT_USER),
  updated_at = coalesce(updated_at, created_at, now()), updated_by = coalesce(updated_by, created_by, CURRENT_USER)
  WHERE created_at IS NULL OR created_by IS NULL OR updated_at IS NULL OR updated_by IS NULL;
ALTER TABLE iot_location.loc_floor_plans ALTER COLUMN created_at SET DEFAULT now(), ALTER COLUMN created_by SET DEFAULT CURRENT_USER,
  ALTER COLUMN updated_at SET DEFAULT now(), ALTER COLUMN updated_by SET DEFAULT CURRENT_USER;
UPDATE iot_location.loc_floor_plans SET created_at = coalesce(created_at, now()), created_by = coalesce(created_by, CURRENT_USER),
  updated_at = coalesce(updated_at, created_at, now()), updated_by = coalesce(updated_by, created_by, CURRENT_USER)
  WHERE created_at IS NULL OR created_by IS NULL OR updated_at IS NULL OR updated_by IS NULL;
ALTER TABLE iot_location.loc_integration_categories ALTER COLUMN created_at SET DEFAULT now(), ALTER COLUMN created_by SET DEFAULT CURRENT_USER,
  ALTER COLUMN updated_at SET DEFAULT now(), ALTER COLUMN updated_by SET DEFAULT CURRENT_USER;
UPDATE iot_location.loc_integration_categories SET created_at = coalesce(created_at, now()), created_by = coalesce(created_by, CURRENT_USER),
  updated_at = coalesce(updated_at, created_at, now()), updated_by = coalesce(updated_by, created_by, CURRENT_USER)
  WHERE created_at IS NULL OR created_by IS NULL OR updated_at IS NULL OR updated_by IS NULL;
ALTER TABLE iot_location.loc_integration_tasks ADD COLUMN IF NOT EXISTS created_at timestamptz(3) DEFAULT now(),
  ADD COLUMN IF NOT EXISTS created_by varchar(128) DEFAULT CURRENT_USER,
  ADD COLUMN IF NOT EXISTS updated_at timestamptz(3) DEFAULT now(),
  ADD COLUMN IF NOT EXISTS updated_by varchar(128) DEFAULT CURRENT_USER;
ALTER TABLE iot_location.loc_integrations ALTER COLUMN created_at SET DEFAULT now(), ALTER COLUMN created_by SET DEFAULT CURRENT_USER,
  ALTER COLUMN updated_at SET DEFAULT now(), ALTER COLUMN updated_by SET DEFAULT CURRENT_USER;
UPDATE iot_location.loc_integrations SET created_at = coalesce(created_at, now()), created_by = coalesce(created_by, CURRENT_USER),
  updated_at = coalesce(updated_at, created_at, now()), updated_by = coalesce(updated_by, created_by, CURRENT_USER)
  WHERE created_at IS NULL OR created_by IS NULL OR updated_at IS NULL OR updated_by IS NULL;
ALTER TABLE iot_location.loc_notifications ALTER COLUMN created_at SET DEFAULT now(), ALTER COLUMN created_by SET DEFAULT CURRENT_USER,
  ALTER COLUMN updated_at SET DEFAULT now(), ALTER COLUMN updated_by SET DEFAULT CURRENT_USER;
UPDATE iot_location.loc_notifications SET created_at = coalesce(created_at, now()), created_by = coalesce(created_by, CURRENT_USER),
  updated_at = coalesce(updated_at, created_at, now()), updated_by = coalesce(updated_by, created_by, CURRENT_USER)
  WHERE created_at IS NULL OR created_by IS NULL OR updated_at IS NULL OR updated_by IS NULL;
ALTER TABLE iot_location.loc_parameter_categories ALTER COLUMN created_at SET DEFAULT now(), ALTER COLUMN created_by SET DEFAULT CURRENT_USER,
  ALTER COLUMN updated_at SET DEFAULT now(), ALTER COLUMN updated_by SET DEFAULT CURRENT_USER;
UPDATE iot_location.loc_parameter_categories SET created_at = coalesce(created_at, now()), created_by = coalesce(created_by, CURRENT_USER),
  updated_at = coalesce(updated_at, created_at, now()), updated_by = coalesce(updated_by, created_by, CURRENT_USER)
  WHERE created_at IS NULL OR created_by IS NULL OR updated_at IS NULL OR updated_by IS NULL;
ALTER TABLE iot_location.loc_parameters ALTER COLUMN created_at SET DEFAULT now(), ALTER COLUMN created_by SET DEFAULT CURRENT_USER,
  ALTER COLUMN updated_at SET DEFAULT now(), ALTER COLUMN updated_by SET DEFAULT CURRENT_USER;
UPDATE iot_location.loc_parameters SET created_at = coalesce(created_at, now()), created_by = coalesce(created_by, CURRENT_USER),
  updated_at = coalesce(updated_at, created_at, now()), updated_by = coalesce(updated_by, created_by, CURRENT_USER)
  WHERE created_at IS NULL OR created_by IS NULL OR updated_at IS NULL OR updated_by IS NULL;
ALTER TABLE iot_location.loc_plan_imports ALTER COLUMN created_at SET DEFAULT now(), ALTER COLUMN created_by SET DEFAULT CURRENT_USER,
  ALTER COLUMN updated_at SET DEFAULT now(), ALTER COLUMN updated_by SET DEFAULT CURRENT_USER;
UPDATE iot_location.loc_plan_imports SET created_at = coalesce(created_at, now()), created_by = coalesce(created_by, CURRENT_USER),
  updated_at = coalesce(updated_at, created_at, now()), updated_by = coalesce(updated_by, created_by, CURRENT_USER)
  WHERE created_at IS NULL OR created_by IS NULL OR updated_at IS NULL OR updated_by IS NULL;
ALTER TABLE iot_location.loc_provider_records ALTER COLUMN created_at SET DEFAULT now(), ALTER COLUMN created_by SET DEFAULT CURRENT_USER,
  ALTER COLUMN updated_at SET DEFAULT now(), ALTER COLUMN updated_by SET DEFAULT CURRENT_USER;
UPDATE iot_location.loc_provider_records SET created_at = coalesce(created_at, now()), created_by = coalesce(created_by, CURRENT_USER),
  updated_at = coalesce(updated_at, created_at, now()), updated_by = coalesce(updated_by, created_by, CURRENT_USER)
  WHERE created_at IS NULL OR created_by IS NULL OR updated_at IS NULL OR updated_by IS NULL;
ALTER TABLE iot_location.loc_scheduled_task_categories ALTER COLUMN created_at SET DEFAULT now(), ALTER COLUMN created_by SET DEFAULT CURRENT_USER,
  ALTER COLUMN updated_at SET DEFAULT now(), ALTER COLUMN updated_by SET DEFAULT CURRENT_USER;
UPDATE iot_location.loc_scheduled_task_categories SET created_at = coalesce(created_at, now()), created_by = coalesce(created_by, CURRENT_USER),
  updated_at = coalesce(updated_at, created_at, now()), updated_by = coalesce(updated_by, created_by, CURRENT_USER)
  WHERE created_at IS NULL OR created_by IS NULL OR updated_at IS NULL OR updated_by IS NULL;
ALTER TABLE iot_location.loc_scheduled_tasks ALTER COLUMN created_at SET DEFAULT now(), ALTER COLUMN created_by SET DEFAULT CURRENT_USER,
  ALTER COLUMN updated_at SET DEFAULT now(), ALTER COLUMN updated_by SET DEFAULT CURRENT_USER;
UPDATE iot_location.loc_scheduled_tasks SET created_at = coalesce(created_at, now()), created_by = coalesce(created_by, CURRENT_USER),
  updated_at = coalesce(updated_at, created_at, now()), updated_by = coalesce(updated_by, created_by, CURRENT_USER)
  WHERE created_at IS NULL OR created_by IS NULL OR updated_at IS NULL OR updated_by IS NULL;
ALTER TABLE iot_location.loc_screen_settings ALTER COLUMN created_at SET DEFAULT now(), ALTER COLUMN created_by SET DEFAULT CURRENT_USER,
  ALTER COLUMN updated_at SET DEFAULT now(), ALTER COLUMN updated_by SET DEFAULT CURRENT_USER;
UPDATE iot_location.loc_screen_settings SET created_at = coalesce(created_at, now()), created_by = coalesce(created_by, CURRENT_USER),
  updated_at = coalesce(updated_at, created_at, now()), updated_by = coalesce(updated_by, created_by, CURRENT_USER)
  WHERE created_at IS NULL OR created_by IS NULL OR updated_at IS NULL OR updated_by IS NULL;
ALTER TABLE iot_location.loc_sequences ALTER COLUMN created_at SET DEFAULT now(), ALTER COLUMN created_by SET DEFAULT CURRENT_USER,
  ALTER COLUMN updated_at SET DEFAULT now(), ALTER COLUMN updated_by SET DEFAULT CURRENT_USER;
UPDATE iot_location.loc_sequences SET created_at = coalesce(created_at, now()), created_by = coalesce(created_by, CURRENT_USER),
  updated_at = coalesce(updated_at, created_at, now()), updated_by = coalesce(updated_by, created_by, CURRENT_USER)
  WHERE created_at IS NULL OR created_by IS NULL OR updated_at IS NULL OR updated_by IS NULL;
ALTER TABLE iot_location.loc_settings ALTER COLUMN created_at SET DEFAULT now(), ALTER COLUMN created_by SET DEFAULT CURRENT_USER,
  ALTER COLUMN updated_at SET DEFAULT now(), ALTER COLUMN updated_by SET DEFAULT CURRENT_USER;
UPDATE iot_location.loc_settings SET created_at = coalesce(created_at, now()), created_by = coalesce(created_by, CURRENT_USER),
  updated_at = coalesce(updated_at, created_at, now()), updated_by = coalesce(updated_by, created_by, CURRENT_USER)
  WHERE created_at IS NULL OR created_by IS NULL OR updated_at IS NULL OR updated_by IS NULL;
ALTER TABLE iot_location.loc_subject_files ALTER COLUMN created_at SET DEFAULT now(), ALTER COLUMN created_by SET DEFAULT CURRENT_USER,
  ALTER COLUMN updated_at SET DEFAULT now(), ALTER COLUMN updated_by SET DEFAULT CURRENT_USER;
UPDATE iot_location.loc_subject_files SET created_at = coalesce(created_at, now()), created_by = coalesce(created_by, CURRENT_USER),
  updated_at = coalesce(updated_at, created_at, now()), updated_by = coalesce(updated_by, created_by, CURRENT_USER)
  WHERE created_at IS NULL OR created_by IS NULL OR updated_at IS NULL OR updated_by IS NULL;
ALTER TABLE iot_location.loc_subjects ALTER COLUMN created_at SET DEFAULT now(), ALTER COLUMN created_by SET DEFAULT CURRENT_USER,
  ALTER COLUMN updated_at SET DEFAULT now(), ALTER COLUMN updated_by SET DEFAULT CURRENT_USER;
UPDATE iot_location.loc_subjects SET created_at = coalesce(created_at, now()), created_by = coalesce(created_by, CURRENT_USER),
  updated_at = coalesce(updated_at, created_at, now()), updated_by = coalesce(updated_by, created_by, CURRENT_USER)
  WHERE created_at IS NULL OR created_by IS NULL OR updated_at IS NULL OR updated_by IS NULL;
ALTER TABLE iot_location.loc_task_steps ALTER COLUMN created_at SET DEFAULT now(), ALTER COLUMN created_by SET DEFAULT CURRENT_USER,
  ALTER COLUMN updated_at SET DEFAULT now(), ALTER COLUMN updated_by SET DEFAULT CURRENT_USER;
UPDATE iot_location.loc_task_steps SET created_at = coalesce(created_at, now()), created_by = coalesce(created_by, CURRENT_USER),
  updated_at = coalesce(updated_at, created_at, now()), updated_by = coalesce(updated_by, created_by, CURRENT_USER)
  WHERE created_at IS NULL OR created_by IS NULL OR updated_at IS NULL OR updated_by IS NULL;
ALTER TABLE iot_location.loc_tasks ALTER COLUMN created_at SET DEFAULT now(), ALTER COLUMN created_by SET DEFAULT CURRENT_USER,
  ALTER COLUMN updated_at SET DEFAULT now(), ALTER COLUMN updated_by SET DEFAULT CURRENT_USER;
UPDATE iot_location.loc_tasks SET created_at = coalesce(created_at, now()), created_by = coalesce(created_by, CURRENT_USER),
  updated_at = coalesce(updated_at, created_at, now()), updated_by = coalesce(updated_by, created_by, CURRENT_USER)
  WHERE created_at IS NULL OR created_by IS NULL OR updated_at IS NULL OR updated_by IS NULL;
ALTER TABLE iot_location.loc_wifi_credentials ALTER COLUMN created_at SET DEFAULT now(), ALTER COLUMN created_by SET DEFAULT CURRENT_USER,
  ALTER COLUMN updated_at SET DEFAULT now(), ALTER COLUMN updated_by SET DEFAULT CURRENT_USER;
UPDATE iot_location.loc_wifi_credentials SET created_at = coalesce(created_at, now()), created_by = coalesce(created_by, CURRENT_USER),
  updated_at = coalesce(updated_at, created_at, now()), updated_by = coalesce(updated_by, created_by, CURRENT_USER)
  WHERE created_at IS NULL OR created_by IS NULL OR updated_at IS NULL OR updated_by IS NULL;
ALTER TABLE iot_location.loc_zones ALTER COLUMN created_at SET DEFAULT now(), ALTER COLUMN created_by SET DEFAULT CURRENT_USER,
  ALTER COLUMN updated_at SET DEFAULT now(), ALTER COLUMN updated_by SET DEFAULT CURRENT_USER;
UPDATE iot_location.loc_zones SET created_at = coalesce(created_at, now()), created_by = coalesce(created_by, CURRENT_USER),
  updated_at = coalesce(updated_at, created_at, now()), updated_by = coalesce(updated_by, created_by, CURRENT_USER)
  WHERE created_at IS NULL OR created_by IS NULL OR updated_at IS NULL OR updated_by IS NULL;
UPDATE iot_location.loc_subjects SET identity_id = NULL WHERE identity_id = '';
ALTER TABLE iot_location.loc_subjects ALTER COLUMN identity_id TYPE uuid USING identity_id::uuid;
RESET ROLE;
COMMIT;
