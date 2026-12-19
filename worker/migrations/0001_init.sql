-- BetterWriter Cloudflare D1 schema (worker/index.ts compatible)
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT NOT NULL UNIQUE,
  password TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'user',
  status TEXT NOT NULL DEFAULT 'active',
  avatar TEXT,
  tokenVersion INTEGER NOT NULL DEFAULT 0,
  lastLoginAt INTEGER,
  createdAt INTEGER NOT NULL,
  updatedAt INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS files (
  id TEXT PRIMARY KEY,
  userId INTEGER NOT NULL,
  parentId TEXT,
  name TEXT NOT NULL,
  type TEXT NOT NULL,
  content TEXT,
  format TEXT,
  createdAt INTEGER NOT NULL,
  updatedAt INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_files_userId ON files(userId);
CREATE INDEX IF NOT EXISTS idx_files_parentId ON files(parentId);

CREATE TABLE IF NOT EXISTS device_sessions (
  id TEXT PRIMARY KEY,
  userId INTEGER NOT NULL,
  deviceKey TEXT NOT NULL,
  deviceName TEXT,
  deviceModel TEXT,
  deviceType TEXT,
  osInfo TEXT,
  lastLoginAt INTEGER,
  lastLoginIp TEXT,
  lastLoginLocation TEXT,
  issuedAt INTEGER,
  lastSeenAt INTEGER,
  revokedAt INTEGER,
  deletedAt INTEGER,
  undoUntil INTEGER,
  anomalous INTEGER NOT NULL DEFAULT 0,
  anomalyReason TEXT,
  createdAt INTEGER NOT NULL,
  updatedAt INTEGER NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS uniq_device_sessions_user_deviceKey ON device_sessions(userId, deviceKey);
CREATE INDEX IF NOT EXISTS idx_device_sessions_userId ON device_sessions(userId);

CREATE TABLE IF NOT EXISTS security_alerts (
  id TEXT PRIMARY KEY,
  userId INTEGER NOT NULL,
  type TEXT NOT NULL,
  title TEXT NOT NULL,
  message TEXT,
  meta TEXT,
  createdAt INTEGER NOT NULL,
  readAt INTEGER
);
CREATE INDEX IF NOT EXISTS idx_security_alerts_userId ON security_alerts(userId);

CREATE TABLE IF NOT EXISTS admin_audits (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  actorUserId INTEGER NOT NULL,
  action TEXT NOT NULL,
  targetUserId INTEGER,
  meta TEXT,
  createdAt INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_admin_audits_createdAt ON admin_audits(createdAt);

CREATE TABLE IF NOT EXISTS device_audits (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  userId INTEGER NOT NULL,
  action TEXT NOT NULL,
  targetDeviceSessionId TEXT,
  ip TEXT,
  meta TEXT,
  createdAt INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_device_audits_userId ON device_audits(userId);

CREATE TABLE IF NOT EXISTS storage_configs (
  userId INTEGER PRIMARY KEY,
  storageType TEXT,
  s3Endpoint TEXT,
  s3Bucket TEXT,
  s3Region TEXT,
  s3AccessKeyEnc TEXT,
  s3SecretKeyEnc TEXT,
  webdavUrl TEXT,
  webdavUsername TEXT,
  webdavPasswordEnc TEXT,
  updatedAt INTEGER
);
