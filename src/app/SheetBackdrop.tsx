'use client';

import { useEffect, useRef, type CSSProperties } from 'react';

const ROWS = 25;
const COLUMNS = 23;
const LINE_INTERVAL = 22;

export default function SheetBackdrop() {
  const layer = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const node = layer.current;
    if (!node) return;
    const shell = node.closest<HTMLElement>('.land-v2');
    const lines = Array.from(node.querySelectorAll<HTMLElement>('i'));
    // Shuffle unique slots so rows and columns start one after another, never in batches.
    const order = lines.map((_, index) => index);
    for (let index = order.length - 1; index > 0; index--) {
      const other = Math.floor(Math.random() * (index + 1));
      [order[index], order[other]] = [order[other], order[index]];
    }
    lines.forEach((line, index) => line.style.setProperty('--line-delay', `${order[index] * LINE_INTERVAL}ms`));
    const motion = matchMedia('(prefers-reduced-motion: no-preference) and (hover: hover) and (pointer: fine)');
    let frame = 0;
    let previousTime = 0;
    let x = 0, y = 0, velocityX = 0, velocityY = 0, targetX = 0, targetY = 0;
    const animate = (time: number) => {
      const delta = previousTime ? Math.min((time - previousTime) / (1000 / 60), 2) : 1;
      previousTime = time;
      const damping = Math.pow(0.8, delta);
      velocityX = (velocityX + (targetX - x) * 0.012 * delta) * damping;
      velocityY = (velocityY + (targetY - y) * 0.012 * delta) * damping;
      x += velocityX * delta;
      y += velocityY * delta;
      node.style.transform = `translate3d(${x.toFixed(3)}px,${y.toFixed(3)}px,0)`;
      if (Math.abs(targetX - x) + Math.abs(targetY - y) + Math.abs(velocityX) + Math.abs(velocityY) > 0.015) {
        frame = requestAnimationFrame(animate);
      } else {
        frame = 0;
        previousTime = 0;
      }
    };
    const wake = () => { if (!frame) frame = requestAnimationFrame(animate); };
    const move = (event: PointerEvent) => {
      // Native scrollbar dragging must not drive the full-screen parallax layer.
      if (!motion.matches || event.pointerType !== 'mouse' || event.buttons !== 0 || event.clientX >= document.documentElement.clientWidth) return;
      targetX = (0.5 - event.clientX / window.innerWidth) * 28;
      targetY = (0.5 - event.clientY / window.innerHeight) * 20;
      wake();
    };
    const reset = () => {
      cancelAnimationFrame(frame);
      frame = 0;
      previousTime = 0;
      x = y = velocityX = velocityY = targetX = targetY = 0;
      node.style.transform = '';
    };
    const center = () => { if (motion.matches) { targetX = targetY = 0; wake(); } };
    const visibility = () => { if (document.hidden) reset(); };
    // Direct registration, anchors and intentional interaction need no waiting period.
    const skipIntro = () => { if (shell) shell.dataset.sheetSkip = 'true'; };
    if (window.location.hash || new URLSearchParams(window.location.search).has('registro')) skipIntro();
    window.addEventListener('pointermove', move, { passive: true });
    window.addEventListener('pointerdown', skipIntro, { once: true, passive: true });
    window.addEventListener('wheel', skipIntro, { once: true, passive: true });
    window.addEventListener('keydown', skipIntro, { once: true });
    document.documentElement.addEventListener('pointerleave', center);
    document.addEventListener('visibilitychange', visibility);
    motion.addEventListener('change', reset);
    return () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerdown', skipIntro);
      window.removeEventListener('wheel', skipIntro);
      window.removeEventListener('keydown', skipIntro);
      cancelAnimationFrame(frame);
      document.documentElement.removeEventListener('pointerleave', center);
      document.removeEventListener('visibilitychange', visibility);
      motion.removeEventListener('change', reset);
    };
  }, []);

  return <div className="sheet-motion" ref={layer} aria-hidden="true"><div className="sheet-zoom">
    {(['horizontal', 'vertical'] as const).map((axis) => {
      const count = axis === 'horizontal' ? ROWS : COLUMNS;
      return Array.from({ length: count }, (_, index) => {
        const position = `${100 * index / count}%`;
        return <i key={axis + index} className={axis} style={{
          [axis === 'horizontal' ? 'top' : 'left']: position,
          // Deterministic shuffled fallback also animates correctly before hydration / without JS.
          '--line-delay': `${(((index + (axis === 'vertical' ? ROWS : 0)) * 17 + 11) % (ROWS + COLUMNS)) * LINE_INTERVAL}ms`,
        } as CSSProperties} />;
      });
    })}
  </div></div>;
}
