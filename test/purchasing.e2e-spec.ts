import { randomInt, randomUUID } from 'node:crypto';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { productSearchKey } from '../src/modules/products/products.utils';
import { vnToday } from '../src/modules/purchasing/purchasing.utils';
import { createTestApp, TestClient, TestData } from './support';

const DAY = 86_400_000;

interface Item {
  productId: string;
  orderedQty: number;
  unitCost: number;
  receivedQty: number;
  damagedQty: number;
  packSize: number;
}

interface Order {
  id: string;
  code: string;
  status: string;
  items: Item[];
  history: { label: string }[];
  totals: { subtotal: number; total: number; receivedValue: number };
  cancelReason: string | null;
  draftVersion: number | null;
}

let app: NestFastifyApplication;
let data: TestData;
let manager: TestClient;
let manager2: TestClient;
let cashier: TestClient;
let categoryId = '';
let unitId = '';
let supplierId = '';
let products: { id: string }[] = [];

const tomorrow = () => vnToday(Date.now() + DAY);
const key = () => `e2e-${randomUUID()}`;

const signIn = async (role: 'admin' | 'manager' | 'cashier') => {
  const user = await data.user(role);
  const client = new TestClient(app);
  await client.login(user.username);
  return client;
};

const createSupplier = async (name: string) => {
  const res = await manager.call('post', '/suppliers', {
    name: `${data.run} ${name}`,
    contact: 'Anh Tuấn',
    phone: `03${String(randomInt(10 ** 8)).padStart(8, '0')}`,
    address: '128 Cộng Hòa, Q. Tân Bình',
    categoryIds: [categoryId],
    paymentTermDays: 15,
    email: randomUUID() + '@example.com',
    taxCode: '03' + String(randomInt(10 ** 8)).padStart(8, '0'),
    bankName: 'Test',
    bankHolder: 'TEST',
    bankAccount: '123456789',
  });
  expect(res.status).toBe(201);
  return res.body.id as string;
};

const createProduct = async (name?: string, costPrice: number | null = null, stock = 0) => {
  const product = await data.product(categoryId, unitId);
  const fullName = name ? `${data.run} ${name}` : product.name;
  await data.prisma.product.update({
    where: { id: product.id },
    data: { name: fullName, costPrice, searchKey: productSearchKey(fullName, product.sku) },
  });
  await data.prisma.productStock.create({
    data: { productId: product.id, storeId: await data.store(), quantity: stock },
  });
  await data.prisma.supplierProduct.create({
    data: { supplierId, productId: product.id, unitCost: costPrice ?? 7500 },
  });
  return product;
};

const stockOf = async (productId: string) =>
  (await data.prisma.productStock.findFirstOrThrow({ where: { productId } })).quantity;

it('mở đơn bằng mã đơn hoặc số phiếu giao đã liên kết', async () => {
  const items = [{ productId: products[0].id, orderedQty: 1, unitCost: 1000 }];
  const order = await createOrder(items, { place: true });
  const other = await createOrder(items, { place: true });
  const supplierDocNo = 'PGH-' + randomUUID();
  const scan = (code: string) => manager.call('get', '/purchase-orders/receiving/scan/' + code);
  const bind = (id: string) =>
    manager.call('put', '/purchase-orders/' + id + '/delivery-note', { supplierDocNo });
  const byCode = await scan(order.code);
  expect(byCode.status).toBe(200);
  expect(byCode.body).toMatchObject({ id: order.id, store: { name: expect.any(String) } });
  expect(byCode.body).toHaveProperty('supplierAddress');
  expect((await bind(order.id)).status).toBe(200);
  expect((await bind(other.id)).status).toBe(409);
  expect((await scan(supplierDocNo.slice(0, -1))).status).toBe(404);
  for (const code of [supplierDocNo, order.code]) {
    const found = await scan(code);
    expect(found.status).toBe(200);
    expect(found.body).toMatchObject({ id: order.id, supplierDocNo, items: [items[0]] });
  }
});

const createOrder = async (
  items: { productId: string; orderedQty: number; unitCost: number; packSize?: number }[],
  fields: Record<string, unknown> = {},
  supplier = supplierId,
) => {
  const res = await manager.call('post', '/purchase-orders', {
    supplierId: supplier,
    expectedDate: tomorrow(),
    items,
    ...fields,
  });
  expect(res.status).toBe(201);
  return res.body as Order;
};

const line = (productId: string, scannedQty: number, fields: Record<string, unknown> = {}) => ({
  productId,
  scannedQty,
  damagedQty: 0,
  unitCost: 5000,
  extra: false,
  shortageAction: 'backorder',
  excessAction: 'accept',
  ...fields,
});

