'use client';
import { useId, useRef, useState, type DragEvent } from 'react';
import CloudUploadOutlined from '@mui/icons-material/CloudUploadOutlined';
import Alert from '@mui/material/Alert';
import AlertTitle from '@mui/material/AlertTitle';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import LinearProgress from '@mui/material/LinearProgress';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import {
  MEDIA_LIMITS,
  mediaKindForContentType,
  type MediaAsset,
  type MediaKind,
  type MediaRejected,
} from '@guidelens/shared';
import { ApiError, uploadFile } from '@/lib/api';
import { CheckList } from './CheckList';
import { formatBytes } from './format';

const VISUAL: MediaKind[] = ['image', 'video'];
const LIMITS_TEXT: Record<MediaKind, string> = {
  image: `JPEG, PNG or WebP up to ${formatBytes(MEDIA_LIMITS.image.maxBytes)}`,
  video: `MP4, WebM or MOV up to ${formatBytes(MEDIA_LIMITS.video.maxBytes)} and ${MEDIA_LIMITS.video.maxDurationSeconds} s`,
  pdf: `PDF up to ${formatBytes(MEDIA_LIMITS.pdf.maxBytes)} and ${MEDIA_LIMITS.pdf.maxPages} pages`,
};
const SIZE_TEXT = `at least ${MEDIA_LIMITS.image.minWidth}×${MEDIA_LIMITS.image.minHeight}`;
const KIND_WORDS: Record<MediaKind, string> = { image: 'photo', video: 'video', pdf: 'PDF manual' };

interface Item {
  key: string;
  name: string;
  progress: number;
  error?: string;
  rejected?: MediaRejected;
}

interface MediaUploaderProps {
  /** Called once per file that passed the checks. */
  onUploaded: (asset: MediaAsset) => Promise<unknown> | void;
  disabled?: boolean;
  /** What the drop zone is for, read by screen readers. */
  label?: string;
  /** Which kinds of file this drop zone takes. Default: photos and videos. */
  kinds?: MediaKind[];
}

/**
 * Drop zone + file picker. Files go up one at a time with a progress bar; the server's
 * checks decide. A rejected file shows which checks failed.
 */
export function MediaUploader({
  onUploaded,
  disabled = false,
  label = 'Reference photo or video',
  kinds = VISUAL,
}: MediaUploaderProps) {
  const accept = kinds.flatMap((k) => MEDIA_LIMITS[k].contentTypes).join(',');
  const words = kinds.map((k) => KIND_WORDS[k]).join(' or ');
  const limits = [...kinds.map((k) => LIMITS_TEXT[k]), ...(kinds.includes('image') ? [SIZE_TEXT] : [])].join(' · ');
  const inputId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [items, setItems] = useState<Item[]>([]);
  const [dragging, setDragging] = useState(false);
  const busy = items.some((i) => i.progress < 1 && !i.error && !i.rejected);

  const patch = (key: string, change: Partial<Item>) =>
    setItems((list) => list.map((i) => (i.key === key ? { ...i, ...change } : i)));

  async function handleFiles(files: FileList | null) {
    if (!files || disabled) return;
    for (const file of Array.from(files)) {
      const key = `${file.name}-${file.size}-${Date.now()}`;
      setItems((list) => [...list, { key, name: file.name, progress: 0 }]);

      // Quick local pre-check; the server's checks are the ones that count.
      const kind = file.type ? mediaKindForContentType(file.type) : null;
      if (file.type && (!kind || !kinds.includes(kind))) {
        patch(key, { error: 'This file type is not supported' });
        continue;
      }
      try {
        const asset = await uploadFile<MediaAsset>('/media', file, (p) => patch(key, { progress: p }));
        await onUploaded(asset);
        setItems((list) => list.filter((i) => i.key !== key));
      } catch (error) {
        if (error instanceof ApiError && error.status === 422 && isRejected(error.body)) {
          patch(key, { rejected: error.body });
        } else if (error instanceof ApiError && error.status === 415) {
          patch(key, { error: `This file is not a supported ${words}` });
        } else if (error instanceof ApiError && error.status === 413) {
          patch(key, { error: 'This file is too large' });
        } else {
          patch(key, { error: error instanceof Error ? error.message : 'Upload failed' });
        }
      }
    }
    if (inputRef.current) inputRef.current.value = '';
  }

  function onDrop(e: DragEvent) {
    e.preventDefault();
    setDragging(false);
    void handleFiles(e.dataTransfer.files);
  }

  return (
    <Stack spacing={1.5}>
      <Paper
        variant="outlined"
        onDragOver={(e) => {
          e.preventDefault();
          if (!disabled) setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={onDrop}
        sx={{
          p: 3,
          borderStyle: 'dashed',
          borderColor: dragging ? 'primary.main' : 'divider',
          bgcolor: dragging ? 'action.hover' : 'transparent',
          textAlign: 'center',
          opacity: disabled ? 0.6 : 1,
        }}
      >
        <CloudUploadOutlined color="action" aria-hidden />
        <Typography sx={{ mt: 1 }}>Drop a {words}, or</Typography>
        <Button component="label" htmlFor={inputId} variant="outlined" size="small" disabled={disabled || busy} sx={{ mt: 1 }}>
          Browse
          <Box
            component="input"
            id={inputId}
            ref={inputRef}
            type="file"
            accept={accept}
            multiple
            aria-label={label}
            disabled={disabled || busy}
            onChange={(e) => void handleFiles((e.target as HTMLInputElement).files)}
            sx={{ position: 'absolute', width: 1, height: 1, opacity: 0, overflow: 'hidden', pointerEvents: 'none' }}
          />
        </Button>
        <Typography variant="body2" color="text.secondary" sx={{ mt: 1.5 }}>
          {limits}
        </Typography>
      </Paper>

      {items.map((item) =>
        item.rejected ? (
          <Alert key={item.key} severity="error" onClose={() => setItems((l) => l.filter((i) => i.key !== item.key))}>
            <AlertTitle>{item.name} was not accepted</AlertTitle>
            <CheckList checks={item.rejected.checks} />
          </Alert>
        ) : item.error ? (
          <Alert key={item.key} severity="error" onClose={() => setItems((l) => l.filter((i) => i.key !== item.key))}>
            <AlertTitle>{item.name}</AlertTitle>
            {item.error}
          </Alert>
        ) : (
          <Box key={item.key} role="status">
            <Typography variant="body2">
              {item.progress < 1 ? `Uploading ${item.name}…` : `Checking ${item.name}…`}
            </Typography>
            <LinearProgress
              variant={item.progress < 1 ? 'determinate' : 'indeterminate'}
              value={item.progress * 100}
              aria-label={`Upload progress for ${item.name}`}
            />
          </Box>
        ),
      )}
    </Stack>
  );
}

function isRejected(body: unknown): body is MediaRejected {
  return !!body && typeof body === 'object' && Array.isArray((body as MediaRejected).checks);
}
