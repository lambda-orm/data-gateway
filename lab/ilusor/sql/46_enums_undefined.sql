-- An enum has the value undefined, and a property of an enum is never null: what had no value (null) is
-- 'undefined', the default of the column, which is NOT NULL; its CHECK is rewritten with the values of its enum, undefined
-- among them. Installations.status_before_suspension keeps its own subset. Quotes.status is in FerretDB (no nulls, no
-- CHECK). Needs sql/43_value_type.sql and sql/45_enums.sql. Once; it fails if it was already run.
BEGIN;
SET ROLE catalog;
-- AreaTypeCapabilities.distribution (Distribution)
ALTER TABLE iot_catalog.cat_area_type_capabilities DROP CONSTRAINT cat_ck_area_type_capabilities_distribution;
UPDATE iot_catalog.cat_area_type_capabilities SET distribution = 'undefined' WHERE distribution IS NULL;
ALTER TABLE iot_catalog.cat_area_type_capabilities ALTER COLUMN distribution SET DEFAULT 'undefined', ALTER COLUMN distribution SET NOT NULL;
ALTER TABLE iot_catalog.cat_area_type_capabilities ADD CONSTRAINT cat_ck_area_type_capabilities_distribution
  CHECK (distribution IN ('undefined','all','first','failover','oneByOne'));
-- AreaTypeCapabilityProperties.valueType (ValueType)
ALTER TABLE iot_catalog.cat_area_type_capability_properties DROP CONSTRAINT cat_ck_area_type_capability_properties_value_type;
UPDATE iot_catalog.cat_area_type_capability_properties SET value_type = 'undefined' WHERE value_type IS NULL;
ALTER TABLE iot_catalog.cat_area_type_capability_properties ALTER COLUMN value_type SET DEFAULT 'undefined', ALTER COLUMN value_type SET NOT NULL;
ALTER TABLE iot_catalog.cat_area_type_capability_properties ADD CONSTRAINT cat_ck_area_type_capability_properties_value_type
  CHECK (value_type IN ('undefined','boolean','number','string','enum','trigger'));
-- AreaTypeCapabilityProperties.readingFrequencyUnit (TimeUnit)
ALTER TABLE iot_catalog.cat_area_type_capability_properties DROP CONSTRAINT cat_ck_area_type_cap_props_reading_frequency_unit;
UPDATE iot_catalog.cat_area_type_capability_properties SET reading_frequency_unit = 'undefined' WHERE reading_frequency_unit IS NULL;
ALTER TABLE iot_catalog.cat_area_type_capability_properties ALTER COLUMN reading_frequency_unit SET DEFAULT 'undefined', ALTER COLUMN reading_frequency_unit SET NOT NULL;
ALTER TABLE iot_catalog.cat_area_type_capability_properties ADD CONSTRAINT cat_ck_area_type_capability_properties_reading_frequency_unit
  CHECK (reading_frequency_unit IN ('undefined','seconds','minutes','hours'));
-- AreaTypeCapabilityProperties.aggregation (Aggregation)
ALTER TABLE iot_catalog.cat_area_type_capability_properties DROP CONSTRAINT cat_ck_area_type_capability_properties_aggregation;
UPDATE iot_catalog.cat_area_type_capability_properties SET aggregation = 'undefined' WHERE aggregation IS NULL;
ALTER TABLE iot_catalog.cat_area_type_capability_properties ALTER COLUMN aggregation SET DEFAULT 'undefined', ALTER COLUMN aggregation SET NOT NULL;
ALTER TABLE iot_catalog.cat_area_type_capability_properties ADD CONSTRAINT cat_ck_area_type_capability_properties_aggregation
  CHECK (aggregation IN ('undefined','media','last','and','or','sum','min','max','median'));
