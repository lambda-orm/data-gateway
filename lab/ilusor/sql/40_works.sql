-- Works: the type of work common to every country, which CountryWorks offers per country (its name in the country's
-- language, its deliverables, its requirements). crm.crm_works takes the code (the same in every country), the group
-- and the icon (the same in every country); its name and description are the most used ones among the countries.
-- crm.crm_country_works.code becomes a foreign key to it, and its work_group and icon are dropped (they are the work's).
-- Once; it fails if it was already run (the table is there).
SET ROLE customers;
BEGIN;
CREATE TABLE crm.crm_works (
  code         VARCHAR(64) NOT NULL,
  position     INTEGER NOT NULL DEFAULT 0,
  name         VARCHAR(255) NOT NULL,
  description  TEXT,
  work_group   VARCHAR(32),
  icon         VARCHAR(64),
  created_at   TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
  created_by   VARCHAR(128) NOT NULL DEFAULT 'system',
  updated_at   TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
  updated_by   VARCHAR(128) NOT NULL DEFAULT 'system',
  CONSTRAINT crm_works_pkey PRIMARY KEY (code)
);
INSERT INTO crm.crm_works (code, position, name, description, work_group, icon)
SELECT code,
       min(position),
       mode() WITHIN GROUP (ORDER BY name),
       mode() WITHIN GROUP (ORDER BY description),
       mode() WITHIN GROUP (ORDER BY work_group),
       mode() WITHIN GROUP (ORDER BY icon)
FROM crm.crm_country_works
GROUP BY code;
ALTER TABLE crm.crm_country_works
  ADD CONSTRAINT crm_fk_country_works_code FOREIGN KEY (code) REFERENCES crm.crm_works (code);
CREATE INDEX crm_idx_country_works_code ON crm.crm_country_works (code);
ALTER TABLE crm.crm_country_works DROP COLUMN work_group, DROP COLUMN icon;
COMMIT;
