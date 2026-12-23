import 'dotenv/config';
import { PrismaClient } from '@prisma/client';
import { hashPassword } from '../src/common/security/password';

const db = new PrismaClient();
async function create() {
  const password = process.env.SUPER_ADMIN_PASSWORD;
  if (!password) throw new Error('Missing SUPER_ADMIN_PASSWORD');
  const username = 'superadmin';
  const existing = await db.user.findUnique({ where: { username } });
  if (existing) throw new Error('Account already exists. No credential changed.');
  await db.user.create({
    data: {
      name: 'Super Admin',
      username,
      phone: '',
      role: 'super_admin',
      passwordHash: await hashPassword(password),
    },
  });
  console.log('Super Admin created');
}
create().finally(() => db.$disconnect());
