import { syncProductCosts } from './sync-product-costs';
import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { AppException } from '../../common/app-exception';
import { SupplierErrors } from './suppliers.errors';
import type { LinkProductsDto, UpdateSupplyDto } from './dto/supplier-product.dto';

@Injectable()
export class SupplierProductsService {
  constructor(private readonly db: PrismaService) {}

  async list(supplierId: string, storeId: string) {
    const rows = await this.db.supplierProduct.findMany({
      where: { supplierId, product: { deletedAt: null } },
      orderBy: { product: { name: 'asc' } },
      include: {
        product: {
          select: {
            id: true,
            sku: true,
            name: true,
            barcode: true,
            price: true,
            costPrice: true,
            categoryId: true,
            image: true,
            imageFit: true,
            status: true,
            minStock: true,
            unit: { select: { name: true } },
            stocks: { where: { storeId }, select: { quantity: true } },
          },
        },
      },
    });
    return rows.map(
      ({
        product: { unit, stocks, ...product },
        unitCost,
        packSize,
        minOrderQty,
        isPreferred,
        isActive,
      }) => ({
        ...product,
        barcode: product.barcode ?? '',
        categoryId: product.categoryId ?? '',
        stock: stocks[0]?.quantity ?? 0,
        unit: unit?.name ?? '',
        unitCost,
        packSize,
        minOrderQty,
        isPreferred,
        isActive,
      }),
    );
  }

  suppliers(productId: string) {
    return this.db.supplierProduct.findMany({
      where: { productId },
      include: { supplier: { select: { name: true, code: true, status: true } } },
      orderBy: [{ isPreferred: 'desc' }, { unitCost: 'asc' }],
    });
  }

  private async lock(tx: Prisma.TransactionClient, supplierId: string, ids: string[]) {
    const supplier = await tx.supplier.findUnique({
      where: { id: supplierId },
      select: { id: true },
    });
    if (!supplier) throw SupplierErrors.notFound();
    const rows = await tx.$queryRaw<
      { id: string }[]
    >`SELECT id FROM products WHERE id = ANY(${ids}::uuid[]) AND deleted_at IS NULL ORDER BY id FOR UPDATE`;
    if (rows.length !== ids.length)
      throw new AppException(400, 'INVALID_PRODUCTS', 'Sản phẩm không tồn tại hoặc đã bị xóa');
  }

  link(supplierId: string, items: LinkProductsDto['items']) {
    return this.db.$transaction(async (tx) => {
      const ids = items.map((i) => i.productId);
      await this.lock(tx, supplierId, ids);
      if (await tx.supplierProduct.count({ where: { supplierId, productId: { in: ids } } }))
        throw new AppException(
          409,
          'ALREADY_LINKED',
          'Sản phẩm đã được liên kết, vui lòng tải lại',
        );
      const preferred = items.filter((i) => i.isPreferred && i.isActive).map((i) => i.productId);
      if (preferred.length)
        await tx.supplierProduct.updateMany({
          where: { productId: { in: preferred }, isPreferred: true },
          data: { isPreferred: false },
        });
      const result = await tx.supplierProduct.createMany({
        data: items.map((i) => ({ ...i, supplierId, isPreferred: i.isPreferred && i.isActive })),
      });
      await syncProductCosts(tx, ids);
      return result;
    });
  }

  change(supplierId: string, productId: string, patch?: UpdateSupplyDto) {
    return this.db.$transaction(async (tx) => {
      await this.lock(tx, supplierId, [productId]);
      const where = { supplierId_productId: { supplierId, productId } };
      const current = await tx.supplierProduct.findUnique({ where });
      if (!current) throw new AppException(404, 'LINK_MISSING', 'Không tìm thấy liên kết sản phẩm');
      if (!patch) {
        const removed = await tx.supplierProduct.delete({ where });
        await syncProductCosts(tx, [productId]);
        return removed;
      }
      const isPreferred =
        (patch.isActive ?? current.isActive) && (patch.isPreferred ?? current.isPreferred);
      if (isPreferred)
        await tx.supplierProduct.updateMany({
          where: { productId, isPreferred: true },
          data: { isPreferred: false },
        });
      const updated = await tx.supplierProduct.update({ where, data: { ...patch, isPreferred } });
      await syncProductCosts(tx, [productId]);
      return updated;
    });
  }
}
