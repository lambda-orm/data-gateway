-- The columns the roles of λORM of Ilusor read (core docs/VIEWS_AUTHORIZATION.md §12): core's
-- packages/lib/src/dev/labs/ilusor/38_views_roles.sql with the names of the indexes as Ilusor Cloud has them (the prefix
-- of each schema: crm_, sal_). Once, on the cloud-postgres of Ilusor Cloud (README.md, "Lo que necesita"); it fails if
-- it was already run (managed_by_company_id is not there).
SET ROLE customers;
BEGIN;

-- crm: Customers.managedByCompanyId -> companyId, and Locations.installatorId
ALTER TABLE crm.crm_customers RENAME COLUMN managed_by_company_id TO company_id;
ALTER INDEX crm.crm_idx_customers_managed_by_company_id RENAME TO crm_idx_customers_company_id;
ALTER TABLE crm.crm_locations ADD COLUMN installator_id uuid;
CREATE INDEX crm_idx_locations_installator_id ON crm.crm_locations (installator_id);

-- sales: Installations.installatorId (Quotes and InstallationReports, in FerretDB, take it as one more field)
ALTER TABLE sales.sal_installations ADD COLUMN installator_id uuid;
CREATE INDEX sal_idx_installations_installator_id ON sales.sal_installations (installator_id);

COMMIT;
