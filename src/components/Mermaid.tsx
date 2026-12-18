import React, { useEffect, useRef, useState } from 'react';
import { v4 as uuidv4 } from 'uuid';
import { cn } from '../lib/utils';
import { hasNonAscii, maskNonAsciiForMermaid, normalizeMermaidSource } from '../lib/mermaidNormalize';

interface MermaidProps {
  chart: string;
}

type MermaidApi = {
  initialize: (cfg: {
    startOnLoad: boolean;
    theme: string;
    securityLevel: string;
    fontFamily: string;
    themeVariables?: Record<string, any>;
  }) => void;
  render: (id: string, chart: string) => Promise<{ svg: string }>;
  parse?: (chart: string) => Promise<boolean>;
  registerExternalDiagrams?: (diagrams: unknown[]) => Promise<void> | void;
};

let externalZenumlPromise: Promise<void> | null = null;

const ensureExternalDiagrams = async (mermaid: MermaidApi, chart: string) => {
  if (!/^\s*zenuml\b/i.test(chart)) return;
  if (!externalZenumlPromise) {
    externalZenumlPromise = import('@mermaid-js/mermaid-zenuml')
      .then(async (mod) => {
        const plugin = (mod as { default?: unknown }).default ?? mod;
        if (typeof mermaid.registerExternalDiagrams === 'function') {
          await mermaid.registerExternalDiagrams([plugin]);
        }
      })
      .catch((err) => {
        externalZenumlPromise = null;
        console.warn('加载 ZenUML 插件失败:', err);
      });
  }
  await externalZenumlPromise;
};

// Mermaid 渲染会共享全局配置/temp 节点：串行化，避免滚动时多张图同时渲染造成卡顿
let mermaidRenderQueue: Promise<void> = Promise.resolve();
const enqueueMermaidRender = <T,>(task: () => Promise<T>): Promise<T> => {
  const run = mermaidRenderQueue.then(task, task);
  mermaidRenderQueue = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
};

const formatMermaidError = (error: unknown): string => {
  const message = String((error as { message?: unknown })?.message ?? error ?? '');
  if (/No diagram type detected/i.test(message)) return '当前 Mermaid 版本不支持此图表类型';
  if (/Lexer error|Parse error|Parsing failed|syntax error/i.test(message)) {
    return 'Mermaid 语法错误（该图表语法可能不受当前版本支持）';
  }
  return 'Mermaid 渲染失败';
};

const PAPER_TOKEN_VARS = [
  '--paper-bg',
  '--paper-surface',
  '--paper-surface-2',
  '--paper-ink',
  '--paper-ink-2',
  '--paper-ink-3',
  '--paper-line',
  '--paper-line-control',
  '--paper-accent',
  '--paper-accent-ink',
  '--paper-success',
  '--paper-warning',
  '--paper-danger',
  '--font-ui',
  '--font-body',
] as const;

function readPaperTokens(): Record<string, string> {
  if (typeof window === 'undefined' || typeof getComputedStyle !== 'function') return {};
  const root = document.documentElement;
  if (!root) return {};
  const cs = getComputedStyle(root);
  const values: Record<string, string> = {};
  for (const name of PAPER_TOKEN_VARS) {
    const value = cs.getPropertyValue(name).trim();
    if (value) values[name] = value;
  }
  return values;
}

/** 把 --paper-* 令牌映射为 Mermaid base 主题变量，让图表跟随当前纸张（含夜读）。 */
function buildMermaidThemeVariables(tokens: Record<string, string>): Record<string, any> {
  const t = (name: string) => tokens[name] ?? '';
  const bg = t('--paper-bg');
  const surface = t('--paper-surface');
  const surface2 = t('--paper-surface-2');
  const ink = t('--paper-ink');
  const ink2 = t('--paper-ink-2');
  const line = t('--paper-line');
  const lineControl = t('--paper-line-control');
  const accent = t('--paper-accent');
  const accentInk = t('--paper-accent-ink');
  return {
    darkMode: document.documentElement.getAttribute('data-mode') === 'dark',
    background: bg,
    mainBkg: surface,
    primaryColor: surface,
    primaryTextColor: ink,
    primaryBorderColor: accent,
    secondaryColor: surface2,
    secondaryTextColor: ink,
    secondaryBorderColor: lineControl,
    tertiaryColor: bg,
    tertiaryTextColor: ink,
    tertiaryBorderColor: line,
    textColor: ink,
    lineColor: lineControl,
    nodeTextColor: ink,
    titleColor: ink,
    clusterBkg: surface2,
    clusterBorder: line,
    edgeLabelBackground: surface,
    actorBkg: surface,
    actorBorder: accent,
    actorTextColor: ink,
    actorLineColor: lineControl,
    signalColor: ink2,
    signalTextColor: ink,
    labelBoxBkgColor: surface,
    labelBoxBorderColor: accent,
    labelTextColor: ink,
    loopTextColor: ink2,
    noteBkgColor: surface2,
    noteBorderColor: lineControl,
    noteTextColor: ink,
    activationBkgColor: surface2,
    activationBorderColor: accent,
    sequenceNumberColor: accentInk,
    fontSize: '16px',
    fontFamily: t('--font-ui') || 'inherit',
  };
}