-- CapabilityActions.resultType (ActionResultType)
ALTER TABLE iot_catalog.cat_capability_actions DROP CONSTRAINT cat_ck_capability_actions_result_type;
UPDATE iot_catalog.cat_capability_actions SET result_type = 'undefined' WHERE result_type IS NULL;
ALTER TABLE iot_catalog.cat_capability_actions ALTER COLUMN result_type SET DEFAULT 'undefined', ALTER COLUMN result_type SET NOT NULL;
ALTER TABLE iot_catalog.cat_capability_actions ADD CONSTRAINT cat_ck_capability_actions_result_type
  CHECK (result_type IN ('undefined','none','file','value'));
-- CapabilityActions.resultValueType (ValueType)
ALTER TABLE iot_catalog.cat_capability_actions DROP CONSTRAINT cat_ck_capability_actions_result_value_type;
UPDATE iot_catalog.cat_capability_actions SET result_value_type = 'undefined' WHERE result_value_type IS NULL;
ALTER TABLE iot_catalog.cat_capability_actions ALTER COLUMN result_value_type SET DEFAULT 'undefined', ALTER COLUMN result_value_type SET NOT NULL;
ALTER TABLE iot_catalog.cat_capability_actions ADD CONSTRAINT cat_ck_capability_actions_result_value_type
  CHECK (result_value_type IN ('undefined','boolean','number','string','enum','trigger'));
-- CapabilityActions.distribution (Distribution)
ALTER TABLE iot_catalog.cat_capability_actions DROP CONSTRAINT cat_ck_capability_actions_distribution;
UPDATE iot_catalog.cat_capability_actions SET distribution = 'undefined' WHERE distribution IS NULL;
ALTER TABLE iot_catalog.cat_capability_actions ALTER COLUMN distribution SET DEFAULT 'undefined', ALTER COLUMN distribution SET NOT NULL;
ALTER TABLE iot_catalog.cat_capability_actions ADD CONSTRAINT cat_ck_capability_actions_distribution
  CHECK (distribution IN ('undefined','all','first','failover','oneByOne'));
-- CapabilityControls.access (Access)
ALTER TABLE iot_catalog.cat_capability_controls DROP CONSTRAINT cat_ck_capability_controls_access;
UPDATE iot_catalog.cat_capability_controls SET access = 'undefined' WHERE access IS NULL;
ALTER TABLE iot_catalog.cat_capability_controls ALTER COLUMN access SET DEFAULT 'undefined', ALTER COLUMN access SET NOT NULL;
ALTER TABLE iot_catalog.cat_capability_controls ADD CONSTRAINT cat_ck_capability_controls_access
  CHECK (access IN ('undefined','read','write','readWrite'));
-- CapabilityControls.valueType (ValueType)
ALTER TABLE iot_catalog.cat_capability_controls DROP CONSTRAINT cat_ck_capability_controls_value_type;
UPDATE iot_catalog.cat_capability_controls SET value_type = 'undefined' WHERE value_type IS NULL;
ALTER TABLE iot_catalog.cat_capability_controls ALTER COLUMN value_type SET DEFAULT 'undefined', ALTER COLUMN value_type SET NOT NULL;
ALTER TABLE iot_catalog.cat_capability_controls ADD CONSTRAINT cat_ck_capability_controls_value_type
  CHECK (value_type IN ('undefined','boolean','number','string','enum','trigger'));
-- CapabilityControls.placement (ControlPlacement)
ALTER TABLE iot_catalog.cat_capability_controls DROP CONSTRAINT cat_ck_capability_controls_placement;
UPDATE iot_catalog.cat_capability_controls SET placement = 'undefined' WHERE placement IS NULL;
ALTER TABLE iot_catalog.cat_capability_controls ALTER COLUMN placement SET DEFAULT 'undefined', ALTER COLUMN placement SET NOT NULL;
ALTER TABLE iot_catalog.cat_capability_controls ADD CONSTRAINT cat_ck_capability_controls_placement
  CHECK (placement IN ('undefined','grid','picture'));
