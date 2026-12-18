import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, RefreshCw, ServerCrash } from 'lucide-react';
import api from '../services/api';
import { type BackendStatus } from '../lib/backendStatus';
import { Button, Switch } from './ui';

const formatSince = (ts: number | null): string => {
  if (!ts) return '-';
  const d = new Date(ts);
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const mi = String(d.getMinutes()).padStart(2, '0');
  const ss = String(d.getSeconds()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd} ${hh}:${mi}:${ss}`;
};

/** 后端不可用离线页：纸墨令牌 + 基础组件，保留 5s 自动重试与手动重试逻辑。 */
export const BackendUnavailableScreen: React.FC<{ status: BackendStatus }> = ({ status }) => {
  const [checking, setChecking] = useState(false);
  const [autoRetry, setAutoRetry] = useState(true);
  const message = useMemo(() => status.message || '无法连接到后端服务', [status.message]);

  const check = async () => {
    setChecking(true);
    try {
      await api.get('/health', { timeout: 2500, __bwSkipLoading: true } as any);
    } catch {
      // 连接失败时保持当前页面，等待下一次自动/手动重试
    } finally {
      setChecking(false);
    }
  };

  useEffect(() => {
    if (!autoRetry) return;
    const t = setInterval(() => {
      if (checking) return;
      void check();
    }, 5000);
    return () => clearInterval(t);
  }, [autoRetry, checking]);

  if (!status.down) {
    return <div className="h-screen w-full bg-paper text-ink" />;
  }

  return (
    <div className="flex min-h-screen w-full items-center justify-center bg-paper p-4 font-ui text-ink">
      <div
        role="alert"
        aria-live="assertive"
        className="w-full max-w-md overflow-hidden rounded-lg border border-line bg-surface shadow-1"
      >
        <div className="space-y-4 p-6">
          <div className="flex items-start gap-3">
            <div
              className="grid h-11 w-11 shrink-0 place-items-center rounded-md bg-accent-soft text-accent"
              aria-hidden="true"
            >
              <ServerCrash className="h-6 w-6" />
            </div>
            <div className="min-w-0 flex-1">
              <h1 className="m-0 text-[21px] font-bold leading-[1.45] text-ink">无法连接到后端</h1>
              <p className="m-0 mt-1 text-sm leading-[1.65] text-ink-2">{message}</p>
            </div>
          </div>

          <div className="space-y-2.5 rounded-md border border-line bg-surface-2 px-4 py-3 text-sm">
            <div className="flex items-center justify-between gap-3">
              <span className="text-[13px] text-ink-2">开始时间</span>
              <span className="font-mono text-xs text-ink">{formatSince(status.since)}</span>
            </div>
            <div className="flex items-center justify-between gap-3">
              <label htmlFor="backend-auto-retry" className="text-[13px] text-ink-2">
                自动重试（每 5 秒）
              </label>
              <div className="flex items-center gap-2">
                <span className="text-xs text-ink-3">{autoRetry ? '开启' : '关闭'}</span>
                <Switch
                  id="backend-auto-retry"
                  checked={autoRetry}
                  onCheckedChange={setAutoRetry}
                  aria-label="自动重试"
                />
              </div>
            </div>
          </div>

          <div className="flex items-start gap-2 text-xs leading-[1.65] text-ink-3">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning" aria-hidden="true" />
            <p className="m-0">
              请确认后端服务已启动、端口/域名配置正确（VITE_API_BASE_URL），以及网络连接正常。
            </p>
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-line bg-surface-2 px-6 py-3">
          <Button
            type="button"
            variant="primary"
            size="md"
            loading={checking}
            onClick={() => void check()}
            aria-label="重试连接"
          >
            {!checking && <RefreshCw className="h-4 w-4" aria-hidden="true" />}
            <span>重试连接</span>
          </Button>
        </div>
      </div>
    </div>
  );
};
