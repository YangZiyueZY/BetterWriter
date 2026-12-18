import express from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { randomUUID } from 'crypto';
import User from '../models/User';
import { ENABLE_MOBILE, JWT_SECRET, SERVER_SESSION_ID, LOGIN_BAN_MS, LOGIN_FAIL_WINDOW_MS, LOGIN_MAX_FAILED_ATTEMPTS, MAX_ACTIVE_DEVICES_PER_ACCOUNT } from '../config';
import { authenticateToken } from '../middleware/authenticateToken';
import { clearLoginFailuresFor, getLoginBanStatus, normalizeLoginIp, recordLoginFailureFor } from '../lib/loginBan';
import DeviceSession from '../models/DeviceSession';
import SecurityAlert from '../models/SecurityAlert';
import geoip from 'geoip-lite';

const router = express.Router();

if (ENABLE_MOBILE) {
  router.get('/mobile-key', authenticateToken, async (req: any, res) => {
    try {
      const user = await User.findByPk(req.user.id);
      if (!user) return res.status(404).json({ error: 'User not found' });

      if (!user.mobileKey) {
        user.mobileKey = randomUUID();
        await user.save();
      }

      res.json({ mobileKey: user.mobileKey });
    } catch (error) {
      console.error('Get mobile key error:', error);
      res.status(500).json({ error: 'Internal server error' });
    }
  });

  router.post('/mobile-key/regenerate', authenticateToken, async (req: any, res) => {
    try {
      const user = await User.findByPk(req.user.id);
      if (!user) return res.status(404).json({ error: 'User not found' });

      user.mobileKey = randomUUID();
      await user.save();

      res.json({ mobileKey: user.mobileKey });
    } catch (error) {
      console.error('Regenerate mobile key error:', error);
      res.status(500).json({ error: 'Internal server error' });
    }
  });
}

