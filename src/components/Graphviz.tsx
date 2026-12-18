import React, { useEffect, useMemo, useRef, useState } from 'react';

/** Graphviz 渲染块：容器/错误/加载态全部使用纸墨语义令牌，不写死色值。 */
export const Graphviz: React.FC<{ dot: string }> = ({ dot }) => {
  const normalized = useMemo(() => String(dot || '').replace(/\n$/, ''), [dot]);
  const [svg, setSvg] = useState<string>('');
  const [error, setError] = useState<string>('');
  const [loading, setLoading] = useState<boolean>(false);
  const [nearViewport, setNearViewport] = useState(() => typeof IntersectionObserver === 'undefined');
  const lastNormalizedRef = useRef<string>('');
  const hostRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (nearViewport) return;
    const el = hostRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') {
      setNearViewport(true);
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setNearViewport(true);
          io.disconnect();
        }
      },
      { rootMargin: '300px 0px' },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [nearViewport]);

  useEffect(() => {
    if (!nearViewport) return;
    if (normalized === lastNormalizedRef.current) return;
    lastNormalizedRef.current = normalized;

    let cancelled = false;
    setError('');
    if (!normalized.trim()) {
      setSvg('');
      return;
    }

    setLoading(true);
    (async () => {
      try {
        const mod = (await import('@viz-js/viz')) as any;
        let viz: any;
        try {
          if (typeof mod.instance === 'function') viz = await mod.instance();
        } catch {
          // 部分 Mock/旧版本没有 instance 导出，回落到默认导出工厂
        }
        if (!viz) {
          const factory = mod.default ?? mod;
          viz = await factory();
        }
        const out: string = await viz.renderString(normalized, { format: 'svg', engine: 'dot' });
        if (!cancelled) {
          setSvg(out);
          setError('');
        }
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : String(e));
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [normalized, nearViewport]);

  return (
    <div ref={hostRef} data-bw-block="graphviz" className="my-4 overflow-x-auto rounded-sm border border-line bg-surface py-4">
      {error ? (
        <div
          role="alert"
          className="rounded-sm bg-accent-soft px-3 py-2.5 font-mono text-sm leading-[1.6] text-danger"
        >
          语法错误: {error}
        </div>
      ) : !svg ? (
        <div className="px-3 py-2.5 font-mono text-sm text-ink-3">
          {!nearViewport ? '' : loading ? '正在渲染…' : ''}
        </div>
      ) : (
        <div className="flex w-max min-w-full justify-center">
          <img
            alt="graphviz"
            src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`}
            className="max-w-none"
          />
        </div>
      )}
    </div>
  );
};
