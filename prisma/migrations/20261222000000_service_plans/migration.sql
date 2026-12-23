BEGIN;
CREATE TABLE service_plans (
 id UUID PRIMARY KEY,
 name VARCHAR(40) NOT NULL UNIQUE,
 price INTEGER CHECK (price >= 0),
 days INTEGER CHECK (days > 0),
 active BOOLEAN NOT NULL DEFAULT true
);
INSERT INTO service_plans(id,name) SELECT gen_random_uuid(),plan FROM (SELECT DISTINCT plan FROM companies) p;
ALTER TABLE companies ADD COLUMN cancelled BOOLEAN NOT NULL DEFAULT false,
 ADD CONSTRAINT companies_plan_fkey FOREIGN KEY(plan) REFERENCES service_plans(name) ON UPDATE CASCADE ON DELETE RESTRICT;
CREATE INDEX companies_plan_idx ON companies(plan);
COMMIT;
