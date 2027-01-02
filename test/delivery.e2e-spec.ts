import { sepayFixture } from './sepay-fixture';
import { randomUUID, createHmac } from 'node:crypto';
import { createTestApp, TestClient, TestData } from './support';
import { shippingFee } from '../src/modules/delivery/delivery-maps.service';
import { AppConfig } from '../src/config/app-config';

it('chỉ tính km tròn sau khi trừ quãng đường miễn phí', () => {
  const rate = { price: 5000, freeMeters: 2000 };
  expect(shippingFee(rate, 1500)).toBe(0);
  expect(shippingFee(rate, 2000)).toBe(0);
  expect(shippingFee(rate, 2999)).toBe(0);
  expect(shippingFee(rate, 3000)).toBe(5000);
  expect(shippingFee(rate, 4500)).toBe(10000);
  expect(shippingFee({ price: 5000, freeMeters: 0 }, 2345)).toBe(10000);
  expect(shippingFee({ price: 5000, freeMeters: 1000 }, 2345)).toBe(5000);
});
it('cách ly cửa hàng, nháp, báo phí, COD, chống ghi trùng, hoàn kho', async () => {
  const app = await createTestApp();
  const data = TestData.for(app),
    other = TestData.for(app);
  const storeId = await data.store(),
    db = data.prisma;
  const login = async (d: TestData, role: 'manager' | 'cashier') => {
    const c = new TestClient(app);
    await c.login((await d.user(role)).username);
    return c;
  };
  try {
    const manager = await login(data, 'manager'),
      cashier = await login(data, 'cashier'),
      outside = await login(other, 'manager');
    const origin = 'Điện Biên Phủ, TP HCM',
      address = 'Nguyễn Huệ, TP HCM';
    await db.store.update({ where: { id: storeId }, data: { address: origin } });
    const rate = { price: 5000, freeMeters: 2000 };
    expect((await cashier.call('put', '/deliveries/settings', rate)).status).toBe(403);
    expect((await manager.call('put', '/deliveries/settings', rate)).status).toBe(200);
    const driver = await manager.call('post', '/deliveries/drivers', {
      name: 'Tài xế',
      phone: '0900000000',
      plate: '',
      active: true,
    });
    expect(driver.status).toBe(201);
    const { category, unit } = await data.catalog();
    const p = await data.product(category.id, unit.id);
    await db.product.update({ where: { id: p.id }, data: { price: 100000 } });
    const stock = await db.productStock.create({ data: { storeId, productId: p.id, quantity: 4 } });
    const qty = async () =>
      (
        await db.productStock.findFirstOrThrow({
          where: { storeId: stock.storeId, productId: p.id },
        })
      ).quantity;
    const dto = {
      id: randomUUID(),
      version: 0,
      items: [{ productId: p.id, quantity: 1 }],
      driverId: driver.body.id,
      name: 'Lan',
      address,
      channel: 'zalo',
      payment: 'cash',
      note: '',
      phone: '0900000001',
    };
    expect((await outside.call('put', '/deliveries/draft', dto)).status).toBe(400);
    expect((await cashier.call('put', '/deliveries/draft', dto)).status).toBe(200);
    expect((await cashier.call('put', '/deliveries/draft', dto)).status).toBe(409);
    expect(await qty()).toBe(4);
    expect((await outside.call('get', '/deliveries')).body.total).toBe(0);
    expect((await cashier.call('get', '/deliveries?keyword=lan')).body.total).toBe(1);
    const expires = Date.now() + 30000,
      meters = 4500;
    const signature = createHmac('sha256', app.get(AppConfig).jwtSecret)
      .update(
        JSON.stringify(['delivery-v2', storeId, 5000, 2000, origin, address, meters, expires]),
      )
      .digest('hex');
    const body = {
      ...dto,
      version: 1,
      expectedTotal: 100000,
      proof: { signature, expires, meters },
    };
    expect((await cashier.call('post', '/deliveries', { ...body, address: 'Khác' })).status).toBe(
      409,
    );
    expect(
      (await cashier.call('post', '/deliveries', { ...body, proof: { ...body.proof, meters: 0 } }))
        .status,
    ).toBe(409);
    await manager.call('put', '/deliveries/settings', { ...rate, price: 0 });
    expect((await cashier.call('post', '/deliveries', body)).status).toBe(409);
    await manager.call('put', '/deliveries/settings', rate);
    const order = await cashier.call('post', '/deliveries', body);
    expect(order.body).toMatchObject({
      channel: 'delivery',
      status: 'pending',
      totals: { total: 110000, shippingFee: 10000 },
    });
    await cashier.call('post', '/deliveries', body);
    expect(await qty()).toBe(3);
    expect(
      (await outside.call('patch', '/deliveries/' + dto.id, { status: 'cancelled' })).status,
    ).toBe(409);
    const step = (id: string, status: string) =>
      cashier.call('patch', '/deliveries/' + id, { status });
    expect((await step(dto.id, 'completed')).status).toBe(409);
    expect((await step(dto.id, 'delivering')).status).toBe(200);
    expect((await step(dto.id, 'completed')).body.status).toBe('completed');
    const id = randomUUID();
    expect((await cashier.call('post', '/deliveries', { ...body, id, version: 0 })).status).toBe(
      201,
    );
    expect(await qty()).toBe(2);
    expect((await step(id, 'cancelled')).body.status).toBe('cancelled');
    expect(await qty()).toBe(3);
    expect(
      (await outside.call('patch', '/deliveries/' + dto.id, { status: 'cancelled' })).status,
    ).toBe(409);
    const transferId = randomUUID();
    const transfer = { ...body, id: transferId, version: 0, payment: 'transfer' };
    expect((await cashier.call('post', '/deliveries', transfer)).status).toBe(409);
    expect(await qty()).toBe(3);
    const fixture = sepayFixture(app, data);
    await fixture.enable();
    const sale = await cashier.call('post', '/deliveries', transfer);
    expect(sale.status).toBe(201);
    expect((await step(transferId, 'delivering')).status).toBe(200);
    expect((await step(transferId, 'completed')).body.code).toBe('SEPAY_PENDING');
    const qr = await cashier.call('get', '/payments/orders/' + sale.body.id + '/qr');
    expect(qr.body.amount).toBe(110000);
    expect(await fixture.webhook(qr.body.paymentCode, 110000)).toBe(201);
    expect((await step(transferId, 'cancelled')).status).toBe(409);
    expect((await step(transferId, 'completed')).body.status).toBe('completed');
  } finally {
    await sepayFixture(app, data).clear();
    await db.delivery.deleteMany({ where: { storeId } });
    await db.deliveryRate.deleteMany({ where: { storeId } });
    await db.driver.deleteMany({ where: { storeId } });
    await data.cleanup();
    await other.cleanup();
    await app.close();
  }
}, 30000);
