-- installator_id (38_views_roles.sql) out of crm_locations and sal_installations: the installer of a location is its
-- company (company_id, installer_status), the one of an installation its assignee (assignee_identity_id), and an
-- identity of a company is CompanyIdentities. Once, on the cloud-postgres of Ilusor Cloud (README.md, "Lo que
-- necesita"); it can be repeated. It fails, and changes nothing, if a row has an installator_id.
\set ON_ERROR_STOP on
BEGIN;
DO $$
DECLARE
  t text;
  found boolean;
BEGIN
  FOREACH t IN ARRAY ARRAY['crm.crm_locations', 'sales.sal_installations'] LOOP
    IF EXISTS (SELECT 1 FROM information_schema.columns
               WHERE table_schema || '.' || table_name = t AND column_name = 'installator_id') THEN
      EXECUTE format('SELECT EXISTS (SELECT 1 FROM %s WHERE installator_id IS NOT NULL)', t) INTO found;
      IF found THEN
        RAISE EXCEPTION '%.installator_id has values', t;
      END IF;
    END IF;
  END LOOP;
END $$;
SET ROLE customers;
ALTER TABLE crm.crm_locations DROP COLUMN IF EXISTS installator_id;
ALTER TABLE sales.sal_installations DROP COLUMN IF EXISTS installator_id;
RESET ROLE;
COMMIT;
