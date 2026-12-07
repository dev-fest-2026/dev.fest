import { Suspense } from 'react';
import { notFound } from 'next/navigation';
import { ReplayHarness } from '@/components/live/ReplayHarness';

/** EXPERIMENT (docs/visual-perception/EXPERIMENT-MEDIAPIPE.md): development only. */
export default function ReplayPage({ searchParams }: PageProps<'/dev/replay'>) {
  if (process.env.NODE_ENV !== 'development') notFound();
  return (
    <Suspense fallback={null}>
      <Harness searchParams={searchParams} />
    </Suspense>
  );
}

async function Harness({ searchParams }: Pick<PageProps<'/dev/replay'>, 'searchParams'>) {
  const { clip, delegate } = await searchParams;
  return <ReplayHarness clip={typeof clip === 'string' ? clip : null} delegate={delegate === 'CPU' ? 'CPU' : 'GPU'} />;
}
