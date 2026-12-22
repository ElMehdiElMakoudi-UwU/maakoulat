"use client";

import { useEffect, useRef } from "react";

const DURATION = 600;

/** Montant qui défile jusqu'à sa valeur. Le rendu React contient toujours la valeur finale. */
export default function CountUp({ value, format }: { value: number; format: (n: number) => string }) {
  const el = useRef<HTMLSpanElement>(null);
  const from = useRef(0);
  const text = format(value);

  useEffect(() => {
    const node = el.current;
    const start = from.current;
    from.current = value;
    if (!node || start === value || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let raf = 0;
    const t0 = performance.now();
    const tick = (now: number) => {
      const p = Math.min(1, (now - t0) / DURATION);
      node.textContent = p < 1 ? format(Math.round(start + (value - start) * (1 - (1 - p) ** 3))) : text;
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      node.textContent = text;
    };
    // `format` change à chaque rendu ; `text` suffit à détecter un changement de langue
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value, text]);

  return <span ref={el}>{text}</span>;
}