-- CapabilityControls.slot (ControlSlot)
ALTER TABLE iot_catalog.cat_capability_controls DROP CONSTRAINT cat_ck_capability_controls_slot;
UPDATE iot_catalog.cat_capability_controls SET slot = 'undefined' WHERE slot IS NULL;
ALTER TABLE iot_catalog.cat_capability_controls ALTER COLUMN slot SET DEFAULT 'undefined', ALTER COLUMN slot SET NOT NULL;
ALTER TABLE iot_catalog.cat_capability_controls ADD CONSTRAINT cat_ck_capability_controls_slot
  CHECK (slot IN ('undefined','pad','right','bottom','topRight'));
-- CapabilityProperties.access (Access)
ALTER TABLE iot_catalog.cat_capability_properties DROP CONSTRAINT cat_ck_capability_properties_access;
UPDATE iot_catalog.cat_capability_properties SET access = 'undefined' WHERE access IS NULL;
ALTER TABLE iot_catalog.cat_capability_properties ALTER COLUMN access SET DEFAULT 'undefined', ALTER COLUMN access SET NOT NULL;
ALTER TABLE iot_catalog.cat_capability_properties ADD CONSTRAINT cat_ck_capability_properties_access
  CHECK (access IN ('undefined','read','write','readWrite'));
-- CapabilityProperties.valueType (ValueType)
ALTER TABLE iot_catalog.cat_capability_properties DROP CONSTRAINT cat_ck_capability_properties_value_type;
UPDATE iot_catalog.cat_capability_properties SET value_type = 'undefined' WHERE value_type IS NULL;
ALTER TABLE iot_catalog.cat_capability_properties ALTER COLUMN value_type SET DEFAULT 'undefined', ALTER COLUMN value_type SET NOT NULL;
ALTER TABLE iot_catalog.cat_capability_properties ADD CONSTRAINT cat_ck_capability_properties_value_type
  CHECK (value_type IN ('undefined','boolean','number','string','enum','trigger'));
-- CaseProperties.aggregation (Aggregation)
ALTER TABLE iot_catalog.cat_case_properties DROP CONSTRAINT cat_ck_case_properties_aggregation;
UPDATE iot_catalog.cat_case_properties SET aggregation = 'undefined' WHERE aggregation IS NULL;
ALTER TABLE iot_catalog.cat_case_properties ALTER COLUMN aggregation SET DEFAULT 'undefined', ALTER COLUMN aggregation SET NOT NULL;
ALTER TABLE iot_catalog.cat_case_properties ADD CONSTRAINT cat_ck_case_properties_aggregation
  CHECK (aggregation IN ('undefined','media','last','and','or','sum','min','max','median'));
-- Cases.handlerStrategy (HandlerStrategy)
ALTER TABLE iot_catalog.cat_cases DROP CONSTRAINT cat_ck_cases_handler_strategy;
UPDATE iot_catalog.cat_cases SET handler_strategy = 'undefined' WHERE handler_strategy IS NULL;
ALTER TABLE iot_catalog.cat_cases ALTER COLUMN handler_strategy SET DEFAULT 'undefined', ALTER COLUMN handler_strategy SET NOT NULL;
ALTER TABLE iot_catalog.cat_cases ADD CONSTRAINT cat_ck_cases_handler_strategy
  CHECK (handler_strategy IN ('undefined','lowest','highest','all','sequential'));
-- ConnectionTypeProperties.valueType (ValueType)
ALTER TABLE iot_catalog.cat_connection_type_properties DROP CONSTRAINT cat_ck_connection_type_properties_value_type;
UPDATE iot_catalog.cat_connection_type_properties SET value_type = 'undefined' WHERE value_type IS NULL;
ALTER TABLE iot_catalog.cat_connection_type_properties ALTER COLUMN value_type SET DEFAULT 'undefined', ALTER COLUMN value_type SET NOT NULL;
ALTER TABLE iot_catalog.cat_connection_type_properties ADD CONSTRAINT cat_ck_connection_type_properties_value_type
  CHECK (value_type IN ('undefined','boolean','number','string','enum','trigger'));
