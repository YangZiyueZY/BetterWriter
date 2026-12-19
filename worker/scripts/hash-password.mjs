#!/usr/bin/env node
// 生成与 Worker 兼容的 PBKDF2 密码哈希（格式：pbkdf2$100000$saltB64$hashB64）。
// 用法：ADMIN_PASSWORD='你的密码' node worker/scripts/hash-password.mjs
import { pbkdf2Sync, randomBytes } from 'node:crypto';

const password = process.env.ADMIN_PASSWORD || process.argv[2] || '';
if (!password) {
  console.error('Usage: ADMIN_PASSWORD=... node worker/scripts/hash-password.mjs');
  process.exit(1);
}
const salt = randomBytes(16);
const derived = pbkdf2Sync(password, salt, 100000, 32, 'sha256');
console.log(`pbkdf2$100000$${salt.toString('base64')}$${derived.toString('base64')}`);
