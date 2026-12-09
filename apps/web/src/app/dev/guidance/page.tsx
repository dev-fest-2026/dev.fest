'use client';

/**
 * Dev only: preview of the guidance drawing layer over a still picture (pick any local image; it
 * never leaves the browser). Shows each guidance situation with sample coordinates so the drawing
 * can be checked without a camera or Gemini.
 */
import { useState } from 'react';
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
import type { Scene } from '@/components/live/guidance/scene';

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

export default function GuidancePreview() {
  const [sample, setSample] = useState('instruction');
  const [mirrored, setMirrored] = useState(false);
  const [image, setImage] = useState<string | null>(null);
  if (process.env.NODE_ENV === 'production') notFound();

  return (
    <Stack spacing={2} sx={{ p: 3, maxWidth: 720, mx: 'auto' }}>
      <Typography variant="h5">Guidance layer preview</Typography>
      <Stack direction="row" spacing={2} sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
        <ToggleButtonGroup size="small" exclusive value={sample} onChange={(_, v) => v && setSample(v)}>
          {Object.keys(SAMPLES).map((k) => (
            <ToggleButton key={k} value={k}>
              {k}
            </ToggleButton>
          ))}
        </ToggleButtonGroup>
        <FormControlLabel control={<Switch checked={mirrored} onChange={(e) => setMirrored(e.target.checked)} />} label="Mirrored" />
        <Button component="label" size="small" variant="outlined">
          Picture…
          <input hidden type="file" accept="image/*" onChange={(e) => e.target.files?.[0] && setImage(URL.createObjectURL(e.target.files[0]))} />
        </Button>
      </Stack>
      <Box sx={{ position: 'relative', width: '100%', aspectRatio: '4 / 3', borderRadius: 1, overflow: 'hidden', background: 'linear-gradient(135deg,#5d4037,#bcaaa4 55%,#eeeeee)' }}>
        {image && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={image} alt="" style={{ width: '100%', height: '100%', objectFit: 'fill', transform: mirrored ? 'scaleX(-1)' : undefined }} />
        )}
        <GuidanceLayer scene={SAMPLES[sample]} mirrored={mirrored} />
      </Box>
    </Stack>
  );
}