-- DeviceModelLinkRequirements.powerOnState (PowerState)
ALTER TABLE iot_catalog.cat_device_model_link_requirements DROP CONSTRAINT cat_ck_device_model_link_requirements_power_on_state;
UPDATE iot_catalog.cat_device_model_link_requirements SET power_on_state = 'undefined' WHERE power_on_state IS NULL;
ALTER TABLE iot_catalog.cat_device_model_link_requirements ALTER COLUMN power_on_state SET DEFAULT 'undefined', ALTER COLUMN power_on_state SET NOT NULL;
ALTER TABLE iot_catalog.cat_device_model_link_requirements ADD CONSTRAINT cat_ck_device_model_link_requirements_power_on_state
  CHECK (power_on_state IN ('undefined','previous','on','off'));
-- DeviceModels.source (DeviceModelSource)
ALTER TABLE iot_catalog.cat_device_models DROP CONSTRAINT cat_ck_device_models_source;
UPDATE iot_catalog.cat_device_models SET source = 'undefined' WHERE source IS NULL;
ALTER TABLE iot_catalog.cat_device_models ALTER COLUMN source SET DEFAULT 'undefined', ALTER COLUMN source SET NOT NULL;
ALTER TABLE iot_catalog.cat_device_models ADD CONSTRAINT cat_ck_device_models_source
  CHECK (source IN ('undefined','catalog','learned','custom'));
SET ROLE customers;
-- CompanyDocuments.reminderStage (DocumentReminderStage)
ALTER TABLE crm.crm_company_documents DROP CONSTRAINT crm_ck_company_documents_reminder_stage;
UPDATE crm.crm_company_documents SET reminder_stage = 'undefined' WHERE reminder_stage IS NULL;
ALTER TABLE crm.crm_company_documents ALTER COLUMN reminder_stage SET DEFAULT 'undefined', ALTER COLUMN reminder_stage SET NOT NULL;
ALTER TABLE crm.crm_company_documents ADD CONSTRAINT crm_ck_company_documents_reminder_stage
  CHECK (reminder_stage IN ('undefined','60d','30d','7d','expired'));
-- ContactMessages.kind (ContactMessageKind)
ALTER TABLE crm.crm_contact_messages DROP CONSTRAINT crm_ck_contact_messages_kind;
UPDATE crm.crm_contact_messages SET kind = 'undefined' WHERE kind IS NULL;
ALTER TABLE crm.crm_contact_messages ALTER COLUMN kind SET DEFAULT 'undefined', ALTER COLUMN kind SET NOT NULL;
ALTER TABLE crm.crm_contact_messages ADD CONSTRAINT crm_ck_contact_messages_kind
  CHECK (kind IN ('undefined','customer','installationCompany','other'));
-- Invitations.companyRole (CompanyRole)
ALTER TABLE crm.crm_invitations DROP CONSTRAINT crm_ck_invitations_company_role;
UPDATE crm.crm_invitations SET company_role = 'undefined' WHERE company_role IS NULL;
ALTER TABLE crm.crm_invitations ALTER COLUMN company_role SET DEFAULT 'undefined', ALTER COLUMN company_role SET NOT NULL;
ALTER TABLE crm.crm_invitations ADD CONSTRAINT crm_ck_invitations_company_role
  CHECK (company_role IN ('undefined','admin','installer','hr'));
-- Locations.geoSource (GeoSource)
ALTER TABLE crm.crm_locations DROP CONSTRAINT crm_ck_locations_geo_source;
UPDATE crm.crm_locations SET geo_source = 'undefined' WHERE geo_source IS NULL;
ALTER TABLE crm.crm_locations ALTER COLUMN geo_source SET DEFAULT 'undefined', ALTER COLUMN geo_source SET NOT NULL;
ALTER TABLE crm.crm_locations ADD CONSTRAINT crm_ck_locations_geo_source
  CHECK (geo_source IN ('undefined','geocoder','map'));
