import React, { useEffect, useMemo, useRef, useState } from 'react';

interface MathKatexProps {
  value: string;
  displayMode: boolean;
}

type KatexApi = {
  renderToString: (value: string, opts: { displayMode: boolean; throwOnError: boolean; strict: 'ignore' }) => string;
};

let katexCssLoaded = false;
let katexPromise: Promise<KatexApi> | null = null;

const loadKatex = async () => {
  if (!katexPromise) {
    katexPromise = (async () => {
      if (!katexCssLoaded) {
        katexCssLoaded = true;
        try {
          await import('katex/dist/katex.min.css');
        } catch (e) {
          console.warn('Failed to load KaTeX CSS:', e);
        }
      }
      
      let mod: any;
      try {
        mod = await import('katex');
      } catch (e) {
        console.warn('Standard import failed, trying direct path:', e);
        mod = await import('katex/dist/katex.mjs');
      }
      
      const katex = (mod.default || mod) as KatexApi & { __defineMacro?: unknown };
      // mhchem 扩展：让 \ce{} / \pu{} 化学式可渲染（KaTeX 通过 __defineMacro 注册宏）
      if (typeof katex.__defineMacro === 'function') {
        try {
          // @ts-expect-error katex mhchem 扩展未提供类型声明
          await import('katex/contrib/mhchem');
        } catch (e) {
          console.warn('Failed to load KaTeX mhchem extension:', e);
        }
      }
      return katex;
    })();
  }
  return katexPromise;
};

export const MathKatex: React.FC<MathKatexProps> = ({ value, displayMode }) => {
  const normalized = useMemo(() => value.replace(/\n$/, ''), [value]);
  const [html, setHtml] = useState<string>('');
  const [error, setError] = useState<string>('');
  const lastHtmlRef = useRef<string>('');

  useEffect(() => {
    lastHtmlRef.current = html;
  }, [html]);

  useEffect(() => {
    let cancelled = false;
    setError('');

    (async () => {
      try {
        const katex = await loadKatex();
        if (typeof katex?.renderToString !== 'function') {
          throw new Error('KaTeX module did not provide renderToString');
        }
        const rendered = katex.renderToString(normalized, {
          displayMode,
          throwOnError: false,
          strict: 'ignore',
        });
        if (!cancelled) setHtml(rendered);
      } catch (e) {
        if (!cancelled) {
          setHtml(lastHtmlRef.current);
          setError(e instanceof Error ? e.message : String(e));
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [normalized, displayMode]);

  if (error) {
    return (
      <code className="font-mono text-danger" title={error}>
        {normalized}
      </code>
    );
  }

  if (!html) {
    return <code className="font-mono text-ink-3">{normalized}</code>;
  }

  if (displayMode) {
    return (
      <div
        data-bw-block="math"
        className="my-4 overflow-x-auto text-ink [&_.katex-display]:my-0"
        dangerouslySetInnerHTML={{ __html: html }}
      />
    );
  }

  return <span className="text-ink" dangerouslySetInnerHTML={{ __html: html }} />;
};
