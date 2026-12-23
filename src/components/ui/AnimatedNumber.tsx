import React, { useEffect, useRef, useState } from 'react';
import { formatMoney } from '../../domain/money.ts';
import { CurrencyCode } from '../../domain/types.ts';

interface Props {
  valueMinor: number;
  currency: CurrencyCode;
  signed?: boolean;
  durationMs?: number;
  className?: string;
}

export const AnimatedMoney: React.FC<Props> = ({
  valueMinor,
  currency,
  signed = false,
  durationMs = 700,
  className = '',
}) => {
  const [displayMinor, setDisplayMinor] = useState(valueMinor);
  const previousRef = useRef(0);
  const hasMountedRef = useRef(false);

  useEffect(() => {
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    if (prefersReduced) {
      previousRef.current = valueMinor;
      setDisplayMinor(valueMinor);
      return;
    }

    const from = hasMountedRef.current ? previousRef.current : 0;
    const to = valueMinor;
    hasMountedRef.current = true;

    if (from === to) {
      setDisplayMinor(to);
      return;
    }

    let rafId = 0;
    const startTime = performance.now();
    const diff = to - from;

    const tick = (now: number) => {
      const elapsed = now - startTime;
      const t = Math.min(1, elapsed / durationMs);
      // Smooth ease-out expo curve
      const eased = t === 1 ? 1 : 1 - Math.pow(2, -10 * t);
      const next = Math.round(from + diff * eased);
      setDisplayMinor(next);
      if (t < 1) {
        rafId = requestAnimationFrame(tick);
      } else {
        previousRef.current = to;
      }
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [valueMinor, durationMs]);

  return (
    <span className={className}>
      {formatMoney(displayMinor, currency, { signed })}
    </span>
  );
};
