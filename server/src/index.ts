import dotenv from 'dotenv';
import path from 'path';
import crypto from 'crypto';
import sequelize from './db';
import User from './models/User';
import DeviceSession from './models/DeviceSession';
import SecurityAlert from './models/SecurityAlert';
import DeviceAudit from './models/DeviceAudit';
import bcrypt from 'bcryptjs';
import { runMigrations } from './migrations/runMigrations';
import { ENABLE_MOBILE, SERVER_SESSION_ID } from './config';
import { initLogRetention, patchConsoleToFile } from './services/logger';
import { startMirrorWatcher } from './services/mirrorWatcher';
import { startCloudSyncScheduler } from './services/cloudSyncScheduler';
import { createApp } from './app';
import { cleanupLoginBanStore } from './lib/loginBan';
import { writeAdminCredentials } from './lib/adminCredentials';
import { getAdminCredentialsPath } from './lib/paths';

dotenv.config();
patchConsoleToFile();
void DeviceSession;
void SecurityAlert;
void DeviceAudit;
void ENABLE_MOBILE;
void SERVER_SESSION_ID;

const PORT = process.env.PORT ? Number(process.env.PORT) : 3001;

// Sync DB and Start Server
const startServer = async () => {
  try {
    await sequelize.sync();
    await runMigrations(sequelize);
    await initLogRetention(7);
    setInterval(() => {
      initLogRetention(7).catch(() => undefined);
    }, 12 * 60 * 60 * 1000).unref?.();
    // 定期清理过期登录失败计数，避免内存 Map 无限增长
    setInterval(() => {
      cleanupLoginBanStore();
    }, 10 * 60 * 1000).unref?.();

    console.log('Database synced');
    startMirrorWatcher();
    startCloudSyncScheduler();

    // 若显式配置了 ADMIN_USERNAME 且该账号已存在，仅校正该账号的 role 为 admin。
    const configuredAdmin = (process.env.ADMIN_USERNAME || '').trim();
    if (configuredAdmin) {
      const configuredUser = await User.findOne({ where: { username: configuredAdmin } });
      if (configuredUser && (configuredUser as any).role !== 'admin') {
        (configuredUser as any).role = 'admin';
        await configuredUser.save();
        console.log(`Configured admin user promoted to role=admin: ${configuredAdmin}`);
      }
    }

    const userCount = await User.count();
    if (userCount === 0) {
      const username = configuredAdmin || 'admin';
      const password =
        (process.env.ADMIN_PASSWORD && process.env.ADMIN_PASSWORD.trim()) ||
        crypto.randomBytes(24).toString('base64url').slice(0, 20);

      const hashedPassword = await bcrypt.hash(password, 10);
      await User.create({ username, password: hashedPassword, tokenVersion: 0, role: 'admin', status: 'active' } as any);

      // 凭据只写入 0600 文件，不输出到 stdout/日志
      const adminCredsPath = getAdminCredentialsPath();
      try {
        await writeAdminCredentials(adminCredsPath, username, password);
        console.log(`Initial admin created: ${username}. Credentials saved to ${adminCredsPath} (mode 0600).`);
      } catch (err: any) {
        console.warn(`Initial admin created: ${username}. Failed to write credentials file ${adminCredsPath}: ${err?.message || err}`);
      }
    }

    const app = createApp();
    app.listen(PORT, '0.0.0.0', () => {
      console.log(`Server is running on port ${PORT}`);
    });
  } catch (err) {
    console.error('Database sync failed:', err);
  }
};

startServer();