const match = (version: number) => ({ headers: { 'If-Match': String(version) } });

const startSession = async (id: string, productId: string) => {
  const res = await manager.call(
    'put',
    '/purchase-orders/' + id + '/receiving',
    draft(productId),
    match(0),
  );
  expect(res.status).toBe(200);
  return res.body.version as number;
};

const receive = (
  id: string,
  lines: object[],
  fields: Record<string, unknown> = {},
  idempotencyKey: string | null = key(),
  client = manager,
  version = 1,
) =>
  client.call(
    'post',
    `/purchase-orders/${id}/receive`,
    { checkIn: { supplierDocNo: 'HD-0001', packageCount: 2, packagingOk: true }, lines, ...fields },
    {
      headers: {
        ...match(version).headers,
        ...(idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {}),
      },
    },
  );

const draft = (productId: string, scannedQty = 0) => ({
  step: 'count',
  checkIn: { supplierDocNo: 'HD-0001', packageCount: 1, packagingOk: true, deliveredBy: '' },
  lines: [{ productId, scannedQty, damagedQty: 0, expectedQty: 10 }],
  scans: [],
  note: '',
  approvedBy: '',
  startedAt: new Date().toISOString(),
});

beforeAll(async () => {
  app = await createTestApp();
  data = TestData.for(app);
  manager = await signIn('manager');
  manager2 = await signIn('manager');
  cashier = await signIn('cashier');
  const catalog = await data.catalog();
  categoryId = catalog.category.id;
  unitId = catalog.unit.id;
  supplierId = await createSupplier('Minh Phát');
  products = [
    await createProduct('Sữa đậu nành Fami', 5000, 10),
    await createProduct(undefined, null, 0),
    await createProduct(undefined, 4000, 0),
  ];
});

afterAll(async () => {
  await data?.cleanup();
  await app?.close();
});

it('lọc danh sách tiếp nhận trước khi phân trang và giữ bước đã lưu đến khi nhập đủ', async () => {
  const product = await createProduct();
  const order = await createOrder([{ productId: product.id, orderedQty: 2, unitCost: 5000 }], {
    place: true,
  });
  const code = 'PGH-' + randomUUID();
  const queue = async () =>
    (
      await manager.call(
        'get',
        `/purchase-orders?receivingOnly=true&tab=all&keyword=${order.code}&pageSize=1`,
      )
    ).body;
  expect(await queue()).toMatchObject({ total: 0, items: [], tabCounts: { all: 0 } });
  expect(
    (
      await manager.call('put', `/purchase-orders/${order.id}/delivery-note`, {
        supplierDocNo: code,
      })
    ).status,
  ).toBe(200);
  expect((await cashier.call('get', `/purchase-orders/receiving/scan/${code}`)).body.id).toBe(
    order.id,
  );
  const url = `/purchase-orders/${order.id}/receiving`;
  const initial = { ...draft(product.id), step: 'check-in' };
  expect(
    (await cashier.call('put', url, initial, { headers: { 'If-Match': '0' } })).body.version,
  ).toBe(1);
  expect(await queue()).toMatchObject({
    total: 1,
    items: [{ id: order.id, receivingStep: 'check-in' }],
  });
  expect(
    (await cashier.call('put', url, draft(product.id, 1), { headers: { 'If-Match': '1' } })).body
      .version,
  ).toBe(2);
  expect(await queue()).toMatchObject({ items: [{ receivingStep: 'count' }] });
  expect(
    (await cashier.call('get', `/purchase-orders/${order.id}`)).body.draftReceipt.lines[0]
      .scannedQty,
  ).toBe(1);
  expect(
    (await receive(order.id, [line(product.id, 2)], {}, key(), cashier, 2)).body.order.status,
  ).toBe('completed');
  expect(await queue()).toMatchObject({
    total: 1,
    items: [{ status: 'completed', receivingStep: null }],
  });
  expect((await cashier.call('get', `/purchase-orders/receiving/scan/${code}`)).status).toBe(404);
});

