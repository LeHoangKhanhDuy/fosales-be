DO $$
DECLARE ns text;
BEGIN
  FOR ns IN SELECT schemaname FROM pg_tables WHERE tablename='orders'
    AND (schemaname='public' OR schemaname ~ '^tenant_[a-f0-9]{32}$')
  LOOP
    EXECUTE format('CREATE TABLE %I.payment_settings (
      store_id uuid PRIMARY KEY REFERENCES public.stores(id) ON DELETE CASCADE,
      bin text NOT NULL, account text NOT NULL, holder text NOT NULL,
      greeting text NOT NULL, background text NOT NULL
    )', ns);
  END LOOP;
END $$;
