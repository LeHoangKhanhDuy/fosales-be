DO $$
DECLARE ns text;
BEGIN
  FOR ns IN SELECT schemaname FROM pg_tables WHERE tablename = 'purchase_orders'
    AND (schemaname = 'public' OR schemaname ~ '^tenant_[a-f0-9]{32}$')
  LOOP
    EXECUTE format('ALTER TABLE %I.purchase_orders ADD COLUMN IF NOT EXISTS last_draft_version integer NOT NULL DEFAULT 0', ns);
  END LOOP;
END $$;
