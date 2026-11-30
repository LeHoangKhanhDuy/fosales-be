ALTER TABLE "purchase_orders" ADD COLUMN "supplier_doc_no" VARCHAR(50);
CREATE UNIQUE INDEX "purchase_orders_store_id_supplier_doc_no_key"
  ON "purchase_orders" ("store_id", "supplier_doc_no");
