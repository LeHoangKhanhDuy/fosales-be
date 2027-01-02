require('dotenv/config');
process.env.LOG_LEVEL = 'silent';
const assert = require('node:assert/strict');
const { PrismaClient } = require('@prisma/client');
assert.ok(['localhost', '127.0.0.1'].includes(new URL(process.env.DATABASE_URL).hostname));
process.env.STORAGE_DRIVER = 'local';
const db = new PrismaClient();
const name = 'fosales_qa_' + require('node:crypto').randomBytes(6).toString('hex');
process.env.UPLOAD_DIR = require('node:path').resolve('tmp', name);
async function main() {
  await db.$executeRawUnsafe('CREATE DATABASE ' + name);
  let app;
  try {
    const u = new URL(process.env.DATABASE_URL);
    u.pathname = '/' + name;
    process.env.DATABASE_URL = u.href;
    const exec = require('node:child_process').execFileSync;
    exec(process.execPath, ['node_modules/prisma/build/index.js', 'migrate', 'deploy'], {
      stdio: 'pipe',
    });
    process.env.SUPER_ADMIN_PASSWORD = require('node:crypto').randomUUID();
    exec(process.execPath, [
      '-r',
      'ts-node/register/transpile-only',
      'prisma/create-super-admin.ts',
    ]);
    const setup = require('../dist/app.setup');
    const config = require('../dist/config/app-config').loadConfig();
    app = await require('@nestjs/core').NestFactory.create(
      require('../dist/app.module').AppModule,
      setup.createAdapter(config),
      { rawBody:true, logger: ['error'], abortOnError: false },
    );
    await setup.configureApp(app, config);
    await app.init();
    async function request(path, session, body, status, method = body ? 'POST' : 'GET', retry = true) {
      const r = await app.inject({
        method,
        url: '/api/' + path,
        headers: { origin: 'http://localhost:5173', ...session },
        payload: body,
      });
      if (retry && path === 'auth/login' && r.statusCode === 429) {
        await new Promise(resolve => setTimeout(resolve, (r.json().retryAfter + 1) * 1000));
        return request(path, session, body, status, method, false);
      }
      console.log(path, r.statusCode);
      if (status ? status !== r.statusCode : r.statusCode >= 400) throw Error(r.body.slice(0, 500));
      return path === 'auth/login'
        ? {
            cookie: r.cookies.map((c) => c.name + '=' + c.value).join('; '),
            'x-csrf-token': r.json().csrfToken,
          }
        : r.json();
    }
    const root = await request('auth/login', null, {
      username: 'superadmin',
      password: process.env.SUPER_ADMIN_PASSWORD,
    });
    assert.deepEqual(await request('platform', root), []);
    await request('products', root, null, 403);
    assert.deepEqual(await request('platform/plans', root), []);
    const planData = {
      name: 'Dùng thử',
      price: 0,
      billingCycle: 'free',
      active: true,
    };
    await request('platform/plans', root, { ...planData, startDate: '2032-01-01' }, 400);
    await request('platform/plans', root, { ...planData, endDate: '2030-02-30' }, 400);
    const plan = await request('platform/plans', root, planData, 201);
    for (const billingCycle of ['monthly', 'yearly']) {
      const row = await request(
        'platform/plans',
        root,
        { name: billingCycle, billingCycle, active: true, price: 150000 },
        201,
      );
      assert.equal(row.billingCycle, billingCycle);
    }
    const clients = [];
    for (const i of [1, 2]) {
      const data = {
        name: 'Company ' + i,
        email: 'test' + i + '@example.com',
        plan: 'Dùng thử',
        startDate: '2020-01-01',
        expires: '2030-12-31',
        active: true,
      };
      await request('platform/companies', root, data, 400);
      const auth =
        i === 1
          ? { username: '7', password: '123456' }
          : { username: '2 Cửa hàng @', password: 'x' };
      const { id } = await request('platform/companies', root, {
        ...data,
        ...auth,
        phone: '098765432' + i,
      });
      const s = await request('auth/login', null, auth);
      assert.deepEqual(await request('stores', s), []);
      await request('orders', s, null, 403);
      await request('products', s);
      await request('products/stats', s);
      await request('categories', s);
      await request('units', s);
      const group = await request('categories', s, { name: 'Food' });
      const pack = await request('units', s, { name: 'Pack' });
      const entry = {
        name: 'Coffee',
        categoryId: group.id,
        unitId: pack.id,
        price: 15000,
        costPrice: 0,
        barcode: '9780306406157',
        image: '/api/uploads/files/coffee.webp',
      };
      await request('products', s, { ...entry, initialStock: 1 }, 400);
      const product = await request('products', s, entry, 201);
      assert.equal(product.stock, 0);
      const branchLogin =
        i === 1 ? { username: 'FTM  @ 1', password: '!' } : { username: '9', password: '123456' };
      const input = {
        name: 'Store ' + i,
        code: 'S' + i,
        address: 'Address ' + i,
        phone: '091234567' + i,
        ...branchLogin,
      };
      if (i === 1) {
        for (const invalid of [
          { username: '   ' },
          { password: '   ' },
          { username: 'a'.repeat(65) },
          { password: 'a'.repeat(129) },
          { name: ' x ' },
          { address: ' ' },
          { code: ' ' },
          { phone: '123' },
        ])
          await request('stores', s, { ...input, ...invalid }, 400);
        await request('stores', s, { ...input, phone: '0987654321' }, 409);
      }
      await request('stores', s, { ...input, username: '7' }, 409);
      assert.deepEqual(await request('stores', s), []);
      const store = await request('stores', s, input, 201);
      assert.equal(store.address, input.address);
      const managerSession = await request('auth/login', null, branchLogin);
      const managerUser = await request('auth/me', managerSession);
      assert.equal(managerUser.role, 'manager');
      const [shared] = await request('products/sellable', managerSession);
      assert.equal(shared.id, product.id);
      assert.equal(shared.stock, 0);
      await request('products/bulk-delete', s, { ids: [product.id] }, 200);
      assert.equal(managerUser.storeId, store.id);
      await request('stores', managerSession, input, 403);
      const update = {
        name: store.name,
        code: store.code,
        address: 'New address',
        manager: { id: managerUser.id, name: 'Manager', phone: input.phone },
      };
      await request('stores/' + store.id, s, update, 200, 'PATCH');
      assert.equal((await request('auth/me', managerSession)).name, 'Manager');
      await request(
        'stores/' + store.id,
        s,
        {
          ...update,
          address: 'Wrong',
          manager: { ...update.manager, id: (await request('auth/me', s)).id },
        },
        404,
        'PATCH',
      );
      assert.equal((await request('stores', s))[0].address, update.address);
      await request(
        'stores/' + store.id + '/staff/' + managerUser.id,
        s,
        { newPassword: 'Other123' },
        200,
        'PATCH',
      );
      await request('auth/me', managerSession, null, 401);
      await request('auth/login', null, { username: branchLogin.username, password: 'Other123' });
      assert.equal((await request('auth/me', s)).storeId, store.id);
      clients.push({ s, store, id, data,entry });
      await request('platform', s, null, 403);
      assert.equal((await request('stores', s)).length, 1);
      await request('products', s);
      assert.deepEqual(await request('products/sellable', s), []);
      assert.equal((await request('categories?withCount=true&status=active', s))[0].id, group.id);
      await request('orders', s);
      await request('customers', s);
      await request('units', s, { name: 'Test' + i });
    }
    const [a, b] = clients;
    const planEndpoint='platform/plans/'+plan.id;
    const paymentMethods=['cash','transfer'];
    await request(planEndpoint,root,{...planData,productLimit:1,staffLimit:1,storeLimit:1,disabledFeatures:['suggestions','purchasing']},200,'PATCH');
    await request('purchase-orders',a.s,null,403);
    await request('purchase-orders?receivingOnly=true',a.s);
    for(const {s,entry} of clients){
      const me=await request('auth/me',s);
      assert.deepEqual(me.reachedLimits.sort(),['staffLimit','storeLimit']);
      const results=await Promise.all(['9780306406164','9780306406171'].map(barcode=>app.inject({
        method:'POST',url:'/api/products',headers:{origin:'http://localhost:5173',...s},payload:{...entry,name:'Item '+barcode,barcode}
      })));
      assert.deepEqual(results.map(r=>r.statusCode).sort(),[201,403]);
      assert.equal(results.find(r=>r.statusCode===403).json().code,'PLAN_LIMIT');
      const id=results.find(r=>r.statusCode===201).json().id;
      await request('products/bulk-delete',s,{ids:[id]},200);
    }
    await request(planEndpoint,root,{...planData,disabledFeatures:[],staffLimit:null,storeLimit:null,productLimit:null},200,'PATCH');
    await request(planEndpoint,root,{...planData,disabledFeatures:['unknown']},400,'PATCH');
    await request(planEndpoint,root,{...planData,productLimit:-1},400,'PATCH');
    await request(planEndpoint,root,{...planData,disabledFeatures:['delivery','promotions','reports'],monthlyOrderLimit:0},200,'PATCH');
    for(const {s} of clients){
      const me=await request('auth/me',s);
      assert.ok(me.reachedLimits.includes('monthlyOrderLimit'));
      for(const url of ['deliveries/drivers','statistics/revenue','promotions']){
        assert.equal((await request(url,s,null,403)).code,'FEATURE_DISABLED');
      }
      const result=await request('orders',{...s,'idempotency-key':require('node:crypto').randomUUID()},{
        items:[{productId:require('node:crypto').randomUUID(),quantity:1}],
        payments:[{method:'cash',tendered:1000}],expectedTotal:1000
      },403);
      assert.equal(result.code,'PLAN_LIMIT');
    }
    await request(planEndpoint,root,{...planData,disabledFeatures:[],monthlyOrderLimit:null},200,'PATCH');
    assert.equal(plan.paymentMethods.length,4);
    for(const invalid of [[],['invalid'],['cash','cash']]){
      await request(planEndpoint,root,{...planData,paymentMethods:invalid},400,'PATCH');
    }
    await request(planEndpoint,root,{...planData,paymentMethods},200,'PATCH');
    for(const {s} of clients){
      assert.deepEqual((await request('stores/current/payment',s)).paymentMethods,paymentMethods);
      for(const method of ['card','ewallet']){
        const blocked=await request('orders',{...s,'idempotency-key':require('node:crypto').randomUUID()},{
          items:[{productId:require('node:crypto').randomUUID(),quantity:1}],
          payments:[{method:'cash',tendered:1000},{method,amount:1000}],expectedTotal:2000
        },403);
        assert.equal(blocked.code,'PLAN_PAYMENT_DISABLED');
      }
    }
    await request(planEndpoint,root,{...planData,paymentMethods:['cash'],disabledFeatures:['display']},200,'PATCH');
    assert.equal((await request('auth/me',a.s)).qrEnabled,false);
    await request('payments/banks',a.s,null,403);
    await request(planEndpoint,root,{...planData,paymentMethods,disabledFeatures:[]},200,'PATCH');
    const paymentPath = 'stores/current/payment';
    const settings = { bin: '970436', account: '123456789', holder: 'QA', greeting: '', background: '' };
    await request(paymentPath, a.s, { ...settings, bin: 'bad' }, 400, 'PATCH');
    await request(paymentPath, a.s, settings, 200, 'PATCH');
    assert.equal((await request(paymentPath, a.s)).paymentSettings.account, settings.account);
    assert.equal((await request(paymentPath, b.s)).paymentSettings, null);
    await request(paymentPath + '?storeId=' + a.store.id, b.s, settings, 404, 'PATCH');
    const tenantUrl = new URL(process.env.DATABASE_URL);
    tenantUrl.searchParams.set('schema', 'tenant_' + a.id.replaceAll('-', ''));
    const companyDb = new PrismaClient({ datasourceUrl: tenantUrl.href });
    try {
      const order = await companyDb.order.create({
        data: {
          code: 'HD261230-0001', storeId: a.store.id, cashierId: (await request('auth/me', a.s)).id,
          status: 'pending', subtotal: 6000, total: 6000, paidTotal: 0, changeAmount: 0,
          productDiscount: 0, orderDiscount: 0, memberDiscount: 0, voucherDiscount: 0, pointsDiscount: 0,
          payments: { create: { method: 'transfer', amount: 6000, status: 'pending' } },
        },
      });
      config.sepayStores[a.store.id]={...settings,secret:require('node:crypto').randomUUID(),gateway:'Vietcombank'};
 const payment=await companyDb.orderPayment.findFirstOrThrow({where:{orderId:order.id}});
 await require('../dist/modules/payments/sepay-intent').createIntent(companyDb,a.store.id,config.sepayStores[a.store.id],order.id,payment);
 const qrPath = 'payments/orders/' + order.id + '/qr';
      const qr = await request(qrPath, a.s);
      assert.equal(qr.recipient.account, settings.account);
      assert.equal(qr.amount, 6000);
      assert.match(qr.paymentCode,/^FS[0-9A-F]{16}$/);
 assert.ok(qr.payload.includes(qr.paymentCode));
 const timestamp=String(Math.floor(Date.now()/1000));
 const payload=JSON.stringify({id:123456,gateway:'Vietcombank',accountNumber:settings.account,transferType:'in',transferAmount:6000,content:qr.paymentCode,transactionDate:new Date(Date.now()+7*3600000).toISOString().slice(0,19).replace('T',' ')});
 const signature='sha256='+require('node:crypto').createHmac('sha256',config.sepayStores[a.store.id].secret).update(timestamp+'.'+payload).digest('hex');
 const hook=await app.inject({method:'POST',url:'/api/payments/sepay/'+a.store.id,payload,headers:{'content-type':'application/json','x-sepay-signature':signature,'x-sepay-timestamp':timestamp}});
 assert.equal(hook.statusCode,201); assert.equal((await companyDb.order.findUnique({where:{id:order.id}})).status,'completed');
      await request(qrPath, b.s, null, 404);
    } finally {
      await companyDb.$disconnect();
    }
    {
      const category = await request('categories', a.s, { name: 'Drinks' });
      const unit = await request('units', a.s, { name: 'Bottle' });
      const product = await request(
        'products',
        a.s,
        {
          name: 'Water',
          categoryId: category.id,
          unitId: unit.id,
          price: 10000,
          costPrice: 7000,
          barcode: '4006381333931',
          image: '/api/uploads/files/product.webp',
          initialStock: 12,
        },
        201,
      );
      const login = { username: 'branch3', password: 'Testing123' };
      const store = await request('stores', a.s, {
        name: 'Second branch',
        code: 'S3',
        address: 'Address',
        phone: '0987654323',
        ...login,
      });
      const branch = await request('auth/login', null, login);
      const staffPath = 'stores/' + store.id + '/staff';
      const input = { name: 'Employee', phone: '0987654324', password: 'Testing123' };
      await request(staffPath, a.s, { ...input, role: 'manager' }, 400);
      const employee = await request(staffPath, a.s, { ...input, role: 'cashier' }, 201);
      assert.equal(employee.role, 'cashier');
      const cashier = await request('auth/login', null, {
        username: employee.username,
        password: input.password,
      });
      for (const endpoint of [
        'products',
        'products/stats',
        'products/options',
        'products/' + product.id,
        'categories',
        'categories?status=inactive',
        'units',
        'inventory',
        'suppliers',
        'customers',
        'promotions',
        'orders/today',
        'orders/stats',
        'statistics/revenue',
        'statistics/revenue/report',
        'stores',
        'purchase-orders',
        'purchase-orders/summary',
        'goods-receipts',
      ])
        await request(endpoint, cashier, null, 403);
      await request('stores/current', cashier, { name: 'Denied' }, 403, 'PATCH');
      for (const endpoint of [
        'returns',
        'products/sellable',
        'categories?status=active',
        'stores/current',
        'orders',
        'membership',
        'products/options?ids=' + product.id,
      ])
        await request(endpoint, cashier, null, 200);
      await request('purchase-orders/receiving/scan/MISSING', cashier, null, 404);
      await request('purchase-orders/' + product.id, cashier, null, 404);
      await request('returns/' + product.id, cashier, null, 404);
      await request('orders/' + product.id + '/returns', cashier, {}, 400);
      await request(staffPath + '/' + employee.id, a.s, { role: 'manager' }, 400, 'PATCH');
      assert.deepEqual(
        (await request(staffPath, branch)).map((row) => row.id),
        [employee.id],
      );
      const staff = await request('stores/staff', a.s);
      assert.deepEqual(
        staff.map((row) => row.storeId).sort(),
        [a.store.id, store.id, store.id].sort(),
      );
      await request('stores/staff', branch, null, 403);
      assert.equal((await request('stores/staff', b.s)).length, 1);
      const [item] = await request('products/sellable', branch);
      for (const field of ['id', 'barcode', 'categoryId', 'unitId', 'price', 'image']) {
        assert.equal(item[field], product[field], field);
      }
      assert.equal(item.stock, 0);
      assert.equal((await request('products', branch)).items[0].id, product.id);
      const path = 'products/' + product.id;
      await app.listen(0, '127.0.0.1');
      const origin = await app.getUrl();
      const controller = new AbortController();
      try {
        const response = await fetch(origin + '/api/products/events', {
          headers: { cookie: branch.cookie },
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(15000)]),
        });
        assert.equal(response.status, 200);
        const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
        let buffer = '';
        async function event() {
          while (!buffer.includes('\n\n')) {
            const { done, value } = await reader.read();
            assert.ok(!done);
            buffer += value;
          }
          const end = buffer.indexOf('\n\n');
          const message = buffer.slice(0, end);
          buffer = buffer.slice(end + 2);
          return message;
        }
        assert.match(await event(), /data: ready/);
        await request('units', b.s, { name: 'Other company' });
        const next = event();
        const quiet = new Promise((resolve) => setTimeout(() => resolve('quiet'), 250));
        assert.equal(await Promise.race([next, quiet]), 'quiet');
        await request(path, a.s, { price: 11000 }, 200, 'PATCH');
        assert.match(await next, /data: changed/);
        const added = await request(
          'products',
          a.s,
          {
            name: 'Juice',
            categoryId: category.id,
            unitId: unit.id,
            price: 20000,
            costPrice: 10000,
            barcode: '5901234123457',
            image: '/api/uploads/files/juice.webp',
          },
          201,
        );
        assert.match(await event(), /data: changed/);
        const available = await request('products/sellable', branch);
        assert.ok(available.some((row) => row.id === added.id && row.stock === 0));
        assert.equal(available.find((row) => row.id === product.id).price, 11000);
      } finally {
        controller.abort();
      }
      assert.equal((await request(path, a.s)).stock, 12);
      assert.deepEqual(await request('products/sellable', b.s), []);
    }
    {
      async function upload(company, file, status, id) {
        const form = new FormData();
        form.append('company', JSON.stringify(company));
        form.append('logo', new Blob([file], { type: 'image/png' }), 'logo.png');
        const body = new Response(form);
        return request(
          'platform/companies' + (id ? '/' + id : ''),
          { ...root, 'content-type': body.headers.get('content-type') },
          Buffer.from(await body.arrayBuffer()),
          status,
          id ? 'PATCH' : 'POST',
        );
      }
      const png = await require('sharp')({
        create: { width: 4, height: 4, channels: 3, background: 'red' },
      })
        .png()
        .toBuffer();
      const limit = 5 * 1024 * 1024;
      const exact = Buffer.alloc(limit);
      png.copy(exact);
      const record = await upload(
        {
          ...a.data,
          email: 'logo@example.com',
          username: 'logo',
          phone: '0987654329',
          password: 'abc',
        },
        exact,
        201,
      );
      assert.ok(record.logoVersion);
      const path = 'platform/companies/' + record.id;
      const readLogo = async (headers, status) => {
        const res = await app.inject({ url: '/api/' + path + '/logo', headers });
        assert.equal(res.statusCode, status);
        if (status === 200) assert.equal(res.headers['content-type'], 'image/webp');
      };
      await readLogo(root, 200);
      await readLogo(a.s, 403);
      await upload(a.data, Buffer.alloc(limit + 1), 413, record.id);
      await upload(a.data, Buffer.from('invalid'), 400, record.id);
      const details = { name: a.data.name, active: true, email: 'logo@example.com' };
      const unchanged = await request(path, root, details, 200, 'PATCH');
      assert.equal(unchanged.logoVersion, record.logoVersion);
      const replaced = await upload(details, png, 200, record.id);
      assert.notEqual(replaced.logoVersion, record.logoVersion);
      await request(path, root, { ...details, removeLogo: true }, 200, 'PATCH');
      await readLogo(root, 404);
    }

    const [x, y] = await Promise.all(clients.map((c) => request('units', c.s)));
    assert.ok(JSON.stringify(x).includes('Test1') && !JSON.stringify(x).includes('Test2'));
    assert.ok(JSON.stringify(y).includes('Test2') && !JSON.stringify(y).includes('Test1'));
    const file = require('node:crypto').randomUUID() + '.webp';
    const storage = app.get(require('../dist/modules/uploads/storage.service').StorageService);
    const path = await storage.put(a.id, file, Buffer.from('test'), 'image/webp');
    try {
      for (const [headers, status] of [
        [a.s, 200],
        [b.s, 404],
        [{}, 401],
      ]) {
        assert.equal((await app.inject({ url: path, headers })).statusCode, status);
      }
    } finally {
      const fs = require('node:fs');
      const dir = require('node:path').resolve(process.env.UPLOAD_DIR, a.id);
      fs.unlinkSync(require('node:path').join(dir, file));
      fs.rmdirSync(dir);
    }
    await request(
      'stores/' + b.store.id,
      a.s,
      { name: 'Test', code: 'TEST', address: 'Other' },
      404,
      'PATCH',
    );
    const otherPath = 'platform/companies/' + b.id;
    const account = (await request('platform', root)).find((row) => row.id === b.id).adminUser;
    assert.deepEqual(account, { username: '2 cửa hàng @', phone: '0987654322' });
    const edit = { name: b.data.name, email: b.data.email, active: true };
    await request(otherPath, root, edit, 200, 'PATCH');
    await request('auth/me', b.s);
    await request(otherPath, root, { ...edit, newPassword: '   ' }, 400, 'PATCH');
    await request(otherPath, root, { ...edit, phone: '123' }, 400, 'PATCH');
    await request(otherPath, root, { ...edit, phone: '0987654321' }, 409, 'PATCH');
    await request(otherPath, root, { ...edit, username: 'changed' }, 400, 'PATCH');
    const phone = '0987654310';
    await request(otherPath, root, { ...edit, phone }, 200, 'PATCH');
    await request('auth/me', b.s);
    const updated = (await request('platform', root)).find((row) => row.id === b.id);
    assert.deepEqual(updated.adminUser, { username: account.username, phone });
    await request(
      otherPath,
      root,
      { ...edit, phone: '0987654311', newPassword: 'updated' },
      200,
      'PATCH',
    );
    await request('auth/me', b.s, null, 401);
    await request('auth/login', null, { username: account.username, password: 'x' }, 401);
    b.s = await request('auth/login', null, { username: account.username, password: 'updated' });
    await request('auth/me', a.s);
    const companyPath = 'platform/companies/' + a.id;
    const profile = { name: a.data.name, email: a.data.email, active: true, expires: '2030-12-31' };
    await request(companyPath, root, { ...profile, startDate: '2030-02-30' }, 400, 'PATCH');
    await request(companyPath, root, { ...profile, startDate: '2030-01-01' }, 200, 'PATCH');
    await request('units', a.s, null, 403);
    await request('units', b.s);
    await request(companyPath, root, { ...profile, startDate: '2020-01-01' }, 200, 'PATCH');
    const planPath = 'platform/plans/' + plan.id;
    await request('platform/plans', a.s, null, 403);
    await request(companyPath, root, a.data, 400, 'PATCH');
    await request(
      companyPath + '/renew',
      root,
      { plan: planData.name, startDate: '2032-01-01', expires: '2031-01-02' },
      400,
    );
    const renewed = { startDate: '2020-01-01', plan: planData.name, expires: '2031-01-01' };
    await request(companyPath + '/renew', root, renewed, 201);
    await request(companyPath + '/renew', root, renewed, 409);
    await request(planPath, root, { ...planData, name: 'Gói mới', active: false }, 200, 'PATCH');
    const company = (await request('platform', root)).find((row) => row.id === a.id);
    assert.equal(company.plan, 'Gói mới');
    assert.equal(company.expires, renewed.expires);
    await request('units', a.s);
    await request(
      companyPath + '/renew',
      root,
      { startDate: '2020-01-01', plan: 'Gói mới', expires: '2032-01-01' },
      400,
    );
    await request(companyPath + '/cancel', root, {}, 201);
    await request('units', a.s, null, 403);
    await request('units', b.s);
    await request(planPath, root, planData, 200, 'PATCH');
    await request(companyPath + '/renew', root, renewed, 201);
    await request('units', a.s);
    await request(
      companyPath,
      root,
      { name: a.data.name, email: a.data.email, active: false },
      200,
      'PATCH',
    );
    await request('units', a.s, null, 403);
    await request('units', b.s);
    require('node:fs').rmdirSync(process.env.UPLOAD_DIR);
    console.log('ISOLATION OK');
  } finally {
    await app?.close();
    await db.$executeRawUnsafe('DROP DATABASE ' + name + ' WITH (FORCE)');
  }
}
main()
  .catch((e) => {
    console.error(e.message);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