// Register
router.post('/register', async (req, res) => {
  try {
    const { username: rawUsername, password } = req.body;

    if (typeof rawUsername !== 'string' || typeof password !== 'string' || !rawUsername.trim() || !password) {
      return res.status(400).json({ error: 'Username and password are required' });
    }
    const username = rawUsername.trim();

    // 保留名：admin 以及显式配置的 ADMIN_USERNAME；大小写不敏感，避免仿冒管理员。
    const reservedNames = new Set<string>(['admin']);
    const configuredAdmin = (process.env.ADMIN_USERNAME || '').trim().toLowerCase();
    if (configuredAdmin) reservedNames.add(configuredAdmin);
    if (reservedNames.has(username.trim().toLowerCase())) {
      return res.status(400).json({ error: 'Username is reserved', code: 'USERNAME_RESERVED' });
    }

    const existingUser = await User.findOne({ where: { username } });
    if (existingUser) {
      return res.status(400).json({ error: 'Username already exists' });
    }

    const hashedPassword = await bcrypt.hash(password, 10);
    // role 只能由服务端固定为 user，忽略请求体中的 role/status/tokenVersion 等字段。
    const user = await User.create({ username, password: hashedPassword, role: 'user', tokenVersion: 0, status: 'active' } as any);

    res.status(201).json({ message: 'User registered successfully', userId: user.id });
  } catch (error) {
    console.error('Register error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// Login
router.post('/login', async (req, res) => {
  try {
    const { username, password } = req.body;
    const ip = normalizeLoginIp(req.ip || (req.connection as any)?.remoteAddress || 'unknown');
    if (typeof username !== 'string' || typeof password !== 'string' || !username.trim() || !password) {
      return res.status(400).json({ error: 'Username and password are required' });
    }

    const normalizedUsername = username.trim();
    const ban = getLoginBanStatus(ip, normalizedUsername);
    if (ban.banned) {
      const retryAfterSec = Math.max(1, Math.ceil(ban.remainingMs / 1000));
      res.setHeader('Retry-After', String(retryAfterSec));
      return res.status(429).json({ error: 'Too many failed attempts', code: 'IP_BANNED', retryAfterSec });
    }
    const user = await User.findOne({ where: { username: normalizedUsername } });
    if (!user) {
      const r = recordLoginFailureFor(ip, normalizedUsername, { maxFailedAttempts: LOGIN_MAX_FAILED_ATTEMPTS, windowMs: LOGIN_FAIL_WINDOW_MS, banMs: LOGIN_BAN_MS });
      if (r.banned) {
        const retryAfterSec = Math.max(1, Math.ceil(r.remainingMs / 1000));
        res.setHeader('Retry-After', String(retryAfterSec));
        return res.status(429).json({ error: 'Too many failed attempts', code: 'IP_BANNED', retryAfterSec });
      }
      return res.status(401).json({ error: 'Invalid credentials' });
    }
    if ((user as any).status === 'disabled') {
      return res.status(403).json({ error: 'Account disabled', code: 'ACCOUNT_DISABLED' });
    }

    const isMatch = await bcrypt.compare(password, user.password);
    if (!isMatch) {
      const r = recordLoginFailureFor(ip, normalizedUsername, { maxFailedAttempts: LOGIN_MAX_FAILED_ATTEMPTS, windowMs: LOGIN_FAIL_WINDOW_MS, banMs: LOGIN_BAN_MS });
      if (r.banned) {
        const retryAfterSec = Math.max(1, Math.ceil(r.remainingMs / 1000));
        res.setHeader('Retry-After', String(retryAfterSec));
        return res.status(429).json({ error: 'Too many failed attempts', code: 'IP_BANNED', retryAfterSec });
      }
      return res.status(401).json({ error: 'Invalid credentials' });
    }

    const deviceKey = String(req.body?.deviceKey || '').trim();
    const deviceType = String(req.body?.deviceType || 'unknown').trim() || 'unknown';
    const deviceName = String(req.body?.deviceName || '').trim() || '未知设备';
    const deviceModel = String(req.body?.deviceModel || '').trim() || null;
    const osInfo = String(req.body?.osInfo || '').trim() || null;
    if (!deviceKey) {
      return res.status(400).json({ error: 'Device info missing', code: 'DEVICE_INFO_MISSING' });
    }

    const ipText = String(ip || '').replace('::ffff:', '');
    const geo: any = geoip.lookup(ipText);
    const location = geo ? [geo.country, geo.region, geo.city].filter(Boolean).join(' ') || null : null;

    const existing = await DeviceSession.findOne({ where: { userId: user.id, deviceKey } });
    const activeCount = await DeviceSession.count({ where: { userId: user.id, revokedAt: null, deletedAt: null } });
    const willActivate = !existing || existing.revokedAt || existing.deletedAt;
    if (willActivate && activeCount >= MAX_ACTIVE_DEVICES_PER_ACCOUNT) {
      return res.status(403).json({ error: 'Too many devices', code: 'DEVICE_LIMIT', limit: MAX_ACTIVE_DEVICES_PER_ACCOUNT, active: activeCount });
    }

    const now = Date.now();
    let session: any = existing;
    let anomalyReason: string | null = null;
    if (!session) {
      session = await DeviceSession.create({
        id: randomUUID(),
        userId: user.id,
        deviceKey,
        deviceName,
        deviceModel,
        deviceType,
        osInfo,
        lastLoginAt: now,
        lastLoginIp: ipText || null,
        lastLoginLocation: location,
        issuedAt: now,
        lastSeenAt: now,
        revokedAt: null,
        deletedAt: null,
        undoUntil: null,
        anomalous: 1,
        anomalyReason: '新设备登录',
        createdAt: now,
        updatedAt: now,
      });
      anomalyReason = '新设备登录';
    } else {
      const prevLoc = session.lastLoginLocation ? String(session.lastLoginLocation) : null;
      const isNewLocation = Boolean(location && prevLoc && location !== prevLoc);
      const isRevived = Boolean(session.deletedAt || session.revokedAt);
      if (isRevived) {
        anomalyReason = '新设备登录';
      } else if (isNewLocation) {
        anomalyReason = '异地登录';
      }
      session.deviceName = deviceName;
      session.deviceModel = deviceModel;
      session.deviceType = deviceType;
      session.osInfo = osInfo;
      session.lastLoginAt = now;
      session.lastLoginIp = ipText || null;
      session.lastLoginLocation = location;
      session.issuedAt = now;
      session.lastSeenAt = now;
      session.revokedAt = null;
      session.deletedAt = null;
      session.undoUntil = null;
      session.anomalous = anomalyReason ? 1 : 0;
      session.anomalyReason = anomalyReason;
      session.updatedAt = now;
      await session.save();
    }

    if (anomalyReason) {
      const title = anomalyReason === '异地登录' ? '安全提醒：检测到异地登录' : '安全提醒：检测到新设备登录';
      const msgParts = [
        `账号：${user.username}`,
        `设备：${deviceName}`,
        ipText ? `IP：${ipText}` : null,
        location ? `地点：${location}` : null,
        `时间：${new Date(now).toISOString()}`,
      ].filter(Boolean);
      await SecurityAlert.create({
        id: randomUUID(),
        userId: user.id,
        type: anomalyReason === '异地登录' ? 'NEW_LOCATION' : 'NEW_DEVICE',
        title,
        message: msgParts.join('；'),
        meta: JSON.stringify({ dsid: session.id, deviceType, osInfo }),
        createdAt: now,
        readAt: null,
      }).catch(() => undefined);
    }

    clearLoginFailuresFor(ip, normalizedUsername);
    user.lastLoginAt = Date.now();
    await user.save();

    const token = jwt.sign({ id: user.id, username: user.username, sid: SERVER_SESSION_ID, v: user.tokenVersion, dsid: session.id }, JWT_SECRET, {
      expiresIn: '7d',
    });

    res.json({
      token,
      user: { id: user.id, username: user.username, role: (user as any).role === 'admin' ? 'admin' : 'user' },
    });
  } catch (error) {
    console.error('Login error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// Change Password (must be authenticated; identity comes from token, not request body)
router.post('/change-password', authenticateToken, async (req: any, res) => {
  try {
    const oldPassword = typeof req.body?.oldPassword === 'string' ? req.body.oldPassword : '';
    const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';
    const bodyUsername = typeof req.body?.username === 'string' ? req.body.username.trim() : '';

    if (!oldPassword || !newPassword) {
      return res.status(400).json({ error: 'Old password and new password are required' });
    }
    if (bodyUsername && bodyUsername !== req.user.username) {
      return res.status(403).json({ error: 'Cannot change another user password', code: 'USERNAME_MISMATCH' });
    }
    if (newPassword.length < 8) {
      return res.status(400).json({ error: 'New password must be at least 8 characters', code: 'PASSWORD_TOO_SHORT' });
    }

    const ip = normalizeLoginIp(req.ip || (req.connection as any)?.remoteAddress || 'unknown');
    const username = req.user.username;
    const ban = getLoginBanStatus(ip, username);
    if (ban.banned) {
      const retryAfterSec = Math.max(1, Math.ceil(ban.remainingMs / 1000));
      res.setHeader('Retry-After', String(retryAfterSec));
      return res.status(429).json({ error: 'Too many failed attempts', code: 'IP_BANNED', retryAfterSec });
    }

    const user = await User.findByPk(req.user.id);
    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }
    if ((user as any).status === 'disabled') {
      return res.status(403).json({ error: 'Account disabled', code: 'ACCOUNT_DISABLED' });
    }

    const isMatch = await bcrypt.compare(oldPassword, user.password);
    if (!isMatch) {
      const r = recordLoginFailureFor(ip, username, { maxFailedAttempts: LOGIN_MAX_FAILED_ATTEMPTS, windowMs: LOGIN_FAIL_WINDOW_MS, banMs: LOGIN_BAN_MS });
      if (r.banned) {
        const retryAfterSec = Math.max(1, Math.ceil(r.remainingMs / 1000));
        res.setHeader('Retry-After', String(retryAfterSec));
        return res.status(429).json({ error: 'Too many failed attempts', code: 'IP_BANNED', retryAfterSec });
      }
      return res.status(401).json({ error: 'Invalid old password' });
    }

    const hashedPassword = await bcrypt.hash(newPassword, 10);
    user.password = hashedPassword;
    user.tokenVersion = (user.tokenVersion ?? 0) + 1;
    await user.save();
    clearLoginFailuresFor(ip, username);

    res.json({ message: 'Password updated successfully' });
  } catch (error) {
    console.error('Change password error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

export default router;