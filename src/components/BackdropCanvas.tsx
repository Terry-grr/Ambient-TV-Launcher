import React, { useEffect, useRef, useState } from 'react';
import { AnimationQuality, WallpaperItem } from '../types/launcher';
import {
  ensurePolyHavenCropResolved,
  resolveWallpaperDisplayUrl,
  subscribePolyHavenCrops,
} from '../utils/albumStorage';
import {
  isPolyHavenCropRef,
  parsePolyHavenCropSlug,
} from '../utils/equirectCrop';

interface BackdropCanvasProps {
  wallpaper: WallpaperItem;
  nextWallpaper?: WallpaperItem | null;
  scrimOpacity: number;
  isAmbient: boolean;
  animationQuality?: AnimationQuality;
  fastTransition?: boolean;
  onImageError: (wallpaperId: string) => void;
}

export const BackdropCanvas: React.FC<BackdropCanvasProps> = ({
  wallpaper,
  nextWallpaper = null,
  scrimOpacity,
  isAmbient,
  animationQuality,
  fastTransition = false,
  onImageError,
}) => {
  const effectiveQuality: AnimationQuality =
    animationQuality ?? (fastTransition ? 'smooth' : 'polished');

  const [baseWallpaper, setBaseWallpaper] = useState<WallpaperItem>(wallpaper);
  const [incomingWallpaper, setIncomingWallpaper] = useState<WallpaperItem | null>(null);
  const [incomingVisible, setIncomingVisible] = useState(false);
  const [cropRevision, setCropRevision] = useState(0);

  const baseRef = useRef<WallpaperItem>(wallpaper);
  const incomingRef = useRef<WallpaperItem | null>(null);
  const incomingVisibleRef = useRef(false);
  const settleTimerRef = useRef<number | null>(null);
  const onImageErrorRef = useRef(onImageError);
  onImageErrorRef.current = onImageError;

  useEffect(() => {
    return subscribePolyHavenCrops(() => {
      setCropRevision((n) => n + 1);
    });
  }, []);

  // Self-heal active wallpaper if it references an unhydrated ph-crop:// panorama
  useEffect(() => {
    if (!isPolyHavenCropRef(wallpaper.imageUrl)) return;
    if (resolveWallpaperDisplayUrl(wallpaper.imageUrl)) return;
    const slug = parsePolyHavenCropSlug(wallpaper.imageUrl);
    if (!slug) {
      onImageErrorRef.current(wallpaper.id);
      return;
    }
    let active = true;
    void ensurePolyHavenCropResolved(slug).then((resolved) => {
      if (active && !resolved) {
        onImageErrorRef.current(wallpaper.id);
      }
    });
    return () => {
      active = false;
    };
  }, [wallpaper.id, wallpaper.imageUrl, cropRevision]);

  useEffect(() => {
    baseRef.current = baseWallpaper;
  }, [baseWallpaper]);

  useEffect(() => {
    incomingRef.current = incomingWallpaper;
    incomingVisibleRef.current = incomingVisible;
  }, [incomingWallpaper, incomingVisible]);

  useEffect(() => {
    if (wallpaper.id === baseRef.current.id && !incomingRef.current) {
      return;
    }

    if (settleTimerRef.current) {
      window.clearTimeout(settleTimerRef.current);
      settleTimerRef.current = null;
    }

    // If user cycles rapidly mid-crossfade, keep the visible incoming artwork as the new base
    if (incomingRef.current && incomingVisibleRef.current) {
      setBaseWallpaper(incomingRef.current);
      baseRef.current = incomingRef.current;
    }

    if (wallpaper.id === baseRef.current.id) {
      setIncomingWallpaper(null);
      setIncomingVisible(false);
      return;
    }

    const displayUrl = resolveWallpaperDisplayUrl(wallpaper.imageUrl);
    if (!displayUrl) {
      if (!isPolyHavenCropRef(wallpaper.imageUrl)) {
        onImageErrorRef.current(wallpaper.id);
      }
      return;
    }

    let cancelled = false;
    let raf1 = 0;
    let raf2 = 0;

    const loader = new Image();
    loader.referrerPolicy = 'no-referrer';

    const revealIncoming = () => {
      if (cancelled) return;
      if (effectiveQuality === 'basic') {
        setBaseWallpaper(wallpaper);
        setIncomingWallpaper(null);
        setIncomingVisible(false);
        return;
      }

      setIncomingWallpaper(wallpaper);
      setIncomingVisible(false);

      const settleDelayMs = effectiveQuality === 'smooth' ? 460 : 1020;

      raf1 = requestAnimationFrame(() => {
        raf2 = requestAnimationFrame(() => {
          if (cancelled) return;
          setIncomingVisible(true);
          settleTimerRef.current = window.setTimeout(() => {
            if (cancelled) return;
            setBaseWallpaper(wallpaper);
            setIncomingWallpaper(null);
            setIncomingVisible(false);
          }, settleDelayMs);
        });
      });
    };

    loader.onload = () => {
      if (cancelled) return;
      if (typeof loader.decode === 'function') {
        loader.decode().then(revealIncoming, revealIncoming);
      } else {
        revealIncoming();
      }
    };

    loader.onerror = () => {
      if (cancelled) return;
      onImageErrorRef.current(wallpaper.id);
    };

    loader.src = displayUrl;

    return () => {
      cancelled = true;
      loader.onload = null;
      loader.onerror = null;
      cancelAnimationFrame(raf1);
      cancelAnimationFrame(raf2);
      if (settleTimerRef.current) {
        window.clearTimeout(settleTimerRef.current);
        settleTimerRef.current = null;
      }
    };
  }, [wallpaper, effectiveQuality, cropRevision]);

  // Lazy preload strictly the next wallpaper once the current backdrop is settled
  useEffect(() => {
    if (
      !nextWallpaper ||
      nextWallpaper.id === wallpaper.id ||
      incomingWallpaper !== null
    ) {
      return;
    }
    const nextDisplayUrl = resolveWallpaperDisplayUrl(nextWallpaper.imageUrl);
    if (!nextDisplayUrl) {
      if (isPolyHavenCropRef(nextWallpaper.imageUrl)) {
        const slug = parsePolyHavenCropSlug(nextWallpaper.imageUrl);
        if (slug) {
          void ensurePolyHavenCropResolved(slug);
        }
      }
      return;
    }
    let cancelled = false;
    let preload: HTMLImageElement | null = null;
    const timer = window.setTimeout(() => {
      if (cancelled) return;
      preload = new Image();
      preload.referrerPolicy = 'no-referrer';
      preload.decoding = 'async';
      preload.src = nextDisplayUrl;
    }, 250);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      if (preload) {
        preload.src = '';
        preload = null;
      }
    };
  }, [nextWallpaper, wallpaper.id, incomingWallpaper, cropRevision]);

  const baseDisplayUrl = resolveWallpaperDisplayUrl(baseWallpaper.imageUrl);
  const incomingDisplayUrl = incomingWallpaper
    ? resolveWallpaperDisplayUrl(incomingWallpaper.imageUrl)
    : '';

  const incomingCrop = incomingWallpaper?.cropScale ?? 1;
  const incomingScale =
    (effectiveQuality === 'polished' || effectiveQuality === 'fluid') &&
    !incomingVisible
      ? incomingCrop * 1.024
      : incomingCrop;

  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden bg-[#07080A]">
      {/* Outgoing / Base Wallpaper Layer (remains at 100% underneath during crossfade) */}
      {baseDisplayUrl && (
        <img
          key={`base-${baseWallpaper.id}`}
          src={baseDisplayUrl}
          alt={baseWallpaper.title}
          referrerPolicy="no-referrer"
          onError={() => onImageError(baseWallpaper.id)}
          style={
            baseWallpaper.cropScale
              ? { transform: `scale(${baseWallpaper.cropScale})` }
              : undefined
          }
          className="absolute inset-0 h-full w-full object-cover"
        />
      )}

      {/* Overlapping Incoming Wallpaper Layer (pre-decoded, smoothly fades 0 -> 1 over base) */}
      {incomingWallpaper && incomingDisplayUrl && (
        <img
          key={`in-${incomingWallpaper.id}`}
          src={incomingDisplayUrl}
          alt={incomingWallpaper.title}
          referrerPolicy="no-referrer"
          style={{
            opacity: incomingVisible ? 1 : 0,
            transform:
              incomingScale !== 1 ? `scale(${incomingScale})` : undefined,
            transition:
              effectiveQuality === 'basic'
                ? 'none'
                : effectiveQuality === 'smooth'
                ? 'opacity 420ms ease-out'
                : 'opacity 950ms cubic-bezier(0.22, 1, 0.36, 1), transform 1100ms cubic-bezier(0.16, 1, 0.36, 1)',
          }}
          className="absolute inset-0 h-full w-full object-cover will-change-[opacity,transform]"
        />
      )}

      {/* Measured Scrim for WCAG AA Contrast on Clock, Weather & Dock */}
      <div
        className={`absolute inset-0 ${
          effectiveQuality === 'basic'
            ? ''
            : effectiveQuality === 'smooth'
            ? 'transition-opacity duration-300'
            : 'transition-opacity duration-700'
        }`}
        style={{
          opacity: isAmbient ? 0.22 : scrimOpacity,
          background:
            'linear-gradient(180deg, rgba(6,8,12,0.72) 0%, rgba(6,8,12,0.12) 34%, rgba(6,8,12,0.18) 60%, rgba(6,8,12,0.88) 100%)',
        }}
      />
    </div>
  );
};