-- CountryTaxRates.appliesTo (TaxAppliesTo)
ALTER TABLE sales.sal_country_tax_rates DROP CONSTRAINT sal_ck_country_tax_rates_applies_to;
UPDATE sales.sal_country_tax_rates SET applies_to = 'undefined' WHERE applies_to IS NULL;
ALTER TABLE sales.sal_country_tax_rates ALTER COLUMN applies_to SET DEFAULT 'undefined', ALTER COLUMN applies_to SET NOT NULL;
ALTER TABLE sales.sal_country_tax_rates ADD CONSTRAINT sal_ck_country_tax_rates_applies_to
  CHECK (applies_to IN ('undefined','all','goods','services'));
-- InstallationEvents.fromStatus (InstallationStatus)
ALTER TABLE sales.sal_installation_events DROP CONSTRAINT sal_ck_installation_events_from_status;
UPDATE sales.sal_installation_events SET from_status = 'undefined' WHERE from_status IS NULL;
ALTER TABLE sales.sal_installation_events ALTER COLUMN from_status SET DEFAULT 'undefined', ALTER COLUMN from_status SET NOT NULL;
ALTER TABLE sales.sal_installation_events ADD CONSTRAINT sal_ck_installation_events_from_status
  CHECK (from_status IN ('undefined','requested','assigned','inProgress','suspended','finished','closed','cancelled'));
-- InstallationEvents.toStatus (InstallationStatus)
ALTER TABLE sales.sal_installation_events DROP CONSTRAINT sal_ck_installation_events_to_status;
UPDATE sales.sal_installation_events SET to_status = 'undefined' WHERE to_status IS NULL;
ALTER TABLE sales.sal_installation_events ALTER COLUMN to_status SET DEFAULT 'undefined', ALTER COLUMN to_status SET NOT NULL;
ALTER TABLE sales.sal_installation_events ADD CONSTRAINT sal_ck_installation_events_to_status
  CHECK (to_status IN ('undefined','requested','assigned','inProgress','suspended','finished','closed','cancelled'));
-- Installations.statusBeforeSuspension (InstallationStatus)
ALTER TABLE sales.sal_installations DROP CONSTRAINT sal_ck_installations_status_before_suspension;
UPDATE sales.sal_installations SET status_before_suspension = 'undefined' WHERE status_before_suspension IS NULL;
ALTER TABLE sales.sal_installations ALTER COLUMN status_before_suspension SET DEFAULT 'undefined', ALTER COLUMN status_before_suspension SET NOT NULL;
ALTER TABLE sales.sal_installations ADD CONSTRAINT sal_ck_installations_status_before_suspension
  CHECK (status_before_suspension IN ('undefined','requested','assigned','inProgress'));
SET ROLE location;
-- AreaFiles.role (AreaFileRole)
ALTER TABLE iot_location.loc_area_files DROP CONSTRAINT loc_ck_area_files_role;
UPDATE iot_location.loc_area_files SET role = 'undefined' WHERE role IS NULL;
ALTER TABLE iot_location.loc_area_files ALTER COLUMN role SET DEFAULT 'undefined', ALTER COLUMN role SET NOT NULL;
ALTER TABLE iot_location.loc_area_files ADD CONSTRAINT loc_ck_area_files_role
  CHECK (role IN ('undefined','scanPhoto','scanArtifact','objectCrop','localizationPhoto','planSource','planRectified'));
-- AreaFiles.status (AreaFileStatus)
ALTER TABLE iot_location.loc_area_files DROP CONSTRAINT loc_ck_area_files_status;
UPDATE iot_location.loc_area_files SET status = 'undefined' WHERE status IS NULL;
ALTER TABLE iot_location.loc_area_files ALTER COLUMN status SET DEFAULT 'undefined', ALTER COLUMN status SET NOT NULL;
ALTER TABLE iot_location.loc_area_files ADD CONSTRAINT loc_ck_area_files_status
  CHECK (status IN ('undefined','pending','accepted','discarded'));
