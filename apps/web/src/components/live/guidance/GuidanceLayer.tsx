'use client';

/**
 * A canvas laid over the camera preview that draws a guidance scene. It follows the preview's size
 * (ResizeObserver) and the screen's pixel density. Primitives tied to an anchor are moved to where
 * the tracker last saw their part, or left out while it is lost; the canvas repaints whenever the
 * tracker takes a new sample. Purely visual: it takes no input and holds no guidance state.
 */
import { useEffect, useRef } from 'react';
import type { AnchorTracker } from './anchors';
import { drawScene } from './draw';
import { resolveScene } from './layout';
import type { Scene } from './scene';

export function GuidanceLayer({ scene, mirrored, tracker = null, capturedAt }: { scene: Scene; mirrored: boolean; tracker?: AnchorTracker | null; capturedAt?: number }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const paint = () => {
      const { width, height } = canvas.getBoundingClientRect();
      const dpr = window.devicePixelRatio || 1;
      if (canvas.width !== Math.round(width * dpr) || canvas.height !== Math.round(height * dpr)) {
        canvas.width = Math.round(width * dpr);
        canvas.height = Math.round(height * dpr);
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      drawScene(ctx, resolveScene(scene, tracker, performance.now(), capturedAt), { width, height, mirrored });
    };
    paint();
    const observer = new ResizeObserver(paint);
    observer.observe(canvas);
    // Anchored graphics move with every tracker sample.
    let frame = 0;
    let seen = tracker?.version ?? 0;
    const isFresh = () => capturedAt === undefined || !!tracker?.canPlace(performance.now(), capturedAt);
    let fresh = isFresh();
    const tick = () => {
      const canPlace = isFresh();
      if (tracker && (tracker.version !== seen || canPlace !== fresh)) {
        seen = tracker.version;
        fresh = canPlace;
        paint();
      }
      frame = requestAnimationFrame(tick);
    };
    if (tracker && scene.some((p) => p.kind !== 'badge' || p.tone !== 'caution')) frame = requestAnimationFrame(tick);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [scene, mirrored, tracker, capturedAt]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden
      style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', pointerEvents: 'none' }}
    />
  );
}
