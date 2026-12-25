DO $$
DECLARE ns text;
BEGIN
  FOR ns IN SELECT schemaname FROM pg_tables WHERE tablename='orders'
    AND (schemaname='public' OR schemaname ~ '^tenant_[a-f0-9]{32}$')
  LOOP
    EXECUTE format('ALTER TABLE %I.orders ADD COLUMN shipping_fee integer NOT NULL DEFAULT 0', ns);
    EXECUTE format('CREATE TABLE %I.delivery_rates (
      store_id uuid PRIMARY KEY REFERENCES public.stores(id), free_meters integer NOT NULL CHECK(free_meters >= 0),
      price integer NOT NULL CHECK(price >= 0)
    )', ns);
    EXECUTE format('CREATE TABLE %I.drivers (
      id uuid PRIMARY KEY, store_id uuid NOT NULL REFERENCES public.stores(id),
      name text NOT NULL, phone text NOT NULL, plate text NOT NULL, active boolean NOT NULL DEFAULT true,
      UNIQUE(store_id,phone)
    )', ns);
    EXECUTE format('CREATE TABLE %1$I.deliveries (
      id uuid PRIMARY KEY, store_id uuid NOT NULL REFERENCES public.stores(id),
      driver_id uuid REFERENCES %1$I.drivers(id), order_id uuid UNIQUE REFERENCES %1$I.orders(id),
      status text NOT NULL, payload jsonb NOT NULL, meters integer, fee integer,
      created_at timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at timestamp(3) NOT NULL,
      version integer NOT NULL DEFAULT 1
    )', ns);
    EXECUTE format('CREATE INDEX deliveries_store_id_created_at_idx ON %I.deliveries(store_id,created_at)',ns);
  END LOOP;
END $$;
