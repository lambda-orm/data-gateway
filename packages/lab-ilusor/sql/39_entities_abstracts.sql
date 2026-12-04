-- The columns the abstract entities add to the model (docs/pending/ILUSOR_ENTITIES_ABSTRACTS_PLAN.md): the ADD COLUMN of
-- λORM's push (stage ddl) of workspace/ilusor/lambdaORM.yaml on the cloud-postgres of Ilusor Cloud, and only them: the
-- other 490 sentences of that push (SET NOT NULL, SET DATA TYPE of the audit columns) were already there before, the
-- model and the base differ in them, and they are not part of this. The columns that existed keep their names (the
-- mapping says them). Once; it fails if it was already run (the columns are there).

-- PersonName and Contact (site, linkedIn), CompanyPrices.currencyCode, InstallationFiles.fileName,
-- Installations.scheduledTimezone: all of them nullable
SET ROLE customers;
BEGIN;
ALTER TABLE crm.crm_companies ADD COLUMN linked_in TEXT;
ALTER TABLE crm.crm_company_branches ADD COLUMN linked_in TEXT;
ALTER TABLE crm.crm_company_branches ADD COLUMN site VARCHAR(2048);
ALTER TABLE crm.crm_company_prices ADD COLUMN currency_code char(3);
ALTER TABLE crm.crm_customers ADD COLUMN linked_in TEXT;
ALTER TABLE crm.crm_customers ADD COLUMN first_name VARCHAR(128);
ALTER TABLE crm.crm_customers ADD COLUMN middle_name VARCHAR(128);
ALTER TABLE crm.crm_customers ADD COLUMN last_name VARCHAR(128);
ALTER TABLE crm.crm_customers ADD COLUMN second_last_name VARCHAR(128);
ALTER TABLE crm.crm_customers ADD COLUMN title VARCHAR(32);
ALTER TABLE crm.crm_customers ADD COLUMN site VARCHAR(2048);
ALTER TABLE iam.iam_identities ADD COLUMN linked_in TEXT;
ALTER TABLE iam.iam_identities ADD COLUMN first_name VARCHAR(128);
ALTER TABLE iam.iam_identities ADD COLUMN middle_name VARCHAR(128);
ALTER TABLE iam.iam_identities ADD COLUMN last_name VARCHAR(128);
ALTER TABLE iam.iam_identities ADD COLUMN second_last_name VARCHAR(128);
ALTER TABLE iam.iam_identities ADD COLUMN title VARCHAR(32);
ALTER TABLE iam.iam_identities ADD COLUMN site VARCHAR(2048);
ALTER TABLE sales.sal_installation_files ADD COLUMN file_name VARCHAR(255);
ALTER TABLE sales.sal_installations ADD COLUMN scheduled_timezone VARCHAR(64);
COMMIT;
RESET ROLE;
