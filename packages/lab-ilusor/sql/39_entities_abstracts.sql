-- The columns of the abstract entities of the model (docs/pending/ILUSOR_ENTITIES_ABSTRACTS_PLAN.md): the properties
-- renamed to the names of their abstract (Address, Coordinates, Contact, File, Schedule) and the new ones (PersonName,
-- Contact.site / linkedIn, Amount.currencyCode, Schedule.scheduledTimezone, File.fileName). Once, on the cloud-postgres
-- of Ilusor Cloud (README.md, "Lo que necesita"), after a backup of the tables; it fails if it was already run (the old
-- columns are not there). The documents of FerretDB: 39_entities_abstracts.mongo.js.
-- Renaming a column keeps its data, its indexes and its CHECKs (Postgres renames them in their definition); on a
-- partitioned table (iot_location) the partitions take it from the parent.

-- crm, iam, sales: owned by customers
SET ROLE customers;
BEGIN;

-- Contact: Companies.website -> site; linkedIn (encrypted: text)
ALTER TABLE crm.crm_companies RENAME COLUMN website TO site;
ALTER TABLE crm.crm_companies ADD COLUMN linked_in text;

-- CompanyBranches: Address, Coordinates and Contact
ALTER TABLE crm.crm_company_branches RENAME COLUMN address_number TO address_street_number;
ALTER TABLE crm.crm_company_branches RENAME COLUMN address_province TO address_state;
ALTER TABLE crm.crm_company_branches RENAME COLUMN position_latitude TO position_lat;
ALTER TABLE crm.crm_company_branches RENAME COLUMN position_longitude TO position_lng;
ALTER TABLE crm.crm_company_branches RENAME COLUMN position_altitude TO position_alt;
ALTER TABLE crm.crm_company_branches ADD COLUMN site varchar(2048);
ALTER TABLE crm.crm_company_branches ADD COLUMN linked_in text;

-- Locations: Address, Coordinates (and its proposed position, named the same way)
ALTER TABLE crm.crm_locations RENAME COLUMN address_number TO address_street_number;
ALTER TABLE crm.crm_locations RENAME COLUMN address_province TO address_state;
ALTER TABLE crm.crm_locations RENAME COLUMN position_latitude TO position_lat;
ALTER TABLE crm.crm_locations RENAME COLUMN position_longitude TO position_lng;
ALTER TABLE crm.crm_locations RENAME COLUMN position_altitude TO position_alt;
ALTER TABLE crm.crm_locations RENAME COLUMN proposed_position_latitude TO proposed_position_lat;
ALTER TABLE crm.crm_locations RENAME COLUMN proposed_position_longitude TO proposed_position_lng;
ALTER TABLE crm.crm_locations RENAME COLUMN proposed_position_altitude TO proposed_position_alt;

-- Invitations: Address
ALTER TABLE crm.crm_invitations RENAME COLUMN address_number TO address_street_number;
ALTER TABLE crm.crm_invitations RENAME COLUMN address_province TO address_state;

-- Customers: PersonName and Contact (name stays: the name to show)
ALTER TABLE crm.crm_customers ADD COLUMN title varchar(32);
ALTER TABLE crm.crm_customers ADD COLUMN first_name varchar(128);
ALTER TABLE crm.crm_customers ADD COLUMN middle_name varchar(128);
ALTER TABLE crm.crm_customers ADD COLUMN last_name varchar(128);
ALTER TABLE crm.crm_customers ADD COLUMN second_last_name varchar(128);
ALTER TABLE crm.crm_customers ADD COLUMN site varchar(2048);
ALTER TABLE crm.crm_customers ADD COLUMN linked_in text;

-- CompanyPrices: Amount (its currency; null until it is said)
ALTER TABLE crm.crm_company_prices ADD COLUMN currency_code char(3);

-- CompanyDocuments: File
ALTER TABLE crm.crm_company_documents RENAME COLUMN content_type TO mime_type;
ALTER TABLE crm.crm_company_documents RENAME COLUMN size TO size_bytes;

-- Identities: PersonName and Contact
ALTER TABLE iam.iam_identities ADD COLUMN title varchar(32);
ALTER TABLE iam.iam_identities ADD COLUMN first_name varchar(128);
ALTER TABLE iam.iam_identities ADD COLUMN middle_name varchar(128);
ALTER TABLE iam.iam_identities ADD COLUMN last_name varchar(128);
ALTER TABLE iam.iam_identities ADD COLUMN second_last_name varchar(128);
ALTER TABLE iam.iam_identities ADD COLUMN site varchar(2048);
ALTER TABLE iam.iam_identities ADD COLUMN linked_in text;

-- Installations: Schedule
ALTER TABLE sales.sal_installations RENAME COLUMN scheduled_start TO scheduled_start_date;
ALTER TABLE sales.sal_installations RENAME COLUMN scheduled_end TO scheduled_end_date;
ALTER TABLE sales.sal_installations ADD COLUMN scheduled_timezone varchar(64);

-- InstallationFiles: File
ALTER TABLE sales.sal_installation_files RENAME COLUMN content_type TO mime_type;
ALTER TABLE sales.sal_installation_files RENAME COLUMN size TO size_bytes;
ALTER TABLE sales.sal_installation_files ADD COLUMN file_name varchar(255);

COMMIT;
RESET ROLE;

-- iot_location: owned by location
SET ROLE location;
BEGIN;

-- Files: File
ALTER TABLE iot_location.loc_files RENAME COLUMN name TO file_name;
ALTER TABLE iot_location.loc_files RENAME COLUMN content_type TO mime_type;

COMMIT;
RESET ROLE;

-- Optional, after reviewing it: the currency of a company's prices from its country
-- UPDATE crm.crm_company_prices p SET currency_code = c.currency_code
--   FROM crm.crm_companies co JOIN common.cmn_countries c ON c.code = co.country_code
--   WHERE co.id = p.company_id AND p.currency_code IS NULL;