-- AreaObjects.source (AreaObjectSource)
ALTER TABLE iot_location.loc_area_objects DROP CONSTRAINT loc_ck_area_objects_source;
UPDATE iot_location.loc_area_objects SET source = 'undefined' WHERE source IS NULL;
ALTER TABLE iot_location.loc_area_objects ALTER COLUMN source SET DEFAULT 'undefined', ALTER COLUMN source SET NOT NULL;
ALTER TABLE iot_location.loc_area_objects ADD CONSTRAINT loc_ck_area_objects_source
  CHECK (source IN ('undefined','scan','photo'));
-- AreaObjects.status (AreaObjectStatus)
ALTER TABLE iot_location.loc_area_objects DROP CONSTRAINT loc_ck_area_objects_status;
UPDATE iot_location.loc_area_objects SET status = 'undefined' WHERE status IS NULL;
ALTER TABLE iot_location.loc_area_objects ALTER COLUMN status SET DEFAULT 'undefined', ALTER COLUMN status SET NOT NULL;
ALTER TABLE iot_location.loc_area_objects ADD CONSTRAINT loc_ck_area_objects_status
  CHECK (status IN ('undefined','proposed','confirmed','rejected','stale'));
-- AreaOrderBindings.distribution (Distribution)
ALTER TABLE iot_location.loc_area_order_bindings DROP CONSTRAINT loc_area_order_bindings_distribution_check;
UPDATE iot_location.loc_area_order_bindings SET distribution = 'undefined' WHERE distribution IS NULL;
ALTER TABLE iot_location.loc_area_order_bindings ALTER COLUMN distribution SET DEFAULT 'undefined', ALTER COLUMN distribution SET NOT NULL;
ALTER TABLE iot_location.loc_area_order_bindings ADD CONSTRAINT loc_ck_area_order_bindings_distribution
  CHECK (distribution IN ('undefined','all','first','failover','oneByOne'));
-- AreaScanPasses.kind (ScanPassKind)
ALTER TABLE iot_location.loc_area_scan_passes DROP CONSTRAINT loc_ck_area_scan_passes_kind;
UPDATE iot_location.loc_area_scan_passes SET kind = 'undefined' WHERE kind IS NULL;
ALTER TABLE iot_location.loc_area_scan_passes ALTER COLUMN kind SET DEFAULT 'undefined', ALTER COLUMN kind SET NOT NULL;
ALTER TABLE iot_location.loc_area_scan_passes ADD CONSTRAINT loc_ck_area_scan_passes_kind
  CHECK (kind IN ('undefined','initial','complete'));
-- AreaScans.status (AreaScanStatus)
ALTER TABLE iot_location.loc_area_scans DROP CONSTRAINT loc_ck_area_scans_status;
UPDATE iot_location.loc_area_scans SET status = 'undefined' WHERE status IS NULL;
ALTER TABLE iot_location.loc_area_scans ALTER COLUMN status SET DEFAULT 'undefined', ALTER COLUMN status SET NOT NULL;
ALTER TABLE iot_location.loc_area_scans ADD CONSTRAINT loc_ck_area_scans_status
  CHECK (status IN ('undefined','capturing','queued','processing','ready','incomplete','applied','discarded','failed','cancelled'));
-- AreaScans.source (AreaScanSource)
ALTER TABLE iot_location.loc_area_scans DROP CONSTRAINT loc_ck_area_scans_source;
UPDATE iot_location.loc_area_scans SET source = 'undefined' WHERE source IS NULL;
ALTER TABLE iot_location.loc_area_scans ALTER COLUMN source SET DEFAULT 'undefined', ALTER COLUMN source SET NOT NULL;
ALTER TABLE iot_location.loc_area_scans ADD CONSTRAINT loc_ck_area_scans_source
  CHECK (source IN ('undefined','photos','import'));
