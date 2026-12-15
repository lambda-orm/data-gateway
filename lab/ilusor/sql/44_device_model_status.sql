-- DeviceModelStatus (the enum of the model): the status of a device model is draft or complete, always one of them
-- (cat_ck_device_models_status already says the values). Once; harmless if it was already run.
SET ROLE catalog;
BEGIN;
ALTER TABLE iot_catalog.cat_device_models ALTER COLUMN status SET NOT NULL;
COMMIT;
