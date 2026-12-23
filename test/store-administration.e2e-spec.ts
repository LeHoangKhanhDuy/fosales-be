import { createTestApp, TestClient, TestData } from './support';

it('admin tạo được hai vai trò, username không trùng khi tạo đồng thời', async () => {
  const app = await createTestApp();
  const data = TestData.for(app);
  const name = data.run + ' nhân viên';
  try {
    const admin = new TestClient(app);
    await admin.login((await data.user('admin')).username);
    const storeId = await data.store();
    const path = '/stores/' + storeId + '/staff';
    const payload = { name, role: 'cashier', phone: data.phone(100), password: 'Secret123' };
    for (const role of ['manager', 'cashier'] as const) {
      const client = new TestClient(app);
      await client.login((await data.user(role)).username);
      expect((await client.call('post', path, payload)).status).toBe(403);
    }
    expect((await admin.call('post', path, { ...payload, role: 'admin' })).status).toBe(400);
    const responses = await Promise.all([100, 101].map(i => admin.call('post', path, { ...payload, phone: data.phone(i) })));
    const prefix = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date()).replace(/-/g, '');
    const usernames = responses.map(res => {
      expect(res.status).toBe(201);
      expect(res.body).toMatchObject({ storeId, role: 'cashier', username: expect.stringMatching(new RegExp('^' + prefix + '[0-9]{3}$')) });
      expect(res.body).not.toHaveProperty('passwordHash');
      return String(res.body.username);
    }).sort();
    expect(Number(usernames[1])).toBe(Number(usernames[0]) + 1);
    expect((await admin.call('post', path, payload)).status).toBe(409);
    const manager = await admin.call('post', path, { ...payload, phone: data.phone(102), role: 'manager' });
    expect(manager.status).toBe(201);
    expect(manager.body.username).toMatch(/^store\d{4}$/);
    const login = new TestClient(app);
    await login.login(usernames[0], payload.password);
    expect((await login.call('get', '/stores/current')).body.id).toBe(storeId);
  } finally {
    await data.prisma.user.deleteMany({ where: { name, storeId: await data.store() } });
    await data.cleanup();
    await app.close();
  }
});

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
