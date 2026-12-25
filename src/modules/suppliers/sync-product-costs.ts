import type { Prisma } from '@prisma/client';

export async function supplierProductIds(tx: Prisma.TransactionClient, supplierId: string) {
  const rows = await tx.$queryRaw<{ id: string }[]>`
    SELECT p.id FROM products p JOIN supplier_products sp ON sp.product_id = p.id
    WHERE sp.supplier_id = ${supplierId}::uuid AND p.deleted_at IS NULL
    ORDER BY p.id FOR UPDATE OF p`;
  return rows.map(({ id }) => id);
}

export async function syncProductCosts(tx: Prisma.TransactionClient, ids: string[]) {
  if (!ids.length) return;
  await tx.$executeRaw`
    WITH chosen AS (
      SELECT DISTINCT ON (sp.product_id) sp.product_id, sp.unit_cost
      FROM supplier_products sp JOIN suppliers s ON s.id = sp.supplier_id
      WHERE sp.product_id = ANY(${ids}::uuid[]) AND sp.is_active AND s.status = 'active'
      ORDER BY sp.product_id, sp.is_preferred DESC, sp.unit_cost, s.code
    )
    UPDATE products p SET cost_price = chosen.unit_cost, updated_at = NOW()
    FROM chosen WHERE p.id = chosen.product_id AND p.deleted_at IS NULL
      AND p.cost_price IS DISTINCT FROM chosen.unit_cost`;
}
