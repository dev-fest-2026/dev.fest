'use client';

/**
 * Dev only: preview of the guidance drawing layer. Pick a local picture or video (it never leaves the
 * browser; `?video=<url>` also works for a CORS-enabled URL). On a picture, each guidance situation
 * is drawn with sample coordinates. On a video, drag a box over a part: it is seeded as an anchor and
 * should follow the part, and disappear when the part can no longer be followed.
 */
import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { notFound } from 'next/navigation';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import FormControlLabel from '@mui/material/FormControlLabel';
import Stack from '@mui/material/Stack';
import Switch from '@mui/material/Switch';
import ToggleButton from '@mui/material/ToggleButton';
import ToggleButtonGroup from '@mui/material/ToggleButtonGroup';
import Typography from '@mui/material/Typography';
import { GuidanceLayer } from '@/components/live/guidance/GuidanceLayer';
import type { GridBox, Scene } from '@/components/live/guidance/scene';
import { useAnchors } from '@/components/live/guidance/useAnchors';

const SAMPLES: Record<string, Scene> = {
  instruction: [
    { kind: 'region', box: [380, 300, 620, 520], tone: 'guide', label: 'Side panel' },
    { kind: 'arrow', from: [500, 560], to: [500, 800], tone: 'guide', label: 'Slide right' },
  ],
  rotate: [
    { kind: 'marker', at: [450, 620], tone: 'guide' },
    { kind: 'rotate', at: [450, 620], radius: 70, clockwise: true, tone: 'guide', label: 'Screw A: turn clockwise' },
  ],
  correction: [
    { kind: 'marker', at: [300, 250], tone: 'wrong', label: 'Wrong screw' },
    { kind: 'arrow', from: [300, 250], to: [300, 600], tone: 'wrong' },
    { kind: 'marker', at: [300, 650], tone: 'guide', label: 'Use this hole' },
  ],
  success: [
    { kind: 'region', box: [380, 300, 620, 520], tone: 'success', label: 'Side panel' },
    { kind: 'badge', text: 'Looks done: press Check my step', tone: 'success' },
  ],
  uncertain: [{ kind: 'badge', text: "Can't see the panel: move the camera back", tone: 'caution' }],
  edges: [
    { kind: 'region', box: [-40, -40, 120, 200], tone: 'guide', label: 'Clipped at the corner' },
    { kind: 'marker', at: [980, 990], tone: 'caution', label: 'Edge label' },
  ],
};

const boxOf = (d: { y: number; x: number; y2: number; x2: number }): GridBox => [Math.min(d.y, d.y2), Math.min(d.x, d.x2), Math.max(d.y, d.y2), Math.max(d.x, d.x2)];

/** The tracked sample: a region on the part, a marker at its centre and an arrow above it, all moving with it. */
function trackedScene([y0, x0, y1, x1]: GridBox): Scene {
  const cx = (x0 + x1) / 2;
  return [
    { kind: 'region', box: [y0, x0, y1, x1], tone: 'guide', label: 'Tracked part', anchor: 'part' },
    { kind: 'marker', at: [(y0 + y1) / 2, cx], tone: 'guide', anchor: 'part' },
    { kind: 'arrow', from: [y0 - 20, cx], to: [y0 - 120, cx], tone: 'guide', anchor: 'part' },
  ];
}