it('giữ ảnh hàng lỗi trên đúng dòng khi mở lại bản nháp và phiếu nhập', async () => {
  const product = await createProduct();
  const other = await createProduct();
  const order = await createOrder(
    [product, other].map(({ id }) => ({
      productId: id,
      orderedQty: 2,
      unitCost: 5000,
    })),
    { place: true },
  );
  const png = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
    'base64',
  );
  const uploaded = await manager.upload('/uploads/images', png, 'damage.png');
  expect(uploaded.status).toBe(201);
  const damageImageUrl = uploaded.body.url as string;
  const lines = [line(product.id, 2, { damagedQty: 1, damageImageUrl }), line(other.id, 2)];
  const draftPath = '/purchase-orders/' + order.id + '/receiving';
  const saved = await manager.call('put', draftPath, { ...draft(product.id), lines }, match(0));
  expect(saved.status).toBe(200);
  const resumed = await manager.call('get', '/purchase-orders/' + order.id);
  expect(resumed.body.draftReceipt.lines).toEqual(lines);
  const result = await receive(order.id, lines, { approvedBy: 'Quản lý' });
  expect(result.status).toBe(201);
  const detail = await manager.call('get', '/goods-receipts/' + result.body.receipt.id);
  expect(detail.body.lines).toEqual([
    expect.objectContaining({
      productId: product.id,
      damageImageUrl,
      damagedQty: 1,
      acceptedQty: 1,
    }),
    expect.objectContaining({ productId: other.id, damageImageUrl: null, acceptedQty: 2 }),
  ]);
});

describe('Quyền', () => {
  it('cashier → 403', async () => {
    expect((await cashier.call('get', '/purchase-orders')).status).toBe(403);
    expect((await cashier.call('get', '/goods-receipts')).status).toBe(403);
  });
});

describe('Tạo / sửa / đặt / hủy đơn', () => {
  it('vòng đời đơn nháp', async () => {
    const order = await createOrder([
      { productId: products[0].id, orderedQty: 10, unitCost: 5000 },
    ]);
    expect(order).toMatchObject({ status: 'draft', totals: { subtotal: 50000, total: 50000 } });
    expect(order.code).toMatch(/^DH\d{6}-\d{4}$/);
    expect(order.items[0].packSize).toBe(1);

    const updated = await manager.call('patch', `/purchase-orders/${order.id}`, {
      items: [
        { productId: products[0].id, orderedQty: 12, unitCost: 5000, packSize: 6 },
        { productId: products[1].id, orderedQty: 5, unitCost: 2000 },
      ],
      discount: 10000,
      note: '  ',
    });
    expect(updated.status).toBe(200);
    expect(updated.body).toMatchObject({
      discount: 10000,
      note: null,
      totals: { subtotal: 70000, total: 60000 },
    });
    expect(updated.body.items.map((item: Item) => item.packSize)).toEqual([6, 1]);

    const placed = await manager.call('post', `/purchase-orders/${order.id}/place`);
    expect(placed.status).toBe(200);
    expect(placed.body.status).toBe('ordered');
    expect(placed.body.history.map((event: { label: string }) => event.label)).toEqual([
      'Tạo đơn đặt hàng',
      'Cập nhật đơn nháp',
      'Gửi đơn cho nhà cung cấp',
    ]);

    const edit = await manager.call('patch', `/purchase-orders/${order.id}`, { discount: 0 });
    expect(edit.status).toBe(409);
    expect(edit.body).toMatchObject({
      code: 'PURCHASE_INVALID_STATUS',
      details: { status: 'ordered' },
    });

    const cancelled = await manager.call('post', `/purchase-orders/${order.id}/cancel`, {
      reason: 'NCC hết hàng',
    });
    expect(cancelled.status).toBe(200);
    expect(cancelled.body).toMatchObject({ status: 'cancelled', cancelReason: 'NCC hết hàng' });
    expect(
      (await manager.call('post', `/purchase-orders/${order.id}/cancel`, { reason: 'x' })).status,
    ).toBe(409);
  });

  it('place=true gửi đơn ngay', async () => {
    const order = await createOrder(
      [{ productId: products[0].id, orderedQty: 1, unitCost: 1000 }],
      { place: true },
    );
    expect(order.status).toBe('ordered');
  });

  it('validate dữ liệu đơn', async () => {
    const item = { productId: products[0].id, orderedQty: 1, unitCost: 1000 };
    const post = (body: Record<string, unknown>) =>
      manager.call('post', '/purchase-orders', {
        supplierId,
        expectedDate: tomorrow(),
        items: [item],
        ...body,
      });

    expect((await post({ items: [] })).body.code).toBe('PURCHASE_ITEMS_REQUIRED');
    const missing = randomUUID();
    const invalid = await post({ items: [{ ...item, productId: missing }] });
    expect(invalid.status).toBe(400);
    expect(invalid.body).toMatchObject({
      code: 'PURCHASE_PRODUCT_INVALID',
      details: { productIds: [missing] },
    });
    expect((await post({ items: [item, item] })).status).toBe(400);
    expect((await post({ discount: 2000 })).body.code).toBe('PURCHASE_DISCOUNT_INVALID');
    expect((await post({ expectedDate: vnToday(Date.now() - DAY) })).status).toBe(400);
    expect((await post({ supplierId: randomUUID() })).status).toBe(404);

    const suspended = await createSupplier('Tạm ngưng');
    await data.prisma.supplier.update({
      where: { id: suspended },
      data: { status: 'suspended', suspendedUntil: new Date(Date.now() + 10 * DAY) },
    });
    const res = await post({ supplierId: suspended });
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('SUPPLIER_NOT_ACTIVE');
  });
});

