DO $$
DECLARE ns text;
BEGIN
  FOR ns IN SELECT schemaname FROM pg_tables WHERE tablename='suppliers'
    AND (schemaname='public' OR schemaname ~ '^tenant_[a-f0-9]{32}$')
  LOOP
    EXECUTE format('CREATE TABLE %1$I.supplier_products (
      supplier_id uuid NOT NULL REFERENCES %1$I.suppliers(id) ON DELETE CASCADE ON UPDATE CASCADE,
      product_id uuid NOT NULL REFERENCES %1$I.products(id) ON DELETE CASCADE ON UPDATE CASCADE,
      unit_cost integer NOT NULL CHECK (unit_cost >= 0),
      pack_size integer NOT NULL DEFAULT 1 CHECK (pack_size > 0),
      min_order_qty integer NOT NULL DEFAULT 1 CHECK (min_order_qty > 0),
      is_preferred boolean NOT NULL DEFAULT false,
      is_active boolean NOT NULL DEFAULT true,
      created_at timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (supplier_id,product_id)
    )',ns);
    EXECUTE format('CREATE INDEX supplier_products_product_id_idx ON %I.supplier_products(product_id)',ns);
    EXECUTE format('CREATE UNIQUE INDEX supplier_products_preferred ON %I.supplier_products(product_id) WHERE is_preferred',ns);
    EXECUTE format('INSERT INTO %1$I.supplier_products(supplier_id,product_id,unit_cost,pack_size)
      SELECT DISTINCT ON (po.supplier_id,i.product_id) po.supplier_id,i.product_id,i.unit_cost,i.pack_size
      FROM %1$I.purchase_order_items i JOIN %1$I.purchase_orders po ON po.id=i.po_id
      WHERE po.placed_at IS NOT NULL AND po.status<>''cancelled'' AND i.ordered_qty>0
      ORDER BY po.supplier_id,i.product_id,po.placed_at DESC,po.id',ns);
  END LOOP;
END $$;
