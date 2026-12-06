'use client';
import { useCallback, useEffect, useRef, useState } from 'react';

export type CameraProblem = 'insecure' | 'unsupported' | 'denied' | 'no-camera' | 'busy' | 'unknown';
export type Facing = 'environment' | 'user';

export const CAMERA_PROBLEMS: Record<CameraProblem, string> = {
  insecure: 'The camera only works on a secure (https) address.',
  unsupported: 'This browser can’t open the camera.',
  denied: 'Camera access was blocked. Allow the camera in the browser settings, then try again.',
  'no-camera': 'No camera was found on this device.',
  busy: 'The camera is being used by another app. Close it, then try again.',
  unknown: 'The camera could not be opened.',
};

function problemOf(error: unknown): CameraProblem {
  const name = error instanceof DOMException ? error.name : '';
  if (name === 'NotAllowedError' || name === 'SecurityError') return 'denied';
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return 'no-camera';
  if (name === 'NotReadableError' || name === 'AbortError') return 'busy';
  return 'unknown';
}

/** What the browser allows at all; read at render time, only while the camera is wanted (client only). */
function supportProblem(): CameraProblem | null {
  if (!window.isSecureContext) return 'insecure';
  if (!navigator.mediaDevices?.getUserMedia) return 'unsupported';
  return null;
}

type TorchCapabilities = MediaTrackCapabilities & { torch?: boolean };

/**
 * Opens the camera (back camera first) while `active`, and stops it when inactive or unmounted.
 * Video only: proof recordings carry no sound, so the microphone is never asked for.
 */
export function useCamera(active: boolean) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [facing, setFacing] = useState<Facing>('environment');
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [problem, setProblem] = useState<CameraProblem | null>(null);
  const [torchOn, setTorchOn] = useState(false);
  const [retries, setRetries] = useState(0);
  const unsupported = active ? supportProblem() : null;

  useEffect(() => {
    if (!active || unsupported) return;
    let cancelled = false;
    let opened: MediaStream | null = null;
    navigator.mediaDevices
      .getUserMedia({
        video: { facingMode: { ideal: facing }, width: { ideal: 1920 }, height: { ideal: 1080 } },
        audio: false,
      })
      .then((s) => {
        if (cancelled) return s.getTracks().forEach((t) => t.stop());
        opened = s;
        setStream(s);
      })
      .catch((error: unknown) => {
        if (!cancelled) setProblem(problemOf(error));
      });
    return () => {
      cancelled = true;
      opened?.getTracks().forEach((t) => t.stop());
      setStream(null);
      setTorchOn(false);
    };
  }, [active, unsupported, facing, retries]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video || !stream) return;
    video.srcObject = stream;
    void video.play().catch(() => undefined);
  }, [stream]);

  const track = stream?.getVideoTracks()[0];
  const torchSupported = !!(track?.getCapabilities?.() as TorchCapabilities | undefined)?.torch;

  const setTorch = useCallback(
    async (on: boolean) => {
      if (!track) return;
      await track.applyConstraints({ advanced: [{ torch: on } as MediaTrackConstraintSet] });
      setTorchOn(on);
    },
    [track],
  );

  const switchCamera = useCallback(() => {
    setProblem(null);
    setFacing((f) => (f === 'environment' ? 'user' : 'environment'));
  }, []);

  const retry = useCallback(() => {
    setProblem(null);
    setRetries((n) => n + 1);
  }, []);

  return {
    videoRef,
    stream,
    ready: !!stream,
    facing,
    problem: unsupported ?? problem,
    torchSupported,
    torchOn,
    setTorch,
    switchCamera,
    retry,
  };
}

/** The first recording format this browser supports: MP4 on iPhone, WebM on Android/desktop. */
export function pickRecordingType(): string | undefined {
  if (typeof MediaRecorder === 'undefined') return undefined;
  return ['video/mp4;codecs=avc1', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'].find(
    (type) => MediaRecorder.isTypeSupported(type),
  );
}
