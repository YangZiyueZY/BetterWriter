import { useEffect, useRef, useState } from 'react';

/**
 * 可打断的“在场”状态：open 变化时延迟卸载，让 CSS 过渡完成；
 * 中途再次打开/关闭会取消旧定时器并从当前计算值平滑反向过渡，不跳变。
 */
export function usePresence(open: boolean, duration = 200): { mounted: boolean; visible: boolean } {
  const [mounted, setMounted] = useState(open);
  const [visible, setVisible] = useState(open);
  const timerRef = useRef<number | null>(null);
  const rafRef = useRef<number[]>([]);

  useEffect(() => {
    const clearTimers = () => {
      if (timerRef.current !== null && typeof window !== 'undefined') {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      if (typeof window !== 'undefined') {
        for (const id of rafRef.current) window.cancelAnimationFrame(id);
      }
      rafRef.current = [];
    };
    clearTimers();
    if (open) {
      setMounted(true);
      if (typeof window === 'undefined' || typeof window.requestAnimationFrame !== 'function') {
        setVisible(true);
        return clearTimers;
      }
      // 先渲染“关闭态”，下一帧再切到“打开态”，保证 CSS transition 从起点开始且可被打断
      const raf1 = window.requestAnimationFrame(() => {
        const raf2 = window.requestAnimationFrame(() => setVisible(true));
        rafRef.current.push(raf2);
      });
      rafRef.current.push(raf1);
    } else {
      setVisible(false);
      if (typeof window === 'undefined') {
        setMounted(false);
        return clearTimers;
      }
      timerRef.current = window.setTimeout(() => {
        timerRef.current = null;
        setMounted(false);
      }, Math.max(0, duration) + 120);
    }
    return clearTimers;
  }, [open, duration]);

  return { mounted: mounted || open, visible: open ? visible : false };
}
