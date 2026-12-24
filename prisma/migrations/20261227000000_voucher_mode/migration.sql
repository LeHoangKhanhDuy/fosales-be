DO $$
DECLARE ns text;
BEGIN
  FOR ns IN SELECT schemaname FROM pg_tables WHERE tablename = 'promotions'
    AND (schemaname = 'public' OR schemaname ~ '^tenant_[a-f0-9]{32}$')
  LOOP
    EXECUTE format('ALTER TABLE %I.promotions ADD COLUMN IF NOT EXISTS voucher_mode varchar(10) NOT NULL DEFAULT ''private''', ns);
  END LOOP;
END $$;
