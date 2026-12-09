'use client';

/**
 * Feeds the anchor tracker: while `active`, the camera preview is sampled about ten times a second
 * into a small grey picture (TRACK_W×TRACK_H) stamped with performance.now(). Frames the model
 * analyses must be stamped on the same clock (performance.now() at capture) for `seed` to find them.
 */
import { useEffect, useState, type RefObject } from 'react';
import { AnchorTracker, TRACK_H, TRACK_W } from './anchors';

export const ANCHOR_SAMPLE_MS = 100;

export function useAnchors(videoRef: RefObject<HTMLVideoElement | null>, active: boolean): AnchorTracker | null {
  const [tracker, setTracker] = useState<AnchorTracker | null>(null);

  useEffect(() => {
    if (!active) return;
    const tr = new AnchorTracker();
    const canvas = document.createElement('canvas');
    canvas.width = TRACK_W;
    canvas.height = TRACK_H;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return;
    const gray = new Uint8ClampedArray(TRACK_W * TRACK_H);
    const timer = setInterval(() => {
      const video = videoRef.current;
      if (!video?.videoWidth || video.readyState < 2) return;
      ctx.drawImage(video, 0, 0, TRACK_W, TRACK_H);
      const rgba = ctx.getImageData(0, 0, TRACK_W, TRACK_H).data;
      for (let i = 0, j = 0; i < gray.length; i++, j += 4) gray[i] = (rgba[j]! * 77 + rgba[j + 1]! * 150 + rgba[j + 2]! * 29) >> 8;
      tr.push(gray, performance.now());
    }, ANCHOR_SAMPLE_MS);
    setTracker(tr);
    return () => {
      clearInterval(timer);
      setTracker(null);
    };
  }, [videoRef, active]);

  return tracker;
}
