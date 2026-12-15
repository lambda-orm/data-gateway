-- CompanyWorks.workCode: the code of the work (crm_works) of each company work, denormalized for performance (the
-- companies of a work without going through crm_country_works). A trigger writes it from work_id on every insert and
-- on every update of work_id, so the services of Ilusor that don't know the column keep inserting as before, and it
-- can't differ from the code of its crm_country_works. Needs sql/40_works.sql. Once; it fails if it was already run
-- (the column is there).
SET ROLE customers;
BEGIN;
ALTER TABLE crm.crm_company_works ADD COLUMN work_code VARCHAR(64);
UPDATE crm.crm_company_works cw SET work_code = w.code FROM crm.crm_country_works w WHERE w.id = cw.work_id;
ALTER TABLE crm.crm_company_works ALTER COLUMN work_code SET NOT NULL;
ALTER TABLE crm.crm_company_works
  ADD CONSTRAINT crm_fk_company_works_work_code FOREIGN KEY (work_code) REFERENCES crm.crm_works (code);
CREATE INDEX crm_idx_company_works_work_code ON crm.crm_company_works (work_code);

CREATE FUNCTION crm.crm_company_works_work_code() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  SELECT code INTO NEW.work_code FROM crm.crm_country_works WHERE id = NEW.work_id;
  RETURN NEW;
END
$$;
CREATE TRIGGER crm_company_works_work_code
  BEFORE INSERT OR UPDATE OF work_id, work_code ON crm.crm_company_works
  FOR EACH ROW EXECUTE FUNCTION crm.crm_company_works_work_code();
COMMIT;