-- AreaScans.scaleSource (ScaleSource)
ALTER TABLE iot_location.loc_area_scans DROP CONSTRAINT loc_ck_area_scans_scale_source;
UPDATE iot_location.loc_area_scans SET scale_source = 'undefined' WHERE scale_source IS NULL;
ALTER TABLE iot_location.loc_area_scans ALTER COLUMN scale_source SET DEFAULT 'undefined', ALTER COLUMN scale_source SET NOT NULL;
ALTER TABLE iot_location.loc_area_scans ADD CONSTRAINT loc_ck_area_scans_scale_source
  CHECK (scale_source IN ('undefined','unscaled','measure','existing'));
-- DetectionEvents.result (DetectionResult)
ALTER TABLE iot_location.loc_detection_events DROP CONSTRAINT loc_ck_detection_events_result;
UPDATE iot_location.loc_detection_events SET result = 'undefined' WHERE result IS NULL;
ALTER TABLE iot_location.loc_detection_events ALTER COLUMN result SET DEFAULT 'undefined', ALTER COLUMN result SET NOT NULL;
ALTER TABLE iot_location.loc_detection_events ADD CONSTRAINT loc_ck_detection_events_result
  CHECK (result IN ('undefined','known','unknown','unidentified'));
-- DeviceLinks.modality (DeviceModality)
ALTER TABLE iot_location.loc_device_links DROP CONSTRAINT loc_ck_device_links_modality;
UPDATE iot_location.loc_device_links SET modality = 'undefined' WHERE modality IS NULL;
ALTER TABLE iot_location.loc_device_links ALTER COLUMN modality SET DEFAULT 'undefined', ALTER COLUMN modality SET NOT NULL;
ALTER TABLE iot_location.loc_device_links ADD CONSTRAINT loc_ck_device_links_modality
  CHECK (modality IN ('undefined','image','audio'));
-- DeviceStateSamples.modality (DeviceModality)
ALTER TABLE iot_location.loc_device_state_samples DROP CONSTRAINT loc_ck_device_state_samples_modality;
UPDATE iot_location.loc_device_state_samples SET modality = 'undefined' WHERE modality IS NULL;
ALTER TABLE iot_location.loc_device_state_samples ALTER COLUMN modality SET DEFAULT 'undefined', ALTER COLUMN modality SET NOT NULL;
ALTER TABLE iot_location.loc_device_state_samples ADD CONSTRAINT loc_ck_device_state_samples_modality
  CHECK (modality IN ('undefined','image','audio'));
-- FileAnalyses.status (FileAnalysisStatus)
ALTER TABLE iot_location.loc_file_analyses DROP CONSTRAINT loc_ck_file_analyses_status;
UPDATE iot_location.loc_file_analyses SET status = 'undefined' WHERE status IS NULL;
ALTER TABLE iot_location.loc_file_analyses ALTER COLUMN status SET DEFAULT 'undefined', ALTER COLUMN status SET NOT NULL;
ALTER TABLE iot_location.loc_file_analyses ADD CONSTRAINT loc_ck_file_analyses_status
  CHECK (status IN ('undefined','queued','running','done','failed'));
-- FloorPlanVersions.source (FloorPlanSource)
ALTER TABLE iot_location.loc_floor_plan_versions DROP CONSTRAINT loc_ck_floor_plan_versions_source;
UPDATE iot_location.loc_floor_plan_versions SET source = 'undefined' WHERE source IS NULL;
ALTER TABLE iot_location.loc_floor_plan_versions ALTER COLUMN source SET DEFAULT 'undefined', ALTER COLUMN source SET NOT NULL;
ALTER TABLE iot_location.loc_floor_plan_versions ADD CONSTRAINT loc_ck_floor_plan_versions_source
  CHECK (source IN ('undefined','editor','scan','photo','restore','import'));
