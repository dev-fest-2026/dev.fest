import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

/**
 * EXPERIMENT, development only: saves the replay's look frames and motion summaries for the offline
 * Gemini A/B (apps/api/scripts/eval-motion-evidence.mjs). Written to public/replay/ab/ (git-ignored).
 */
export async function POST(request: Request) {
  if (process.env.NODE_ENV !== 'development') return new Response(null, { status: 404 });
  const body = (await request.json()) as { name?: unknown };
  const name = typeof body.name === 'string' ? body.name.replace(/[^\w.-]/g, '_') : 'export';
  const dir = join(process.cwd(), 'public', 'replay', 'ab');
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, `${name}.json`), JSON.stringify(body));
  return Response.json({ saved: `public/replay/ab/${name}.json` });
}
