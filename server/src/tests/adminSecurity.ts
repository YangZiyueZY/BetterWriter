process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-jwt-secret';
process.env.STORAGE_SECRET = process.env.STORAGE_SECRET || 'test-storage-secret';

import assert from 'assert';
import { requireAdmin } from '../middleware/requireAdmin';

const run = async () => {
  let status: number | null = null;
  let body: any = null;
  const res: any = {
    status: (s: number) => {
      status = s;
      return {
        json: (b: any) => {
          body = b;
        },
      };
    },
  };

  let called = false;
  requireAdmin({ user: { username: 'u', role: 'user' } }, res, () => {
    called = true;
  });
  assert.strictEqual(called, false);
  assert.strictEqual(status, 403);
  assert.strictEqual(body?.code, 'FORBIDDEN');

  // 仅凭 username='admin' 不再拥有管理员权限
  status = null;
  body = null;
  called = false;
  requireAdmin({ user: { username: 'admin', role: 'user' } }, res, () => {
    called = true;
  });
  assert.strictEqual(called, false);
  assert.strictEqual(status, 403);
  assert.strictEqual(body?.code, 'FORBIDDEN');

  // 缺少 role 也不放行
  status = null;
  body = null;
  called = false;
  requireAdmin({ user: { username: 'admin' } }, res, () => {
    called = true;
  });
  assert.strictEqual(called, false);
  assert.strictEqual(status, 403);

  status = null;
  body = null;
  called = false;
  requireAdmin({ user: { username: 'u', role: 'admin' } }, res, () => {
    called = true;
  });
  assert.strictEqual(called, true);

  console.log('admin security tests passed');
};

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
