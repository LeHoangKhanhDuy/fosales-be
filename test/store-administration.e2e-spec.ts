import { createTestApp, TestClient, TestData } from './support';

it('phân công nhân sự giữa hai cửa hàng và giới hạn quyền của quản lý', async () => {
  const app = await createTestApp();
  const data = TestData.for(app);
  const branchCode = data.run + '-2';
  try {
    const admin = new TestClient(app);
    const manager = new TestClient(app);
    const clerk = new TestClient(app);
    const home = await data.store();
    const employee = await data.user('cashier');
    await admin.login((await data.user('admin')).username);
    const supervisor = await data.user('manager');
    await manager.login(supervisor.username);
    await clerk.login(employee.username);
    const branch = await admin.call('post', '/stores', { code: branchCode, name: 'Cửa hàng hai' });
    expect(branch.status).toBe(201);
    const other = branch.body.id;
    expect((await admin.call('patch', '/stores/' + other, { code: branchCode, name: 'Chi nhánh hai' })).status).toBe(200);
    expect((await clerk.call('get', '/stores')).status).toBe(403);
    expect((await manager.call('get', '/stores')).body.map((s: {id: string}) => s.id)).toEqual([home]);
    expect((await manager.call('get', '/stores/' + other + '/staff')).status).toBe(403);
    const staffPath = '/stores/' + home + '/staff';
    expect((await manager.call('get', staffPath)).body.map((s: {id: string}) => s.id)).toEqual([employee.id]);
    const path = staffPath + '/' + employee.id;
    expect((await manager.call('patch', path, { name: 'Tên mới' })).status).toBe(200);
    expect((await manager.call('patch', path, { role: 'manager' })).status).toBe(403);
    expect((await manager.call('patch', path, { storeId: other })).status).toBe(403);
    expect((await manager.call('patch', staffPath + '/' + supervisor.id, { name: 'Đổi tên' })).status).toBe(404);
    const moved = await admin.call('patch', path, { role: 'manager', storeId: other });
    expect(moved.body).toMatchObject({ role: 'manager', storeId: other, id: employee.id });
    expect((await clerk.call('get', '/stores/current')).status).toBe(401);
    expect((await manager.call('patch', path, { name: 'Khác cửa hàng' })).status).toBe(404);
    await clerk.login(employee.username);
    expect((await clerk.call('get', '/stores/current')).body.id).toBe(other);
  } finally {
    await data.cleanup();
    await data.prisma.store.deleteMany({ where: { code: branchCode } });
    await app.close();
  }
});