describe('Danh sách', () => {
  it('tab counts, keyword không dấu, quá hạn, summary', async () => {
    const supplier = await createSupplier('Danh sách');
    await data.prisma.supplierProduct.createMany({
      data: products.map((product) => ({
        supplierId: supplier,
        productId: product.id,
        unitCost: 5000,
      })),
    });
    const milk = { productId: products[0].id, orderedQty: 2, unitCost: 1000 };
    const other = { productId: products[1].id, orderedQty: 2, unitCost: 1000 };
    await createOrder([milk], {}, supplier);
    const late = await createOrder([other], { place: true }, supplier);
    await createOrder([other], { place: true }, supplier);
    await data.prisma.purchaseOrder.update({
      where: { id: late.id },
      data: { expectedDate: new Date(`${vnToday(Date.now() - 2 * DAY)}T00:00:00.000Z`) },
    });

    const all = await manager.call('get', `/purchase-orders?supplierId=${supplier}&tab=all`);
    expect(all.status).toBe(200);
    expect(all.body.tabCounts).toMatchObject({ all: 3, draft: 1, ordered: 2, open: 2, partial: 0 });

    const open = await manager.call('get', `/purchase-orders?supplierId=${supplier}`);
    expect(open.body.total).toBe(2);
    expect(open.body.items[0].id).toBe(late.id);
    expect(open.body.items[0].overdue).toBe(true);

    const search = await manager.call(
      'get',
      `/purchase-orders?supplierId=${supplier}&tab=all&keyword=${encodeURIComponent('sua dau nanh')}`,
    );
    expect(search.body.total).toBe(1);

    const overdue = await manager.call(
      'get',
      `/purchase-orders?supplierId=${supplier}&overdue=true&tab=all`,
    );
    expect(overdue.body.items.map((item: { id: string }) => item.id)).toEqual([late.id]);

    const summary = await manager.call('get', '/purchase-orders/summary');
    expect(summary.body.overdue).toBeGreaterThanOrEqual(1);
    expect(summary.body.draft).toBeGreaterThanOrEqual(1);
  });

  it('gợi ý hàng sắp hết theo NCC', async () => {
    const res = await manager.call('get', `/purchase-orders/suggestions?supplierId=${supplierId}`);
    expect(res.status).toBe(200);
    const suggestion = res.body.find(
      (item: { productId: string }) => item.productId === products[1].id,
    );
    expect(suggestion).toMatchObject({ orderedQty: 30, unitCost: 7500, packSize: 1 });
  });
});

