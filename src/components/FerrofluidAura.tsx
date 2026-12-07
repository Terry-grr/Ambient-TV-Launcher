import React, { useEffect, useRef, useState } from 'react';
import { AnimationQuality, FerrofluidIntensity } from '../types/launcher';

interface RectBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

interface FerrofluidAuraProps {
  containerRef: React.RefObject<HTMLElement | null>;
  activeKey: string | null;
  getElementByKey: (key: string) => HTMLElement | null;
  intensity: FerrofluidIntensity;
  animationQuality?: AnimationQuality;
  borderRadius?: number;
  variant?: 'tile' | 'row';
  pulseActive?: boolean;
  liteMode?: boolean;
}

export const FerrofluidAura: React.FC<FerrofluidAuraProps> = ({
  containerRef,
  activeKey,
  getElementByKey,
  intensity,
  animationQuality,
  borderRadius = 12,
  variant = 'tile',
  pulseActive = false,
  liteMode = false,
}) => {
  const effectiveQuality: AnimationQuality =
    animationQuality ?? (liteMode ? 'smooth' : 'polished');

  const [rect, setRect] = useState<RectBox | null>(null);
  const [measuredRadius, setMeasuredRadius] = useState<number | null>(null);
  const [wrapCycle, setWrapCycle] = useState(0);
  const prevActiveKeyRef = useRef<string | null>(activeKey);

  useEffect(() => {
    if (
      activeKey &&
      prevActiveKeyRef.current !== null &&
      prevActiveKeyRef.current !== activeKey &&
      effectiveQuality === 'polished'
    ) {
      setWrapCycle((c) => c + 1);
    }
    prevActiveKeyRef.current = activeKey;
  }, [activeKey, effectiveQuality]);

  useEffect(() => {
    const measure = () => {
      const container = containerRef.current;
      if (!container || !activeKey) {
        setRect((prev) => (prev === null ? prev : null));
        return;
      }
      const el = getElementByKey(activeKey);
      if (!el) {
        setRect((prev) => (prev === null ? prev : null));
        return;
      }

      const cBox = container.getBoundingClientRect();
      const eBox = el.getBoundingClientRect();
      if (eBox.width <= 0 || eBox.height <= 0) return;

      const rawRadius = Number.parseFloat(
        window.getComputedStyle(el).borderTopLeftRadius || '0'
      );
      const nextRadius =
        Number.isFinite(rawRadius) && rawRadius > 0 ? rawRadius : null;
      setMeasuredRadius((prev) =>
        prev === nextRadius ||
        (prev !== null && nextRadius !== null && Math.abs(prev - nextRadius) < 0.25)
          ? prev
          : nextRadius
      );

      const next: RectBox = {
        x: Math.round((eBox.left - cBox.left + container.scrollLeft) * 2) / 2,
        y: Math.round((eBox.top - cBox.top + container.scrollTop) * 2) / 2,
        width: Math.round(eBox.width * 2) / 2,
        height: Math.round(eBox.height * 2) / 2,
      };

      setRect((current) =>
        current &&
        Math.abs(current.x - next.x) < 1 &&
        Math.abs(current.y - next.y) < 1 &&
        Math.abs(current.width - next.width) < 1 &&
        Math.abs(current.height - next.height) < 1
          ? current
          : next
      );
    };

    measure();
    const measureRaf = requestAnimationFrame(measure);
    const container = containerRef.current;

    const ro = new ResizeObserver(() => measure());
    if (container) ro.observe(container);
    window.addEventListener('resize', measure);

    return () => {
      cancelAnimationFrame(measureRaf);
      ro.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [activeKey, containerRef, getElementByKey]);

  if (!rect) {
    return null;
  }

  const pad = variant === 'row' ? 2 : 3;
  const targetX = rect.x - pad;
  const targetY = rect.y - pad;
  const targetW = rect.width + pad * 2;
  const targetH = rect.height + pad * 2;
  const innerRadius = measuredRadius ?? borderRadius;
  const targetR = Math.max(0, innerRadius + pad);

  const ringStrokeWidth =
    intensity === 'subtle' ? 1.5 : intensity === 'vivid' ? 2.25 : 1.85;
  const crispColor = pulseActive ? '#FCD34D' : '#F4F8FF';

  const glowRgba = pulseActive
    ? intensity === 'subtle'
      ? 'rgba(245, 158, 11, 0.34)'
      : intensity === 'vivid'
      ? 'rgba(245, 158, 11, 0.68)'
      : 'rgba(245, 158, 11, 0.50)'
    : intensity === 'subtle'
    ? 'rgba(207, 230, 255, 0.34)'
    : intensity === 'vivid'
    ? 'rgba(207, 230, 255, 0.68)'
    : 'rgba(207, 230, 255, 0.50)';

  const boxShadow =
    effectiveQuality === 'basic'
      ? 'none'
      : effectiveQuality === 'smooth'
      ? `0 0 ${intensity === 'vivid' ? 10 : 6}px ${glowRgba}`
      : `0 0 ${intensity === 'subtle' ? 10 : intensity === 'vivid' ? 20 : 14}px ${glowRgba}`;

  const reducedMotion =
    typeof window !== 'undefined' &&
    window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

  const isBasic = effectiveQuality === 'basic' || reducedMotion;
  const isPolished = effectiveQuality === 'polished' && !reducedMotion;

  const moveTransition = isBasic
    ? 'none'
    : isPolished
    ? 'transform 210ms cubic-bezier(0.16, 1, 0.36, 1), opacity 160ms ease-out'
    : 'transform 140ms cubic-bezier(0.22, 1, 0.36, 1), opacity 120ms ease-out';

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute top-0 left-0 z-20 will-change-[transform,opacity]"
      style={{
        width: `${targetW}px`,
        height: `${targetH}px`,
        transform: `translate3d(${targetX}px, ${targetY}px, 0)`,
        transition: moveTransition,
      }}
    >
      <div
        key={isPolished ? `wrap-${wrapCycle}` : 'steady'}
        className={`relative h-full w-full overflow-hidden box-border ${
          isPolished && wrapCycle > 0 ? 'animate-ferro-wrap' : ''
        }`}
        style={{
          borderRadius: `${targetR}px`,
          border: `${ringStrokeWidth}px solid ${crispColor}`,
          boxShadow,
        }}
      >
        {isPolished && wrapCycle > 0 && (
          <div
            aria-hidden="true"
            className="animate-ferro-sheen pointer-events-none absolute inset-y-0 left-0 w-1/2"
            style={{
              background: pulseActive
                ? 'linear-gradient(90deg, transparent, rgba(252, 211, 77, 0.28), transparent)'
                : 'linear-gradient(90deg, transparent, rgba(244, 248, 255, 0.26), transparent)',
            }}
          />
        )}
      </div>
    </div>
  );
};
