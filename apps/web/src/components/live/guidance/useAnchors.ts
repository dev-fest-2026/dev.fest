'use client';

/**
 * Feeds the anchor tracker: while `active`, the camera preview is sampled about ten times a second
 * into a small grey picture (TRACK_W×TRACK_H) stamped with performance.now(). Frames the model
 * analyses must be stamped on the same clock (performance.now() at capture) for `seed` to find them.
 */
import { useEffect, useState, type RefObject } from 'react';
import { AnchorTracker, TRACK_H, TRACK_W } from './anchors';

export const ANCHOR_SAMPLE_MS = 100;

export function useAnchors(videoRef: RefObject<HTMLVideoElement | null>, source: MediaStream | string | null): AnchorTracker | null {
  const [tracking, setTracking] = useState<{ source: MediaStream | string; tracker: AnchorTracker } | null>(null);

  useEffect(() => {
    const video = videoRef.current;
    if (!source || !video) return;
    const tr = new AnchorTracker();
    const canvas = document.createElement('canvas');
    canvas.width = TRACK_W;
    canvas.height = TRACK_H;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return;
    const gray = new Uint8ClampedArray(TRACK_W * TRACK_H);
    const sample = (at: number) => {
      if (!video.videoWidth || video.readyState < 2) return;
      ctx.drawImage(video, 0, 0, TRACK_W, TRACK_H);
      const rgba = ctx.getImageData(0, 0, TRACK_W, TRACK_H).data;
      for (let i = 0, j = 0; i < gray.length; i++, j += 4) gray[i] = (rgba[j]! * 77 + rgba[j + 1]! * 150 + rgba[j + 2]! * 29) >> 8;
      tr.push(gray, at);
    };
    let cancel: () => void;
    if (typeof video.requestVideoFrameCallback === 'function') {
      let frame = 0;
      let lastAt = -Infinity;
      const next: VideoFrameRequestCallback = (now) => {
        if (now - lastAt >= ANCHOR_SAMPLE_MS) {
          lastAt = now;
          sample(now);
        }
        frame = video.requestVideoFrameCallback(next);
      };
      frame = video.requestVideoFrameCallback(next);
      cancel = () => video.cancelVideoFrameCallback(frame);
    } else {
      let mediaTime = -1;
      const timer = setInterval(() => {
        if (video.currentTime === mediaTime || !video.videoWidth || video.readyState < 2) return;
        mediaTime = video.currentTime;
        sample(performance.now());
      }, ANCHOR_SAMPLE_MS);
      cancel = () => clearInterval(timer);
    }
    setTracking({ source, tracker: tr });
    return () => {
      cancel();
      setTracking(null);
    };
  }, [videoRef, source]);

  return tracking?.source === source ? tracking.tracker : null;
}