export const Mermaid: React.FC<MermaidProps> = React.memo(({ chart }) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const [svg, setSvg] = useState<string>('');
  const [error, setError] = useState<string>('');
  const [nearViewport, setNearViewport] = useState(() => typeof IntersectionObserver === 'undefined');
  const idRef = useRef(`mermaid-${uuidv4()}`);
  const lastKeyRef = useRef<string>('');
  const [themeVersion, setThemeVersion] = useState(0);

  // 主题切换（data-theme / data-mode / .dark）时重新渲染，让图表跟随纸张。
  useEffect(() => {
    if (typeof MutationObserver === 'undefined' || typeof document === 'undefined') return;
    const root = document.documentElement;
    const observer = new MutationObserver(() => setThemeVersion((v) => v + 1));
    observer.observe(root, { attributes: true, attributeFilter: ['data-theme', 'data-mode', 'class'] });
    return () => observer.disconnect();
  }, []);

  // 移动端长文性能：图表进入视口附近后再渲染，避免一次性渲染几十张 SVG。
  useEffect(() => {
    if (nearViewport) return;
    const el = containerRef.current;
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
      { rootMargin: '200px 0px' },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [nearViewport]);

  useEffect(() => {
    if (!nearViewport) return;
    const key = `${themeVersion}\u0000${chart}`;
    if (key === lastKeyRef.current) return;
    lastKeyRef.current = key;

    let cancelled = false;

    const shouldIgnoreMermaidConsole = (args: unknown[]) => {
      for (const a of args) {
        if (typeof a === 'string') {
          if (/syntax error|parse error|mermaid/i.test(a)) return true;
          if (a.includes('<svg') && a.includes('mermaid')) return true;
        }
      }
      return false;
    };

    const suppressMermaidConsole = () => {
      const origError = console.error;
      const origWarn = console.warn;
      console.error = (...args: any[]) => {
        if (!shouldIgnoreMermaidConsole(args)) origError(...args);
      };
      console.warn = (...args: any[]) => {
        if (!shouldIgnoreMermaidConsole(args)) origWarn(...args);
      };
      return () => {
        console.error = origError;
        console.warn = origWarn;
      };
    };

    const renderChart = async () => {
      if (!containerRef.current || !chart) return;

      try {
        type RenderOutcome = { svg?: string; error?: string };
        const outcome = await enqueueMermaidRender(async (): Promise<RenderOutcome> => {
          if (cancelled) return {};
          const mod = (await import('mermaid')) as unknown;
          const mermaid = ((mod as { default?: MermaidApi }).default ?? (mod as MermaidApi)) as MermaidApi;
          const tokens = readPaperTokens();
          const themeVariables = buildMermaidThemeVariables(tokens);
          // 每次主题变化都重新 initialize，确保主题变量注入；securityLevel 始终 strict。
          mermaid.initialize({
            startOnLoad: false,
            theme: 'base',
            securityLevel: 'strict',
            fontFamily: themeVariables.fontFamily || 'inherit',
            themeVariables,
          });

          const normalized = normalizeMermaidSource(chart);
          let activeChart = normalized.chart;
          let restoreSvg = normalized.restore;
          await ensureExternalDiagrams(mermaid, activeChart);

          const parseFn = (mermaid as MermaidApi).parse;
          const tryParse = async (source: string): Promise<boolean> => {
            if (typeof parseFn !== 'function') return true;
            try {
              await parseFn(source);
              return true;
            } catch {
              return false;
            }
          };

          let parseOk = await tryParse(activeChart);
          if (!parseOk && hasNonAscii(activeChart)) {
            const masked = maskNonAsciiForMermaid(activeChart);
            if (masked.chart !== activeChart && (await tryParse(masked.chart))) {
              const baseRestore = restoreSvg;
              activeChart = masked.chart;
              restoreSvg = (svg: string) => baseRestore(masked.restore(svg));
              parseOk = true;
            }
          }

          const restoreConsole = suppressMermaidConsole();
          let svgContent = '';
          try {
            const result = await mermaid.render(idRef.current, activeChart);
            svgContent = String((result as any)?.svg ?? '');
          } finally {
            restoreConsole();
          }

          svgContent = restoreSvg(svgContent);
          const bad = /aria-roledescription="error"|class="error-text"|syntax error in text|mermaid version/i.test(svgContent);
          if (bad) return { error: 'Mermaid 语法错误' };
          return { svg: svgContent };
        });

        if (cancelled) return;
        if (outcome.error) {
          setError(outcome.error);
          setSvg('');
          return;
        }
        setError('');
        if (outcome.svg) setSvg(normalizeMermaidSvgSize(outcome.svg));
      } catch (renderError) {
        if (cancelled) return;
        setError(formatMermaidError(renderError));
        setSvg('');
        return;
      }
    };

    void renderChart();

    return () => {
      cancelled = true;
    };
  }, [chart, themeVersion, nearViewport]);

  return (
    <div
      ref={containerRef}
      data-bw-block="mermaid"
      className="mermaid-chart my-4 overflow-x-auto"
    >
      {svg ? (
        <div
          dangerouslySetInnerHTML={{ __html: svg }}
          className={cn(
            'flex w-max min-w-full justify-center [&_svg]:block',
            error ? 'opacity-50 transition-opacity duration-200' : 'transition-opacity duration-200',
          )}
        />
      ) : null}
      {!svg && !error && !nearViewport ? (
        <div className="mx-auto h-24 w-full max-w-[420px] rounded-sm border border-line bg-surface-2" aria-hidden="true" />
      ) : null}
      {error ? (
        <div
          role="alert"
          className="mx-auto mt-2 rounded-sm border border-line bg-accent-soft px-2 py-1 font-mono text-sm text-danger"
        >
          {error}
        </div>
      ) : null}
      {error ? (
        <pre className="mx-auto mt-2 w-full overflow-x-auto rounded-sm border border-line bg-surface-2 p-2 font-mono text-[11px] leading-[1.6] text-ink-2">
          <code>{chart}</code>
        </pre>
      ) : null}
    </div>
  );
});
/** 让 Mermaid SVG 按自身 viewBox 的自然尺寸渲染（可横向滚动），避免被窄预览栏等比缩小到文字不可读。 */
function normalizeMermaidSvgSize(raw: string): string {
  if (!raw || typeof DOMParser === 'undefined' || typeof XMLSerializer === 'undefined') return raw;
  try {
    const doc = new DOMParser().parseFromString(raw, 'image/svg+xml');
    const svg = doc.documentElement;
    if (!svg || String(svg.tagName).toLowerCase() !== 'svg') return raw;
    const viewBox = String(svg.getAttribute('viewBox') || '').trim().split(/[\s,]+/).map(Number);
    const vbW = viewBox.length === 4 && Number.isFinite(viewBox[2]) ? viewBox[2] : 0;
    const vbH = viewBox.length === 4 && Number.isFinite(viewBox[3]) ? viewBox[3] : 0;
    if (vbW > 0 && vbH > 0) {
      const width = Math.max(1, Math.round(vbW));
      const height = Math.max(1, Math.round(vbH));
      svg.setAttribute('width', String(width));
      svg.setAttribute('height', String(height));
      svg.setAttribute('style', `max-width:none;width:${width}px;height:auto;`);
      if (!svg.getAttribute('preserveAspectRatio')) svg.setAttribute('preserveAspectRatio', 'xMidYMid meet');
    } else {
      svg.setAttribute('style', 'max-width:none;');
    }
    return new XMLSerializer().serializeToString(svg);
  } catch {
    return raw;
  }
}
