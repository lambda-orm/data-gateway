-- What points to crm_country_works.id is named country_work_id (countryWorkId, relation countryWork), and work /
-- work_code always mean crm_works: work_id becomes country_work_id in crm_company_prices, crm_company_works,
-- crm_partnership_works, crm_country_work_requirements and sales.sal_installation_works, with their indexes and
-- foreign keys. sal_installation_works gets work_code, the code of its work denormalized for performance like
-- crm_company_works (sql/41_company_works_work_code.sql), written by a trigger from country_work_id; between schemas
-- there is no foreign key (the relation is weak). Needs sql/40_works.sql and sql/41_company_works_work_code.sql.
-- Once; it fails if it was already run (the columns are renamed).
SET ROLE customers;
BEGIN;
-- crm_company_prices
ALTER TABLE crm.crm_company_prices RENAME COLUMN work_id TO country_work_id;
ALTER INDEX crm.crm_idx_company_prices_work_id RENAME TO crm_idx_company_prices_country_work_id;
ALTER TABLE crm.crm_company_prices RENAME CONSTRAINT crm_fk_company_prices_work_id TO crm_fk_company_prices_country_work_id;
-- crm_company_works
ALTER TABLE crm.crm_company_works RENAME COLUMN work_id TO country_work_id;
ALTER INDEX crm.crm_idx_company_works_work_id RENAME TO crm_idx_company_works_country_work_id;
ALTER TABLE crm.crm_company_works RENAME CONSTRAINT crm_fk_company_works_work_id TO crm_fk_company_works_country_work_id;
-- crm_partnership_works
ALTER TABLE crm.crm_partnership_works RENAME COLUMN work_id TO country_work_id;
ALTER INDEX crm.crm_idx_partnership_works_work_id RENAME TO crm_idx_partnership_works_country_work_id;
ALTER TABLE crm.crm_partnership_works RENAME CONSTRAINT crm_fk_partnership_works_work_id TO crm_fk_partnership_works_country_work_id;
-- crm_country_work_requirements
ALTER TABLE crm.crm_country_work_requirements RENAME COLUMN work_id TO country_work_id;
ALTER TABLE crm.crm_country_work_requirements
  RENAME CONSTRAINT crm_country_work_requirements_work_id_fkey TO crm_fk_country_work_requirements_country_work_id;
-- sales.sal_installation_works
ALTER TABLE sales.sal_installation_works RENAME COLUMN work_id TO country_work_id;
ALTER INDEX sales.sal_idx_installation_works_work_id RENAME TO sal_idx_installation_works_country_work_id;

-- the trigger of crm_company_works, on country_work_id
DROP TRIGGER crm_company_works_work_code ON crm.crm_company_works;
CREATE OR REPLACE FUNCTION crm.crm_company_works_work_code() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  SELECT code INTO NEW.work_code FROM crm.crm_country_works WHERE id = NEW.country_work_id;
  RETURN NEW;
END
$$;
CREATE TRIGGER crm_company_works_work_code
  BEFORE INSERT OR UPDATE OF country_work_id, work_code ON crm.crm_company_works
  FOR EACH ROW EXECUTE FUNCTION crm.crm_company_works_work_code();

-- sales.sal_installation_works.work_code: the trigger reads crm_country_works as its owner (SECURITY DEFINER), so
-- the user of sales doesn't need to read crm
ALTER TABLE sales.sal_installation_works ADD COLUMN work_code VARCHAR(64);
UPDATE sales.sal_installation_works iw SET work_code = w.code FROM crm.crm_country_works w WHERE w.id = iw.country_work_id;
ALTER TABLE sales.sal_installation_works ALTER COLUMN work_code SET NOT NULL;
CREATE INDEX sal_idx_installation_works_work_code ON sales.sal_installation_works (work_code);
CREATE FUNCTION sales.sal_installation_works_work_code() RETURNS trigger LANGUAGE plpgsql
  SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  SELECT code INTO NEW.work_code FROM crm.crm_country_works WHERE id = NEW.country_work_id;
  IF NEW.work_code IS NULL THEN
    RAISE EXCEPTION 'country work % does not exist', NEW.country_work_id USING ERRCODE = 'foreign_key_violation';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER sal_installation_works_work_code
  BEFORE INSERT OR UPDATE OF country_work_id, work_code ON sales.sal_installation_works
  FOR EACH ROW EXECUTE FUNCTION sales.sal_installation_works_work_code();
COMMIT;