describe('Sản phẩm cung cấp', () => {
  it('đồng bộ giá vốn từng đơn vị theo NCC ưu tiên và dự phòng', async () => {
    const second = await createSupplier('Đồng bộ giá vốn');
    const { id } = await createProduct('Giá lẻ', 5000);
    const path = '/suppliers/' + second + '/products';
    const price = async () => (await manager.call('get', '/products/' + id)).body.costPrice;
    const terms = { productId: id, unitCost: 12000, packSize: 10, minOrderQty: 1, isPreferred: true, isActive: true };
    expect((await manager.call('post', path, { items: [terms] })).status).toBe(201);
    expect(await price()).toBe(12000);
    await manager.call('patch', path + '/' + id, { unitCost: 11000 });
    expect(await price()).toBe(11000);
    await manager.call('patch', path + '/' + id, { isPreferred: false });
    expect(await price()).toBe(5000);
    expect((await manager.call('get', path)).body[0]).toMatchObject({ costPrice: 5000, unitCost: 11000 });
    await manager.call('patch', path + '/' + id, { unitCost: 0 });
    expect(await price()).toBe(0);
    await manager.call('delete', path + '/' + id);
    expect(await price()).toBe(5000);
  });

  it('chỉ đặt đúng liên kết và kiểm tra lại nháp khi gửi', async () => {
    const id = await createSupplier('Liên kết');
    const product = await createProduct();
    const path = '/suppliers/' + id + '/products';
    const item = { productId: product.id, unitCost: 6000, orderedQty: 4 };
    const order = { supplierId: id, expectedDate: tomorrow(), items: [item] };
    expect((await manager.call('post', '/purchase-orders', order)).body.code).toBe(
      'PRODUCT_NOT_SUPPLIED',
    );
    const terms = {
      productId: product.id,
      unitCost: 6000,
      packSize: 4,
      minOrderQty: 4,
      isPreferred: true,
      isActive: true,
    };
    expect((await cashier.call('post', path, { items: [terms] })).status).toBe(403);
    expect((await manager.call('post', path, { items: [terms] })).status).toBe(201);
    expect((await manager.call('get', path)).body).toMatchObject([
      { id: product.id, unitCost: 6000 },
    ]);
    expect((await manager.call('get', '/products/' + product.id + '/suppliers')).body).toHaveLength(
      2,
    );
    const small = await manager.call('post', '/purchase-orders', {
      ...order,
      items: [{ ...item, orderedQty: 3 }],
    });
    expect(small.body.code).toBe('SUPPLIER_MINIMUM');
    const saved = await manager.call('post', '/purchase-orders', order);
    expect(saved.status).toBe(201);
    const draftUrl = '/purchase-orders/' + saved.body.id;
    expect((await manager.call('patch', path + '/' + product.id, { isActive: false })).status).toBe(
      200,
    );
    expect((await manager.call('patch', draftUrl, { note: 'Cập nhật' })).body.code).toBe(
      'PRODUCT_NOT_SUPPLIED',
    );
    expect((await manager.call('post', draftUrl + '/place')).body.code).toBe(
      'PRODUCT_NOT_SUPPLIED',
    );
    expect((await manager.call('delete', path + '/' + product.id)).status).toBe(200);
    expect((await manager.call('get', draftUrl)).body.items[0].unitCost).toBe(6000);
  });

  it('ưu tiên NCC, làm tròn theo thùng và chuyển sang giá thấp nhất khi bỏ ưu tiên', async () => {
    const id = await createSupplier('Ưu tiên');
    const product = await createProduct();
    const path = '/suppliers/' + id + '/products';
    const row = {
      productId: product.id,
      unitCost: 9000,
      packSize: 12,
      minOrderQty: 40,
      isPreferred: true,
      isActive: true,
    };
    expect((await manager.call('post', path, { items: [row] })).status).toBe(201);
    const key = 'pick' + randomUUID().slice(0, 8);
    const available = await createProduct(key + ' A', 1000, 99999);
    const missing = await createProduct(key + ' B');
    await data.prisma.supplierProduct.deleteMany({ where: { productId: missing.id } });
    const url = '/purchase-orders/order-products?limit=1&keyword=' + key;
    const low = await manager.call('get', url);
    expect(low.body).toMatchObject({
      total: 1,
      items: [{ productId: missing.id, supplierId: null, orderedQty: 0 }],
    });
    const all = await manager.call('get', url + '&scope=all&page=2');
    expect(all.body).toMatchObject({
      total: 2,
      items: [{ productId: available.id, supplierId, orderedQty: 1 }],
    });
    const picker = await manager.call(
      'get',
      '/purchase-orders/order-products?limit=1&keyword=' + encodeURIComponent(product.sku),
    );
    expect(picker.body.items[0]).toMatchObject({
      productId: product.id,
      supplierId: id,
      isPreferred: true,
      orderedQty: 48,
    });
    const suggest = async () => {
      const result = await manager.call('get', '/purchase-orders/suggestions?limit=100');
      return result.body.find((i: { productId: string }) => i.productId === product.id);
    };
    expect(await suggest()).toMatchObject({ supplierId: id, unitCost: 9000, orderedQty: 48 });
    await manager.call('patch', path + '/' + product.id, { isPreferred: false });
    expect(await suggest()).toMatchObject({ supplierId, unitCost: 7500 });
  });
});

