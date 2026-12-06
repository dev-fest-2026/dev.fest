'use client';
import { useEffect, useRef, useState, type ChangeEvent, type ReactNode } from 'react';
import CameraswitchOutlined from '@mui/icons-material/CameraswitchOutlined';
import Close from '@mui/icons-material/Close';
import FlashlightOffOutlined from '@mui/icons-material/FlashlightOffOutlined';
import FlashlightOnOutlined from '@mui/icons-material/FlashlightOnOutlined';
import FiberManualRecord from '@mui/icons-material/FiberManualRecord';
import PhotoCamera from '@mui/icons-material/PhotoCamera';
import Stop from '@mui/icons-material/Stop';
import Alert from '@mui/material/Alert';
import AlertTitle from '@mui/material/AlertTitle';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import CircularProgress from '@mui/material/CircularProgress';
import Dialog from '@mui/material/Dialog';
import Fab from '@mui/material/Fab';
import IconButton from '@mui/material/IconButton';
import LinearProgress from '@mui/material/LinearProgress';
import Stack from '@mui/material/Stack';
import ToggleButton from '@mui/material/ToggleButton';
import ToggleButtonGroup from '@mui/material/ToggleButtonGroup';
import Toolbar from '@mui/material/Toolbar';
import Tooltip from '@mui/material/Tooltip';
import Typography from '@mui/material/Typography';
import { MEDIA_LIMITS, type MediaRejected } from '@guidelens/shared';
import { ApiError } from '@/lib/api';
import { CheckList } from '../media/CheckList';
import { formatDuration } from '../media/format';
import { measureImageFile, measureQuality, type QualityReport } from './quality';
import { CAMERA_PROBLEMS, pickRecordingType, useCamera } from './useCamera';

export type CaptureMode = 'photo' | 'video';

interface Captured {
  file: File;
  url: string;
  kind: 'image' | 'video';
  quality: QualityReport | null;
}

interface CameraDialogProps {
  open: boolean;
  onClose: () => void;
  /** Shown in the top bar, e.g. the step's title. */
  title: string;
  initialMode?: CaptureMode;
  /** Uploads and submits the file. Throw to show the error; resolve to close. */
  onUse: (file: File, onProgress: (fraction: number) => void) => Promise<void>;
  /** Drawn over the live picture — reserved for AR guides (arrows, outlines). Empty for now. */
  overlay?: ReactNode;
}

/** Stops just under the API's limit, so a recording never fails the length check. */
const MAX_RECORDING_SECONDS = MEDIA_LIMITS.video.maxDurationSeconds - 1;

