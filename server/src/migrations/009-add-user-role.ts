import type { Migration } from './types';

export const migration009AddUserRole: Migration = {
  id: '009-add-user-role',
  up: async (sequelize) => {
    await sequelize
      .query("ALTER TABLE users ADD COLUMN role VARCHAR(32) NOT NULL DEFAULT 'user'")
      .catch((err: any) => {
        const msg = String(err?.message || err);
        if (msg.includes('duplicate column name') || msg.includes('already exists')) return;
        throw err;
      });

    // 旧版本用 username === 'admin' 判定管理员，迁移时仅将名为 admin 的账号提升为管理员。
    await sequelize.query("UPDATE users SET role = 'admin' WHERE username = 'admin'");
  },
};