describe('Phiên kiểm đếm', () => {
  it('khôi phục quy cách đơn, kiểm tra thùng và lẻ, nhập đúng 51 đơn vị', async () => {
    const { id: productId } = await createProduct();
    const order = await createOrder([{ productId, orderedQty: 51, unitCost: 5000, packSize: 24 }], {
      place: true,
    });
    const url = '/purchase-orders/' + order.id;
    const body = draft(productId, 51);
    const saved = await manager.call(
      'put',
      url + '/receiving',
      {
        ...body,
        lines: [{ ...body.lines[0], packSize: 12 }],
      },
      match(0),
    );
    expect(saved.status).toBe(200);
    expect((await manager.call('get', url)).body.draftReceipt.lines[0]).toMatchObject({
      packSize: 24,
      scannedQty: 51,
    });
    for (const fields of [
      { cartonQty: 2, looseQty: 2 },
      { cartonQty: 1, looseQty: 27 },
      { cartonQty: 2 },
    ]) {
      expect((await receive(order.id, [line(productId, 51, fields)])).status).toBe(400);
    }
    expect(await stockOf(productId)).toBe(0);
    const result = await receive(order.id, [line(productId, 51, { cartonQty: 2, looseQty: 3 })]);
    expect(result.body.receipt.lines[0]).toMatchObject({ scannedQty: 51, acceptedQty: 51 });
    expect(await stockOf(productId)).toBe(51);
  });

  it('khóa phiên, If-Match, tiếp quản, bỏ nháp', async () => {
    const order = await createOrder(
      [{ productId: products[0].id, orderedQty: 10, unitCost: 5000 }],
      { place: true },
    );
    const path = `/purchase-orders/${order.id}/receiving`;

    const first = await manager.call('put', path, draft(products[0].id), match(0));
    expect(first.status).toBe(200);
    expect(first.body).toMatchObject({ version: 1, order: { status: 'receiving' } });

    const second = await manager.call('put', path, draft(products[0].id, 3), {
      headers: { 'If-Match': '1' },
    });
    expect(second.body.version).toBe(2);
    const stale = await manager.call('put', path, draft(products[0].id, 4), {
      headers: { 'If-Match': '1' },
    });
    expect(stale.status).toBe(409);
    expect(stale.body).toMatchObject({
      code: 'PURCHASE_RECEIVING_CONFLICT',
      details: { version: 2 },
    });

    const locked = await manager2.call('put', path, draft(products[0].id), match(2));
    expect(locked.status).toBe(409);
    expect(locked.body.code).toBe('PURCHASE_RECEIVING_LOCKED');
    expect(
      (await receive(order.id, [line(products[0].id, 10)], {}, key(), manager2, 2)).body.code,
    ).toBe('PURCHASE_RECEIVING_LOCKED');

    const takeover = await manager2.call(
      'put',
      `${path}?takeover=true`,
      draft(products[0].id, 5),
      match(2),
    );
    expect(takeover.status).toBe(200);
    expect(takeover.body.version).toBe(3);

    const detail = await manager2.call('get', `/purchase-orders/${order.id}`);
    expect(detail.body.draftReceipt.lines[0].scannedQty).toBe(5);
    expect(detail.body.draftVersion).toBe(3);
    expect(detail.body.history.at(-1).label).toMatch(/^Tiếp quản phiên kiểm đếm/);

    const invalid = await manager2.call('put', path, { step: 'count' });
    expect(invalid.status).toBe(400);

    const discarded = await manager2.call('delete', path, undefined, match(3));
    expect(discarded.status).toBe(200);
    expect(discarded.body).toMatchObject({ status: 'ordered', draftReceipt: null });
  });
});

