ALTER TABLE companies
  ADD COLUMN logo BYTEA,
  ADD COLUMN logo_version UUID,
  ADD CONSTRAINT company_logo_pair CHECK ((logo IS NULL) = (logo_version IS NULL));
