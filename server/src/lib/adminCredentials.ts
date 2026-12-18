import fs from 'fs/promises';
import path from 'path';

// 写入初始管理员凭据文件，目录 0700、文件 0600，避免同机其他用户读取明文密码。
export const writeAdminCredentials = async (filePath: string, username: string, password: string): Promise<void> => {
  const dir = path.dirname(filePath);
  await fs.mkdir(dir, { recursive: true, mode: 0o700 });
  const content = `username=${username}\npassword=${password}\n`;
  await fs.writeFile(filePath, content, { encoding: 'utf8', mode: 0o600 });
  // 已存在的文件不会因 writeFile 的 mode 而改变权限，显式 chmod 兜底。
  await fs.chmod(filePath, 0o600).catch(() => undefined);
};
