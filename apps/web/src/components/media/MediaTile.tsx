'use client';
import { useState } from 'react';
import DeleteOutlined from '@mui/icons-material/DeleteOutlined';
import ExpandMore from '@mui/icons-material/ExpandMore';
import PictureAsPdfOutlined from '@mui/icons-material/PictureAsPdfOutlined';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Card from '@mui/material/Card';
import CardActions from '@mui/material/CardActions';
import CardContent from '@mui/material/CardContent';
import CardMedia from '@mui/material/CardMedia';
import Collapse from '@mui/material/Collapse';
import IconButton from '@mui/material/IconButton';
import Stack from '@mui/material/Stack';
import Tooltip from '@mui/material/Tooltip';
import Typography from '@mui/material/Typography';
import type { MediaAsset } from '@guidelens/shared';
import { apiUrl } from '@/lib/api';
import { StatusChip } from '../StatusChip';
import { CheckList } from './CheckList';
import { formatBytes, formatDuration } from './format';

interface MediaTileProps {
  asset: MediaAsset;
  /** Shows a remove button when given. */
  onRemove?: () => void;
  removing?: boolean;
}

/** A stored photo or video: preview, what was measured, and its checks. */
export function MediaTile({ asset, onRemove, removing = false }: MediaTileProps) {
  const [showChecks, setShowChecks] = useState(false);
  const src = apiUrl(asset.contentPath);
  const name = asset.originalFilename ?? { image: 'Photo', video: 'Video', pdf: 'Manual' }[asset.kind];
  const facts = [
    asset.width && asset.height ? `${asset.width}×${asset.height}` : null,
    asset.durationSeconds ? formatDuration(asset.durationSeconds) : null,
    asset.pageCount ? `${asset.pageCount} pages` : null,
    formatBytes(asset.sizeBytes),
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <Card variant="outlined" sx={{ height: '100%', display: 'flex', flexDirection: 'column' }}>
      {asset.kind === 'pdf' ? (
        <Box
          component="a"
          href={src}
          target="_blank"
          rel="noopener"
          aria-label={`Open ${name}`}
          sx={{ aspectRatio: '4 / 3', display: 'grid', placeItems: 'center', bgcolor: 'action.hover', color: 'text.secondary' }}
        >
          <PictureAsPdfOutlined fontSize="large" aria-hidden />
        </Box>
      ) : asset.kind === 'image' ? (
        <CardMedia component="img" src={src} alt={name} loading="lazy" sx={{ aspectRatio: '4 / 3', objectFit: 'cover' }} />
      ) : (
        <CardMedia
          component="video"
          src={src}
          controls
          preload="metadata"
          aria-label={name}
          sx={{ aspectRatio: '4 / 3', objectFit: 'cover', bgcolor: 'common.black' }}
        />
      )}
      <CardContent sx={{ flexGrow: 1, pb: 0 }}>
        <Stack direction="row" spacing={1} sx={{ alignItems: 'center', justifyContent: 'space-between' }}>
          <Typography variant="body2" noWrap title={name}>
            {name}
          </Typography>
          <StatusChip status={asset.status} />
        </Stack>
        <Typography variant="caption" color="text.secondary">
          {facts}
        </Typography>
        <Collapse in={showChecks}>
          <CheckList checks={asset.checkResults} />
        </Collapse>
      </CardContent>
      <CardActions sx={{ justifyContent: 'space-between' }}>
        <Button
          size="small"
          onClick={() => setShowChecks((v) => !v)}
          aria-expanded={showChecks}
          endIcon={<ExpandMore sx={{ transform: showChecks ? 'rotate(180deg)' : 'none' }} />}
        >
          Checks
        </Button>
        {onRemove && (
          <Tooltip title="Remove from step">
            <span>
              <IconButton size="small" aria-label={`Remove ${name}`} onClick={onRemove} disabled={removing}>
                <DeleteOutlined fontSize="small" />
              </IconButton>
            </span>
          </Tooltip>
        )}
      </CardActions>
    </Card>
  );
}