-- FloorPlanWalls.lengthSource (WallLengthSource)
ALTER TABLE iot_location.loc_floor_plan_walls DROP CONSTRAINT loc_ck_floor_plan_walls_length_source;
UPDATE iot_location.loc_floor_plan_walls SET length_source = 'undefined' WHERE length_source IS NULL;
ALTER TABLE iot_location.loc_floor_plan_walls ALTER COLUMN length_source SET DEFAULT 'undefined', ALTER COLUMN length_source SET NOT NULL;
ALTER TABLE iot_location.loc_floor_plan_walls ADD CONSTRAINT loc_ck_floor_plan_walls_length_source
  CHECK (length_source IN ('undefined','confirmed','scaled','estimated'));
-- Integrations.locationText (IntegrationLocation)
ALTER TABLE iot_location.loc_integrations DROP CONSTRAINT loc_ck_integrations_location;
UPDATE iot_location.loc_integrations SET location = 'undefined' WHERE location IS NULL;
ALTER TABLE iot_location.loc_integrations ALTER COLUMN location SET DEFAULT 'undefined', ALTER COLUMN location SET NOT NULL;
ALTER TABLE iot_location.loc_integrations ADD CONSTRAINT loc_ck_integrations_location
  CHECK (location IN ('undefined','local','cloud'));
-- Notifications.source (NotificationSource)
ALTER TABLE iot_location.loc_notifications DROP CONSTRAINT loc_ck_notifications_source;
UPDATE iot_location.loc_notifications SET source = 'undefined' WHERE source IS NULL;
ALTER TABLE iot_location.loc_notifications ALTER COLUMN source SET DEFAULT 'undefined', ALTER COLUMN source SET NOT NULL;
ALTER TABLE iot_location.loc_notifications ADD CONSTRAINT loc_ck_notifications_source
  CHECK (source IN ('undefined','task','device'));
-- PlanImports.status (PlanImportStatus)
ALTER TABLE iot_location.loc_plan_imports DROP CONSTRAINT loc_ck_plan_imports_status;
UPDATE iot_location.loc_plan_imports SET status = 'undefined' WHERE status IS NULL;
ALTER TABLE iot_location.loc_plan_imports ALTER COLUMN status SET DEFAULT 'undefined', ALTER COLUMN status SET NOT NULL;
ALTER TABLE iot_location.loc_plan_imports ADD CONSTRAINT loc_ck_plan_imports_status
  CHECK (status IN ('undefined','draft','recognized','applied','saved','discarded'));
-- ScheduledTasks.misfire (MisfirePolicy)
ALTER TABLE iot_location.loc_scheduled_tasks DROP CONSTRAINT loc_ck_scheduled_tasks_misfire;
UPDATE iot_location.loc_scheduled_tasks SET misfire = 'undefined' WHERE misfire IS NULL;
ALTER TABLE iot_location.loc_scheduled_tasks ALTER COLUMN misfire SET DEFAULT 'undefined', ALTER COLUMN misfire SET NOT NULL;
ALTER TABLE iot_location.loc_scheduled_tasks ADD CONSTRAINT loc_ck_scheduled_tasks_misfire
  CHECK (misfire IN ('undefined','skip','runOnce'));
-- TaskSteps.state (TaskState)
ALTER TABLE iot_location.loc_task_steps DROP CONSTRAINT loc_ck_task_steps_state;
UPDATE iot_location.loc_task_steps SET state = 'undefined' WHERE state IS NULL;
ALTER TABLE iot_location.loc_task_steps ALTER COLUMN state SET DEFAULT 'undefined', ALTER COLUMN state SET NOT NULL;
ALTER TABLE iot_location.loc_task_steps ADD CONSTRAINT loc_ck_task_steps_state
  CHECK (state IN ('undefined','running','stopped','finished','failed','canceled','killed','interrupted'));
RESET ROLE;
COMMIT;