describe('Nhận hàng', () => {
  it('chặn nhập trực tiếp và thao tác từ phiên cũ kể cả sau khi hủy rồi mở lại', async () => {
    const product = await createProduct();
    const { id } = await createOrder([{ productId: product.id, orderedQty: 1, unitCost: 5000 }], {
      place: true,
    });
    const path = '/purchase-orders/' + id + '/receiving';
    const submit = (version: number) =>
      receive(id, [line(product.id, 1)], {}, key(), manager, version);
    const cancel = (version: number) => manager.call('delete', path, undefined, match(version));
    expect((await submit(1)).status).toBe(409);
    expect((await cancel(1)).status).toBe(409);
    const first = await startSession(id, product.id);
    expect((await manager.call('delete', path)).status).toBe(400);
    expect(
      (
        await manager.call(
          'post',
          '/purchase-orders/' + id + '/receive',
          {
            checkIn: draft(product.id).checkIn,
            lines: [line(product.id, 1)],
          },
          { headers: { 'Idempotency-Key': key() } },
        )
      ).status,
    ).toBe(400);
    const updated = await manager.call('put', path, draft(product.id, 1), match(first));
    expect(updated.status).toBe(200);
    expect((await submit(first)).body.code).toBe('PURCHASE_RECEIVING_CONFLICT');
    expect((await cancel(first)).status).toBe(409);
    expect((await cancel(updated.body.version)).status).toBe(200);
    const next = await startSession(id, product.id);
    expect(next).toBeGreaterThan(updated.body.version);
    expect((await submit(first)).status).toBe(409);
    expect((await cancel(first)).status).toBe(409);
    expect(await stockOf(product.id)).toBe(0);
    expect((await submit(next)).status).toBe(201);
    expect(await stockOf(product.id)).toBe(1);
  });

  it('nhận đủ: tồn kho, giá vốn bình quân, công nợ, idempotency', async () => {
    const [milk, , soap] = products;
    const stockBefore = await stockOf(milk.id);
    const debtBefore = Number(
      (await data.prisma.supplier.findUniqueOrThrow({ where: { id: supplierId } })).debt,
    );
    const order = await createOrder(
      [
        { productId: milk.id, orderedQty: 10, unitCost: 6000 },
        { productId: soap.id, orderedQty: 5, unitCost: 4000 },
      ],
      { place: true },
    );
    await startSession(order.id, milk.id);
    const idem = key();
    expect((await receive(order.id, [line(milk.id, 10)], {}, null)).body.code).toBe(
      'IDEMPOTENCY_KEY_REQUIRED',
    );
    const res = await receive(
      order.id,
      [
        line(milk.id, 10, {
          unitCost: 6000,
          lotNo: 'L1',
          expiryDate: vnToday(Date.now() + 90 * DAY),
        }),
        line(soap.id, 5, { unitCost: 4000 }),
      ],
      {},
      idem,
    );
    expect(res.status).toBe(201);
    const { order: done, receipt } = res.body;
    expect(done.status).toBe('completed');
    expect(receipt).toMatchObject({
      grossValue: 80000,
      discount: 0,
      value: 80000,
      supplierDocNo: 'HD-0001',
    });
    expect(receipt.code).toMatch(/^PN\d{6}-\d{4}$/);
    expect(done.totals.receivedValue).toBe(80000);

    expect(await stockOf(milk.id)).toBe(stockBefore + 10);
    const movement = await data.prisma.stockMovement.findFirstOrThrow({
      where: { productId: milk.id, refCode: receipt.code },
    });
    expect(movement).toMatchObject({
      type: 'import',
      quantity: 10,
      before: stockBefore,
      after: stockBefore + 10,
    });
    expect(movement.note).toMatch(/^Lô L1 · HSD /);

    const milkRow = await data.prisma.product.findUniqueOrThrow({ where: { id: milk.id } });
    expect(milkRow.costPrice).toBe(
      Math.round((stockBefore * 5000 + 10 * 6000) / (stockBefore + 10) / 100) * 100,
    );
    expect(
      (await data.prisma.product.findUniqueOrThrow({ where: { id: soap.id } })).costPrice,
    ).toBe(4000);

    const supplier = await data.prisma.supplier.findUniqueOrThrow({ where: { id: supplierId } });
    expect(Number(supplier.debt)).toBe(debtBefore + 80000);
    const entry = await data.prisma.supplierLedgerEntry.findFirstOrThrow({
      where: { refId: receipt.id },
    });
    expect(entry.dueAt!.getTime() - entry.occurredAt.getTime()).toBe(15 * DAY);

    const replay = await receive(order.id, [line(milk.id, 10)], {}, idem);
    expect(replay.status).toBe(201);
    expect(replay.body.receipt.id).toBe(receipt.id);
    expect(await stockOf(milk.id)).toBe(stockBefore + 10);

    const again = await receive(order.id, [line(milk.id, 1)]);
    expect(again.status).toBe(409);

    const detail = await manager.call('get', `/goods-receipts/${receipt.id}`);
    expect(detail.body).toMatchObject({
      poCode: order.code,
      supplier: { address: '128 Cộng Hòa, Q. Tân Bình' },
    });
    expect(detail.body.lines).toHaveLength(2);
    const list = await manager.call('get', `/goods-receipts?poId=${order.id}`);
    expect(list.body).toMatchObject({ total: 1, items: [{ id: receipt.id, poCode: order.code }] });

    const summary = await manager.call('get', `/suppliers/${supplierId}`);
    expect(summary.body.summary.orderCount).toBeGreaterThanOrEqual(1);
    const top = await manager.call('get', `/suppliers/${supplierId}/top-products`);
    expect(top.body.find((row: { productId: string }) => row.productId === soap.id)).toMatchObject({
      qty: 5,
      value: 20000,
      lastCost: 4000,
    });
    expect((await manager.call('delete', `/suppliers/${supplierId}`)).status).toBe(409);
  });

  it('thiếu + giao bù → partial rồi completed, chiết khấu phân bổ đủ', async () => {
    const [milk] = products;
    const order = await createOrder([{ productId: milk.id, orderedQty: 10, unitCost: 5000 }], {
      place: true,
      discount: 10000,
    });
    await startSession(order.id, milk.id);
    const needApproval = await receive(order.id, [line(milk.id, 6)]);
    expect(needApproval.status).toBe(400);
    expect(needApproval.body).toMatchObject({
      code: 'PURCHASE_APPROVAL_REQUIRED',
      details: { expectedValue: 50000, acceptedValue: 30000 },
    });

    const first = await receive(order.id, [line(milk.id, 6)], { approvedBy: 'Quốc Huy' });
    expect(first.status).toBe(201);
    expect(first.body.order.status).toBe('partial');
    expect(first.body.receipt).toMatchObject({ grossValue: 30000, discount: 6000, value: 24000 });

    const next = await startSession(order.id, milk.id);
    const second = await receive(order.id, [line(milk.id, 4)], {}, key(), manager, next);
    expect(second.status).toBe(201);
    expect(second.body.order.status).toBe('completed');
    expect(second.body.receipt).toMatchObject({ grossValue: 20000, discount: 4000, value: 16000 });
    expect(second.body.order.receipts).toHaveLength(2);
  });

  it('thiếu + hủy phần thiếu → completed, orderedQty giảm', async () => {
    const [milk] = products;
    const order = await createOrder([{ productId: milk.id, orderedQty: 10, unitCost: 5000 }], {
      place: true,
    });
    await startSession(order.id, milk.id);
    const res = await receive(order.id, [line(milk.id, 8, { shortageAction: 'cancel' })], {
      approvedBy: 'Quốc Huy',
    });
    expect(res.status).toBe(201);
    expect(res.body.order.status).toBe('completed');
    expect(res.body.order.items[0]).toMatchObject({ orderedQty: 8, receivedQty: 8 });
  });

  it('thừa nhận / trả, hàng hỏng không vào kho, dòng ngoài đơn', async () => {
    const [milk, extra] = products;
    const accept = await createOrder([{ productId: milk.id, orderedQty: 10, unitCost: 5000 }], {
      place: true,
    });
    await startSession(accept.id, milk.id);
    const accepted = await receive(accept.id, [line(milk.id, 12)], { approvedBy: 'Quốc Huy' });
    expect(accepted.body.receipt.lines[0]).toMatchObject({ acceptedQty: 12, returnedQty: 0 });
    expect(accepted.body.order.status).toBe('completed');

    const order = await createOrder([{ productId: milk.id, orderedQty: 10, unitCost: 5000 }], {
      place: true,
    });
    await startSession(order.id, milk.id);
    const [milkBefore, extraBefore] = [await stockOf(milk.id), await stockOf(extra.id)];
    const res = await receive(
      order.id,
      [
        line(milk.id, 12, { damagedQty: 2, excessAction: 'return' }),
        line(extra.id, 3, { extra: true, unitCost: 7000 }),
      ],
      { approvedBy: 'Quốc Huy' },
    );
    expect(res.status).toBe(201);
    expect(res.body.receipt.lines[0]).toMatchObject({
      expectedQty: 10,
      acceptedQty: 8,
      damagedQty: 2,
      returnedQty: 2,
    });
    expect(res.body.receipt.grossValue).toBe(8 * 5000 + 3 * 7000);
    expect(await stockOf(milk.id)).toBe(milkBefore + 8);
    expect(await stockOf(extra.id)).toBe(extraBefore + 3);
    expect(res.body.order.status).toBe('partial');
    expect(res.body.order.items[1]).toMatchObject({
      productId: extra.id,
      orderedQty: 3,
      receivedQty: 3,
    });

    const reopened = await startSession(order.id, milk.id);
    const outside = await receive(order.id, [line(randomUUID(), 1)], {}, key(), manager, reopened);
    expect(outside.body.code).toBe('PURCHASE_LINE_INVALID');
    expect(
      (await receive(order.id, [line(milk.id, 0)], {}, key(), manager, reopened)).body.code,
    ).toBe('PURCHASE_RECEIVE_EMPTY');
    expect(
      (await receive(order.id, [line(milk.id, 1, { damagedQty: 2 })], {}, key(), manager, reopened))
        .status,
    ).toBe(400);
  });

  it('2 request nhận đồng thời chỉ 1 thành công', async () => {
    const [milk] = products;
    const order = await createOrder([{ productId: milk.id, orderedQty: 5, unitCost: 5000 }], {
      place: true,
    });
    const before = await stockOf(milk.id);
    await startSession(order.id, milk.id);
    const results = await Promise.all([
      receive(order.id, [line(milk.id, 5)]),
      receive(order.id, [line(milk.id, 5)], {}, key(), manager.clone()),
    ]);
    expect(results.map((res) => res.status).sort()).toEqual([201, 409]);
    expect(await stockOf(milk.id)).toBe(before + 5);
  });
});
