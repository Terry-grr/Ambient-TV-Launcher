import React, { useEffect, useState } from 'react';
import { FerrofluidIntensity } from '../types/launcher';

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
  borderRadius = 12,
  variant = 'tile',
  pulseActive = false,
  liteMode = false,
}) => {
  const [rect, setRect] = useState<RectBox | null>(null);
  const [measuredRadius, setMeasuredRadius] = useState<number | null>(null);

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
        x: eBox.left - cBox.left + container.scrollLeft,
        y: eBox.top - cBox.top + container.scrollTop,
        width: eBox.width,
        height: eBox.height,
      };

      setRect((current) =>
        current &&
        Math.abs(current.x - next.x) < 0.5 &&
        Math.abs(current.y - next.y) < 0.5 &&
        Math.abs(current.width - next.width) < 0.5 &&
        Math.abs(current.height - next.height) < 0.5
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
    container?.addEventListener('scroll', measure, { passive: true });

    return () => {
      cancelAnimationFrame(measureRaf);
      ro.disconnect();
      window.removeEventListener('resize', measure);
      container?.removeEventListener('scroll', measure);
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

  const boxShadow = liteMode
    ? `0 0 ${intensity === 'vivid' ? 10 : 6}px ${glowRgba}`
    : `0 0 ${intensity === 'subtle' ? 8 : intensity === 'vivid' ? 16 : 12}px ${glowRgba}`;

  const reducedMotion =
    typeof window !== 'undefined' &&
    window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute top-0 left-0 z-20 box-border will-change-[transform,opacity]"
      style={{
        width: `${targetW}px`,
        height: `${targetH}px`,
        borderRadius: `${targetR}px`,
        border: `${ringStrokeWidth}px solid ${crispColor}`,
        boxShadow,
        opacity: 1,
        transform: `translate3d(${targetX}px, ${targetY}px, 0)`,
        transition: reducedMotion
          ? 'none'
          : 'transform 180ms cubic-bezier(0.22, 1, 0.36, 1), opacity 140ms ease-out',
      }}
    />
  );
};
