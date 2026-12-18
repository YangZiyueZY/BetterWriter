import { mkdir, appendFile } from 'fs/promises';
import path from 'path';
import crypto from 'crypto';
import { getLogsDir } from '../lib/paths';

type SyncLogEntry = {
  ts: number;
  userId: number;
  action: string;
  relPath?: string;
  remoteKey?: string;
  ok: boolean;
  attempt?: number;
  stage?: string;
  hash?: string;
  error?: string;
};

export const sha256 = (s: string) => crypto.createHash('sha256').update(s, 'utf8').digest('hex');

export const getSyncLogFile = () => path.join(getLogsDir(), 'cloud-sync.jsonl');

export const writeSyncLog = async (e: SyncLogEntry) => {
  const dir = getLogsDir();
  await mkdir(dir, { recursive: true });
  await appendFile(getSyncLogFile(), `${JSON.stringify(e)}\n`, 'utf8');
};
