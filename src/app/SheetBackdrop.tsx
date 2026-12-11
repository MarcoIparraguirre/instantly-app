'use client';

import { useEffect, useRef } from 'react';

export default function SheetBackdrop() {
  const layer = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const node = layer.current;
    if (!node) return;
    node.querySelectorAll<HTMLElement>('i').forEach(line => {
      line.style.animationDelay = `${Math.round(Math.random() * 380)}ms`;
    });
    const motion = matchMedia('(prefers-reduced-motion: no-preference) and (hover: hover) and (pointer: fine)');
    let frame = 0;
    let nextTransform = '';
    const move = (event: PointerEvent) => {
      // Native scrollbar dragging must not drive the full-screen parallax layer.
      if (!motion.matches || event.pointerType !== 'mouse' || event.buttons !== 0 || event.clientX >= document.documentElement.clientWidth) return;
      const x = (0.5 - event.clientX / window.innerWidth) * 15;
      const y = (0.5 - event.clientY / window.innerHeight) * 11;
      nextTransform = `translate3d(${x}px,${y}px,0)`;
      if (!frame) frame = requestAnimationFrame(() => {
        node.style.transform = nextTransform;
        frame = 0;
      });
    };
    const reset = () => {
      cancelAnimationFrame(frame);
      frame = 0;
      node.style.transform = '';
    };
    window.addEventListener('pointermove', move, { passive: true });
    window.addEventListener('pointerdown', reset, { passive: true });
    document.documentElement.addEventListener('pointerleave', reset);
    motion.addEventListener('change', reset);
    return () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerdown', reset);
      cancelAnimationFrame(frame);
      document.documentElement.removeEventListener('pointerleave', reset);
      motion.removeEventListener('change', reset);
    };
  }, []);

  return <div className="sheet-motion" ref={layer} aria-hidden="true"><div className="sheet-zoom">
    {(['horizontal', 'vertical'] as const).map((axis) => {
      const count = axis === 'horizontal' ? 35 : 23;
      return Array.from({ length: count }, (_, index) => {
        const position = `${100 * index / count}%`;
        return <i key={axis + index} className={axis} style={{
          [axis === 'horizontal' ? 'top' : 'left']: position,
          animationDelay: `${((index * 17 + (axis === 'horizontal' ? 3 : 9)) % count) * 380 / count}ms`,
        }} />;
      });
    })}
  </div></div>;
}