/** Full-screen camera: take a photo or record a short video, check it, then retake or use it. */
export function CameraDialog({ open, onClose, title, initialMode = 'photo', onUse, overlay }: CameraDialogProps) {
  const [mode, setMode] = useState<CaptureMode>(initialMode);
  const [captured, setCaptured] = useState<Captured | null>(null);
  const [recording, setRecording] = useState<{ startedAt: number; elapsed: number } | null>(null);
  const [upload, setUpload] = useState<{ progress: number } | null>(null);
  const [error, setError] = useState<unknown>(null);
  const { videoRef, ...camera } = useCamera(open && !captured);
  const recorderRef = useRef<MediaRecorder | null>(null);

  // Free the preview's object URL when it is replaced or the dialog unmounts.
  useEffect(() => () => void (captured && URL.revokeObjectURL(captured.url)), [captured]);

  // Recording timer, and the automatic stop at the length limit.
  useEffect(() => {
    if (!recording) return;
    const id = window.setInterval(() => {
      const elapsed = (Date.now() - recording.startedAt) / 1000;
      if (elapsed >= MAX_RECORDING_SECONDS) recorderRef.current?.stop();
      setRecording((r) => (r ? { ...r, elapsed } : r));
    }, 250);
    return () => window.clearInterval(id);
  }, [recording?.startedAt]); // eslint-disable-line react-hooks/exhaustive-deps

  function reset() {
    setCaptured(null);
    setError(null);
    setUpload(null);
  }

  function close() {
    if (upload) return;
    recorderRef.current?.stop();
    reset();
    onClose();
  }

  function frameQuality(): QualityReport | null {
    const video = videoRef.current;
    if (!video?.videoWidth) return null;
    return measureQuality(video, video.videoWidth, video.videoHeight);
  }

  async function takePhoto() {
    const video = videoRef.current;
    if (!video?.videoWidth) return;
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    canvas.getContext('2d')!.drawImage(video, 0, 0);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.9));
    if (!blob) return;
    const file = new File([blob], `photo-${Date.now()}.jpg`, { type: 'image/jpeg' });
    setCaptured({
      file,
      url: URL.createObjectURL(file),
      kind: 'image',
      quality: measureQuality(canvas, canvas.width, canvas.height),
    });
  }

  function startRecording() {
    if (!camera.stream) return;
    const type = pickRecordingType();
    const recorder = new MediaRecorder(camera.stream, type ? { mimeType: type } : undefined);
    const chunks: Blob[] = [];
    let lastFrame: QualityReport | null = null;
    recorder.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    recorder.onstop = () => {
      recorderRef.current = null;
      setRecording(null);
      const base = (recorder.mimeType || type || 'video/webm').split(';')[0]!;
      const file = new File(chunks, `video-${Date.now()}.${base === 'video/mp4' ? 'mp4' : 'webm'}`, { type: base });
      setCaptured({ file, url: URL.createObjectURL(file), kind: 'video', quality: lastFrame });
    };
    // Measure a frame just before the camera stops, for the darkness/blur hint.
    const stop = recorder.stop.bind(recorder);
    recorder.stop = () => {
      if (recorder.state === 'inactive') return;
      lastFrame = frameQuality();
      stop();
    };
    recorder.start(1000);
    recorderRef.current = recorder;
    setRecording({ startedAt: Date.now(), elapsed: 0 });
  }

  async function chooseFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    const kind = file.type.startsWith('video/') ? 'video' : 'image';
    const quality = kind === 'image' ? await measureImageFile(file).catch(() => null) : null;
    setCaptured({ file, url: URL.createObjectURL(file), kind, quality });
  }

  async function use() {
    if (!captured) return;
    setError(null);
    setUpload({ progress: 0 });
    try {
      await onUse(captured.file, (progress) => setUpload({ progress }));
      reset();
      onClose();
    } catch (e) {
      setError(e);
      setUpload(null);
    }
  }

  const rejected = error instanceof ApiError && error.status === 422 ? (error.body as MediaRejected) : null;
  const accept = mode === 'photo' ? MEDIA_LIMITS.image.contentTypes.join(',') : MEDIA_LIMITS.video.contentTypes.join(',');

  return (
    <Dialog
      open={open}
      onClose={close}
      fullScreen
      aria-labelledby="camera-title"
      slotProps={{ paper: { sx: { bgcolor: 'common.black', color: 'common.white' } } }}
    >
      <Toolbar sx={{ gap: 1 }}>
        <Tooltip title="Close camera">
          <span>
            <IconButton color="inherit" edge="start" aria-label="Close camera" onClick={close} disabled={!!upload}>
              <Close />
            </IconButton>
          </span>
        </Tooltip>
        <Typography id="camera-title" variant="h6" component="h2" noWrap sx={{ flexGrow: 1 }}>
          {title}
        </Typography>
        {!captured && camera.torchSupported && (
          <Tooltip title={camera.torchOn ? 'Turn light off' : 'Turn light on'}>
            <IconButton
              color="inherit"
              aria-label={camera.torchOn ? 'Turn light off' : 'Turn light on'}
              aria-pressed={camera.torchOn}
              onClick={() => void camera.setTorch(!camera.torchOn)}
            >
              {camera.torchOn ? <FlashlightOnOutlined /> : <FlashlightOffOutlined />}
            </IconButton>
          </Tooltip>
        )}
        {!captured && camera.ready && !recording && (
          <Tooltip title="Switch camera">
            <IconButton color="inherit" aria-label="Switch camera" onClick={camera.switchCamera}>
              <CameraswitchOutlined />
            </IconButton>
          </Tooltip>
        )}
      </Toolbar>

      <Box sx={{ position: 'relative', flexGrow: 1, minHeight: 0, display: 'grid', placeItems: 'center' }}>
        {captured ? (
          captured.kind === 'image' ? (
            <Box component="img" src={captured.url} alt="Your photo" sx={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain' }} />
          ) : (
            <Box component="video" src={captured.url} controls playsInline sx={{ maxWidth: '100%', maxHeight: '100%' }} />
          )
        ) : camera.problem ? (
          <Stack spacing={2} sx={{ p: 3, maxWidth: (theme) => theme.breakpoints.values.sm }}>
            <Alert
              severity="warning"
              action={
                camera.problem !== 'insecure' && camera.problem !== 'unsupported' ? (
                  <Button color="inherit" size="small" onClick={camera.retry}>
                    Try again
                  </Button>
                ) : undefined
              }
            >
              {CAMERA_PROBLEMS[camera.problem]}
            </Alert>
            <Button variant="contained" component="label">
              Choose a file
              <input hidden type="file" accept={accept} capture="environment" onChange={(e) => void chooseFile(e)} />
            </Button>
          </Stack>
        ) : (
          <>
            <Box
              component="video"
              ref={videoRef}
              muted
              playsInline
              autoPlay
              aria-label="Camera view"
              sx={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'contain' }}
            />
            {/* AR layer: sits exactly over the picture; draws nothing until guides are added. */}
            <Box aria-hidden sx={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}>
              {overlay}
            </Box>
            {!camera.ready && <CircularProgress color="inherit" aria-label="Opening camera" />}
            {recording && (
              <Chip
                color="error"
                icon={<FiberManualRecord />}
                label={`${formatDuration(recording.elapsed)} / ${formatDuration(MAX_RECORDING_SECONDS)}`}
                sx={{ position: 'absolute', top: (theme) => theme.spacing(2) }}
                role="timer"
              />
            )}
          </>
        )}
      </Box>

      <Stack spacing={2} sx={{ p: 2, pb: 3, alignItems: 'center' }}>
        {captured ? (
          <Stack spacing={2} sx={{ width: '100%', maxWidth: (theme) => theme.breakpoints.values.sm }}>
            {captured.quality && (captured.quality.tooDark || captured.quality.blurry) && (
              <Alert severity="warning">
                <AlertTitle>Check your {captured.kind === 'image' ? 'photo' : 'video'}</AlertTitle>
                {captured.quality.tooDark && <div>Too dark — add light or turn on the light.</div>}
                {captured.quality.blurry && <div>Blurry — hold still or move closer.</div>}
              </Alert>
            )}
            {rejected ? (
              <Alert severity="error">
                <AlertTitle>The file was not accepted</AlertTitle>
                <CheckList checks={rejected.checks} />
              </Alert>
            ) : error ? (
              <Alert severity="error">{error instanceof Error ? error.message : 'Upload failed'}</Alert>
            ) : null}
            {upload && (
              <LinearProgress
                variant={upload.progress < 1 ? 'determinate' : 'indeterminate'}
                value={upload.progress * 100}
                aria-label="Uploading"
              />
            )}
            <Stack direction="row" spacing={2}>
              <Button fullWidth variant="outlined" color="inherit" onClick={reset} disabled={!!upload}>
                Retake
              </Button>
              <Button
                fullWidth
                variant="contained"
                onClick={() => void use()}
                disabled={!!upload}
                startIcon={upload ? <CircularProgress size={16} color="inherit" /> : undefined}
              >
                Use this
              </Button>
            </Stack>
          </Stack>
        ) : (
          !camera.problem && (
            <>
              <ToggleButtonGroup
                exclusive
                size="small"
                value={mode}
                onChange={(_, value: CaptureMode | null) => value && setMode(value)}
                aria-label="Capture mode"
                disabled={!!recording}
                sx={{ '& .MuiToggleButton-root': { color: 'grey.400', borderColor: 'grey.700' }, '& .Mui-selected': { color: 'common.white' } }}
              >
                <ToggleButton value="photo">Photo</ToggleButton>
                <ToggleButton value="video">Video</ToggleButton>
              </ToggleButtonGroup>
              {mode === 'photo' ? (
                <Fab color="primary" aria-label="Take photo" disabled={!camera.ready} onClick={() => void takePhoto()}>
                  <PhotoCamera />
                </Fab>
              ) : recording ? (
                <Fab color="error" aria-label="Stop recording" onClick={() => recorderRef.current?.stop()}>
                  <Stop />
                </Fab>
              ) : (
                <Fab color="error" aria-label="Start recording" disabled={!camera.ready} onClick={startRecording}>
                  <FiberManualRecord />
                </Fab>
              )}
            </>
          )
        )}
      </Stack>
    </Dialog>
  );
}