export default function GuidancePreview() {
  const [sample, setSample] = useState('instruction');
  const [mirrored, setMirrored] = useState(false);
  const [media, setMedia] = useState<{ kind: 'image' | 'video'; url: string } | null>(null);
  const [drag, setDrag] = useState<{ y: number; x: number; y2: number; x2: number } | null>(null);
  const [seeded, setSeeded] = useState<GridBox | null>(null);
  const [status, setStatus] = useState('');
  const videoRef = useRef<HTMLVideoElement>(null);
  const isVideo = media?.kind === 'video';
  const tracker = useAnchors(videoRef, media?.kind === 'video' ? media.url : null);

  useEffect(() => {
    const url = new URLSearchParams(window.location.search).get('video');
    if (url) setMedia({ kind: 'video', url });
  }, []);

  // Readout of the anchor, for checking.
  useEffect(() => {
    if (!tracker || !seeded) return;
    const timer = setInterval(() => {
      const a = tracker.get('part');
      setStatus(a ? `tracking · confidence ${a.confidence.toFixed(2)} · box ${a.box.map(Math.round).join(', ')}` : 'lost: graphics hidden until the next seed');
    }, 250);
    return () => clearInterval(timer);
  }, [tracker, seeded]);

  if (process.env.NODE_ENV === 'production') notFound();

  // Pointer position as a grid point of the unmirrored frame.
  const grid = (e: PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const x = ((e.clientX - r.left) / r.width) * 1000;
    return { y: ((e.clientY - r.top) / r.height) * 1000, x: mirrored ? 1000 - x : x };
  };
  const finishDrag = () => {
    setDrag(null);
    if (!drag || !tracker) return;
    const box = boxOf(drag);
    const ok = tracker.seed('part', box, performance.now());
    setSeeded(ok ? box : null);
    setStatus(ok ? 'seeded' : 'nothing to follow in that box');
  };

  const scene: Scene = isVideo
    ? [...(seeded ? trackedScene(seeded) : []), ...(drag ? [{ kind: 'region' as const, box: boxOf(drag), tone: 'caution' as const }] : [])]
    : SAMPLES[sample]!;

  return (
    <Stack spacing={2} sx={{ p: 3, maxWidth: 720, mx: 'auto' }}>
      <Typography variant="h5">Guidance layer preview</Typography>
      <Stack direction="row" spacing={2} sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
        {!isVideo && (
          <ToggleButtonGroup size="small" exclusive value={sample} onChange={(_, v) => v && setSample(v)}>
            {Object.keys(SAMPLES).map((k) => (
              <ToggleButton key={k} value={k}>
                {k}
              </ToggleButton>
            ))}
          </ToggleButtonGroup>
        )}
        <FormControlLabel control={<Switch checked={mirrored} onChange={(e) => setMirrored(e.target.checked)} />} label="Mirrored" />
        <Button component="label" size="small" variant="outlined">
          Picture or video…
          <input
            hidden
            type="file"
            accept="image/*,video/*"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) setMedia({ kind: f.type.startsWith('video') ? 'video' : 'image', url: URL.createObjectURL(f) });
              setSeeded(null);
            }}
          />
        </Button>
      </Stack>
      {isVideo && (
        <Typography variant="body2" aria-live="polite">
          Drag a box over a part to track it. {status}
        </Typography>
      )}
      <Box
        onPointerDown={(e) => {
          if (!isVideo) return;
          const p = grid(e);
          setDrag({ ...p, y2: p.y, x2: p.x });
        }}
        onPointerMove={(e) => drag && setDrag({ ...drag, y2: grid(e).y, x2: grid(e).x })}
        onPointerUp={finishDrag}
        sx={{ position: 'relative', width: '100%', aspectRatio: '4 / 3', borderRadius: 1, overflow: 'hidden', touchAction: 'none', background: 'linear-gradient(135deg,#5d4037,#bcaaa4 55%,#eeeeee)' }}
      >
        {media?.kind === 'image' && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={media.url} alt="" style={{ width: '100%', height: '100%', objectFit: 'fill', transform: mirrored ? 'scaleX(-1)' : undefined }} />
        )}
        {isVideo && (
          <video ref={videoRef} src={media.url} crossOrigin="anonymous" muted loop autoPlay playsInline style={{ width: '100%', height: '100%', objectFit: 'fill', transform: mirrored ? 'scaleX(-1)' : undefined }} />
        )}
        <GuidanceLayer scene={scene} mirrored={mirrored} tracker={tracker} />
      </Box>
    </Stack>
  );
}
