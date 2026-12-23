ALTER TYPE "Role" ADD VALUE 'super_admin';
ALTER TABLE users ALTER COLUMN store_id DROP NOT NULL;
ALTER TABLE users ADD CONSTRAINT users_scope CHECK ((role::text = 'super_admin') = (store_id IS NULL));
CREATE TABLE companies (
  id uuid PRIMARY KEY, name varchar(150) NOT NULL, email varchar(254) NOT NULL UNIQUE,
  plan varchar(40) NOT NULL, expires date NOT NULL, active boolean NOT NULL DEFAULT true
);
ALTER TABLE stores ADD COLUMN company_id uuid REFERENCES companies(id) ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE INDEX stores_company_id_idx ON stores(company_id);
