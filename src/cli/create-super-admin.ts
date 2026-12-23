import { readFileSync } from 'node:fs';
import { PrismaClient } from '@prisma/client';
import { hashPassword } from '../common/security/password';

export async function createSuperAdmin(password: string) {
  if (!password) throw new Error('Missing SUPER_ADMIN_PASSWORD');
  const db = new PrismaClient();
  try {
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
  } finally {
    await db.$disconnect();
  }
}

if (require.main === module) {
  const password = readFileSync(0, 'utf8').replace(/\r?\n$/, '');
  if (!password.trim() || password.length < 16 || password.length > 128)
    throw new Error('Provide a password of 16 to 128 characters via stdin');
  void createSuperAdmin(password);
}
