import React, { useEffect, useMemo, useState } from 'react';
import { getLoadingState, subscribeLoading, type LoadingState } from '../lib/loadingManager';
import { Spinner } from './ui';
import { cn } from '../lib/utils';
import { usePresence } from '../lib/usePresence';

const formatElapsed = (ms: number) => {
  const sec = Math.floor(ms / 1000);
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  if (m <= 0) return `${s}s`;
  return `${m}m${String(s).padStart(2, '0')}s`;
};

/** 全局加载遮罩：纸墨卡片 + 令牌色；遮罩/强调色可由 loadingManager 配置覆盖（默认读 --paper-*）。 */
export const GlobalLoadingOverlay: React.FC = () => {
  const [s, setS] = useState<LoadingState>(() => getLoadingState());
  const [now, setNow] = useState(() => Date.now());
  const { mounted, visible } = usePresence(s.visible, 220);

  useEffect(() => subscribeLoading((st) => setS(st)), []);

  useEffect(() => {
    if (!s.visible) return;
    const t = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(t);
  }, [s.visible]);

  const elapsedMs = useMemo(() => (s.since ? Math.max(0, now - s.since) : 0), [now, s.since]);
  const showSlowHint = useMemo(() => s.visible && elapsedMs >= s.config.slowHintMs, [s.visible, elapsedMs, s.config.slowHintMs]);

  if (!mounted) return null;

  const title = s.title || s.config.title;

  return (
    <div
      data-testid="global-loading"
      className={cn(
        'fixed inset-0 z-[9999] flex items-center justify-center p-4 transition-opacity duration-base ease-paper',
        visible ? 'opacity-100' : 'pointer-events-none opacity-0',
        visible && s.config.blockInteraction ? 'pointer-events-auto' : 'pointer-events-none',
      )}
      style={{ backgroundColor: s.config.theme.backgroundColor || 'var(--paper-overlay)' }}
      aria-live="polite"
      aria-busy="true"
      role="status"
      aria-hidden={!visible}
    >
      <div
        className={cn(
          'w-full max-w-sm rounded-lg border border-line bg-surface p-6 text-center shadow-2 transition-[opacity,transform] duration-base ease-paper',
          visible ? 'translate-y-0 scale-100 opacity-100' : 'translate-y-1 scale-[.98] opacity-0',
        )}
      >
        <div
          className="mx-auto grid h-12 w-12 place-items-center rounded-md border border-line bg-surface-2"
          aria-hidden="true"
        >
          <Spinner size="lg" className="text-accent" style={{ color: s.config.theme.accentColor || 'var(--paper-accent)' }} />
        </div>

        <div
          className="mt-4 text-[15px] font-semibold leading-[1.4] text-ink"
          style={s.config.theme.textColor ? { color: s.config.theme.textColor } : undefined}
        >
          {title}
        </div>
        <div className="mt-1 font-mono text-[11.5px] text-ink-3">已等待 {formatElapsed(elapsedMs)}</div>

        <div className="mt-5 h-1.5 overflow-hidden rounded-full border border-line bg-track">
          <div
            className="bw-loading-bar h-full w-2/3 rounded-full"
            style={{
              backgroundColor: s.config.theme.accentColor || 'var(--paper-accent)',
              opacity: 0.85,
              willChange: 'transform',
            }}
          />
        </div>

        {showSlowHint && <div className="mt-4 text-[13px] leading-[1.6] text-ink-2">{s.config.slowHintText}</div>}

        <span className="sr-only">{title}</span>
      </div>
    </div>
  );
};
