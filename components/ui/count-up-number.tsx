"use client";

import { useEffect, useState } from "react";
import { useReducedMotion } from "framer-motion";

const DIGIT_REEL = ["0", "1", "2", "3", "4", "5", "6", "7", "8", "9", "0"] as const;
const REEL_EASING = "cubic-bezier(0.16, 1, 0.3, 1)";
const DIGIT_STAGGER_MS = 65;

interface CountUpNumberProps {
  value: number;
  /** Animation length in seconds. */
  duration?: number;
}

function resolveDigitIndex(digitChar: string, value: number, hasMounted: boolean): number {
  if (!hasMounted) return 0;
  const numeric = Number(digitChar);
  // Keep "0" at index 10 when value > 0 so 0->60 rolls cleanly and 59<->60 only shifts 1 slot.
  if (numeric === 0 && value > 0) return 10;
  return numeric;
}

/**
 * 60fps GPU-composited rolling digit odometer for small and medium metrics.
 * Screen readers read only the final number; reduced-motion users see plain text.
 */
export function CountUpNumber({ value, duration = 0.65 }: Readonly<CountUpNumberProps>) {
  const shouldReduceMotion = useReducedMotion();
  const [hasMounted, setHasMounted] = useState(false);

  useEffect(() => {
    if (shouldReduceMotion) return;
    let raf2 = 0;
    const raf1 = window.requestAnimationFrame(() => {
      raf2 = window.requestAnimationFrame(() => setHasMounted(true));
    });
    return () => {
      window.cancelAnimationFrame(raf1);
      if (raf2) window.cancelAnimationFrame(raf2);
    };
  }, [shouldReduceMotion]);

  if (shouldReduceMotion) return <>{value}</>;

  const formatted = String(value);
  const durationMs = Math.max(180, Math.round(duration * 1000));

  return (
    <>
      <span aria-hidden="true" className="inline-flex items-baseline tabular-nums">
        {Array.from(formatted).map((char, index) => {
          if (char < "0" || char > "9") {
            return <span key={`${index}-${char}`}>{char}</span>;
          }
          const targetIndex = resolveDigitIndex(char, value, hasMounted);
          const offsetPercent = -(targetIndex * 100) / DIGIT_REEL.length;
          const delayMs = index * DIGIT_STAGGER_MS;
          const transition = hasMounted
            ? `transform ${durationMs}ms ${REEL_EASING} ${delayMs}ms`
            : "none";

          return (
            <span
              key={index}
              className="relative inline-flex h-[1.15em] overflow-hidden align-top leading-[1.15]"
            >
              <span className="invisible select-none">{char}</span>
              <span
                data-digit-track="true"
                data-digit-index={String(targetIndex)}
                style={{
                  transform: `translate3d(0, ${offsetPercent}%, 0)`,
                  transition,
                }}
                className="absolute inset-x-0 top-0 flex flex-col items-center will-change-transform"
              >
                {DIGIT_REEL.map((reelDigit, reelIdx) => (
                  <span key={reelIdx} className="block h-[1.15em] leading-[1.15]">
                    {reelDigit}
                  </span>
                ))}
              </span>
            </span>
          );
        })}
      </span>
      <span className="sr-only">{value}</span>
    </>
  );
}
