BEGIN;
ALTER TABLE companies ADD COLUMN admin_user_id uuid UNIQUE REFERENCES users(id) ON DELETE RESTRICT;
UPDATE companies c SET admin_user_id = (
  SELECT u.id FROM users u JOIN stores s ON s.id = u.store_id
  WHERE s.company_id = c.id AND u.role = 'admin' ORDER BY u.id LIMIT 1
);
ALTER TABLE users DROP CONSTRAINT users_scope;
ALTER TABLE users ADD CONSTRAINT users_scope CHECK (
  CASE WHEN role::text = 'super_admin' THEN store_id IS NULL
       WHEN role::text = 'admin' THEN true
       ELSE store_id IS NOT NULL END
);
COMMIT;
