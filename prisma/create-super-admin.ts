import 'dotenv/config';
import { createSuperAdmin } from '../src/cli/create-super-admin';

void createSuperAdmin(process.env.SUPER_ADMIN_PASSWORD ?? '');
