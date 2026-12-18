'use client';

/**
 * A canvas laid over the camera preview that draws a guidance scene. It follows the preview's size
 * (ResizeObserver) and the screen's pixel density. Primitives tied to an anchor are moved to where
 * the tracker last saw their part, or left out while it is lost; the canvas repaints whenever the
 * tracker takes a new sample. A tracking hold also appears as an accessible visibility prompt.
 */
import { useEffect, useRef, useState } from 'react';
import Alert from '@mui/material/Alert';
import type { AnchorTracker } from './anchors';
import { drawScene } from './draw';
import { resolveScene } from './layout';
import type { Scene } from './scene';

export function GuidanceLayer({ scene, mirrored, tracker = null, capturedAt }: { scene: Scene; mirrored: boolean; tracker?: AnchorTracker | null; capturedAt?: number }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [clearViewPrompt, setClearViewPrompt] = useState<string | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    let lastPrompt: string | null | undefined;
    const paint = () => {
      const prompt = capturedAt === undefined ? null : tracker?.clearViewPrompt ?? null;
      if (prompt !== lastPrompt) {
        lastPrompt = prompt;
        setClearViewPrompt(prompt);
      }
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
    if (tracker) frame = requestAnimationFrame(tick);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [scene, mirrored, tracker, capturedAt]);

  return (
    <>
      <canvas
        ref={canvasRef}
        aria-hidden
        style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', pointerEvents: 'none' }}
      />
      {clearViewPrompt && (
        <Alert severity="warning" role="status" sx={{ position: 'absolute', bottom: 8, left: 8, right: 8 }}>
          {clearViewPrompt}
        </Alert>
      )}
    </>
  );
}
