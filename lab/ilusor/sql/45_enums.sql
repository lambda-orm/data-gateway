-- The enums of the model (domain.enums): every list of fewer than 20 values of a property is an enum, and its
-- column says its values with a CHECK. The '' that meant "none" become null, and the columns that had no CHECK get
-- one with the values of their enum (the others already said them). Quotes.status is in FerretDB: no CHECK. Once;
-- it fails if it was already run (the CHECKs are there).
BEGIN;
SET ROLE catalog;
UPDATE iot_catalog.cat_device_models SET source = NULL WHERE source = '';
ALTER TABLE iot_catalog.cat_capability_property_rate_thresholds ADD CONSTRAINT cat_ck_capability_prop_rate_thresholds_period_unit
  CHECK (period_unit IN ('seconds','minutes','hours'));
ALTER TABLE iot_catalog.cat_device_model_capability_property_rate_thresholds ADD CONSTRAINT cat_ck_device_model_cap_prop_rate_thresholds_period_unit
  CHECK (period_unit IN ('seconds','minutes','hours'));
ALTER TABLE iot_catalog.cat_location_template_property_rate_thresholds ADD CONSTRAINT cat_ck_location_template_prop_rate_thresholds_period_unit
  CHECK (period_unit IN ('seconds','minutes','hours'));
ALTER TABLE iot_catalog.cat_property_rate_thresholds ADD CONSTRAINT cat_ck_property_rate_thresholds_period_unit
  CHECK (period_unit IN ('seconds','minutes','hours'));
ALTER TABLE iot_catalog.cat_zone_type_property_rate_thresholds ADD CONSTRAINT cat_ck_zone_type_prop_rate_thresholds_period_unit
  CHECK (period_unit IN ('seconds','minutes','hours'));
ALTER TABLE iot_catalog.cat_area_type_capability_properties ADD CONSTRAINT cat_ck_area_type_cap_props_reading_frequency_unit
  CHECK (reading_frequency_unit IN ('seconds','minutes','hours'));
ALTER TABLE iot_catalog.cat_device_models ADD CONSTRAINT cat_ck_device_models_source
  CHECK (source IN ('catalog','learned','custom'));
ALTER TABLE iot_catalog.cat_device_recognition_context_modalities ADD CONSTRAINT cat_ck_device_recognition_ctx_modalities_modality
  CHECK (modality IN ('image','audio'));
ALTER TABLE iot_catalog.cat_subject_recognition_context_modalities ADD CONSTRAINT cat_ck_subject_recognition_ctx_modalities_modality
  CHECK (modality IN ('face','voice','appearance'));
SET ROLE customers;
UPDATE sales.sal_installation_events SET from_status = NULL WHERE from_status = '';
UPDATE sales.sal_installation_events SET to_status = NULL WHERE to_status = '';
ALTER TABLE sales.sal_country_tax_rates ADD CONSTRAINT sal_ck_country_tax_rates_kind
  CHECK (kind IN ('vat','surcharge','withholding'));
ALTER TABLE sales.sal_country_tax_rates ADD CONSTRAINT sal_ck_country_tax_rates_applies_to
  CHECK (applies_to IN ('all','goods','services'));
ALTER TABLE sales.sal_installation_events ADD CONSTRAINT sal_ck_installation_events_from_status
  CHECK (from_status IN ('requested','assigned','inProgress','suspended','finished','closed','cancelled'));
ALTER TABLE sales.sal_installation_events ADD CONSTRAINT sal_ck_installation_events_to_status
  CHECK (to_status IN ('requested','assigned','inProgress','suspended','finished','closed','cancelled'));
SET ROLE location;
ALTER TABLE iot_location.loc_area_objects ADD CONSTRAINT loc_ck_area_objects_source
  CHECK (source IN ('scan','photo'));
ALTER TABLE iot_location.loc_area_scan_passes ADD CONSTRAINT loc_ck_area_scan_passes_kind
  CHECK (kind IN ('initial','complete'));
ALTER TABLE iot_location.loc_area_scans ADD CONSTRAINT loc_ck_area_scans_source
  CHECK (source IN ('photos','import'));
ALTER TABLE iot_location.loc_device_links ADD CONSTRAINT loc_ck_device_links_modality
  CHECK (modality IN ('image','audio'));
ALTER TABLE iot_location.loc_notifications ADD CONSTRAINT loc_ck_notifications_source
  CHECK (source IN ('task','device'));
RESET ROLE;
COMMIT;
