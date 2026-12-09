'use client';

/**
 * A canvas laid over the camera preview that draws a guidance scene. It follows the preview's size
 * (ResizeObserver) and the screen's pixel density, and redraws when the scene changes. Purely
 * visual: it takes no input and holds no guidance state.
 */
import { useEffect, useRef } from 'react';
import { drawScene } from './draw';
import type { Scene } from './scene';

export function GuidanceLayer({ scene, mirrored }: { scene: Scene; mirrored: boolean }) {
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
      drawScene(ctx, scene, { width, height, mirrored });
    };
    paint();
    const observer = new ResizeObserver(paint);
    observer.observe(canvas);
    return () => observer.disconnect();
  }, [scene, mirrored]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden
      style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', pointerEvents: 'none' }}
    />
  );
}
