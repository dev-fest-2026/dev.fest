// EXPERIMENT: summarises a real camera run from the API log (API_LOG_FILE): every Live report is one
// `[live-observe] {json}` line written by LiveService. Shadow lines carry the /observe answer for the
// same frame, so both observers can be compared look by look.
//
//   node scripts/live-eval/summarize-log.mjs <api.log> [--since 2026-12-08T18:00]
import fs from 'node:fs';

const [file, ...rest] = process.argv.slice(2);
const since = rest[rest.indexOf('--since') + 1];
const lines = fs.readFileSync(file, 'utf8').split('\n').filter((l) => l.includes('[live-observe] '));
const rows = lines
  .map((l) => JSON.parse(l.slice(l.indexOf('[live-observe] ') + 15)))
  .filter((r) => !since || rest.indexOf('--since') < 0 || r.t >= since);

const pct = (xs, p) => (xs.length ? [...xs].sort((a, b) => a - b)[Math.min(xs.length - 1, Math.floor(p * xs.length))] : null);
const count = (xs) => xs.reduce((m, x) => ((m[x] = (m[x] ?? 0) + 1), m), {});

for (const mode of ['live', 'shadow']) {
  const rs = rows.filter((r) => r.mode === mode);
  if (!rs.length) continue;
  const ok = rs.filter((r) => !r.rejected);
  const lat = ok.map((r) => r.latencyMs);
  const summary = {
    mode,
    reports: rs.length,
    rejected: count(rs.filter((r) => r.rejected).map((r) => r.rejected)),
    latencyMs: { mean: Math.round(lat.reduce((a, b) => a + b, 0) / (lat.length || 1)), p90: pct(lat, 0.9) },
    maxSessionTokens: Math.max(0, ...ok.map((r) => r.totalTokens ?? 0)),
    framesPerReport: +(ok.reduce((a, r) => a + r.framesSent, 0) / (ok.length || 1)).toFixed(1),
    triggers: count(ok.map((r) => r.trigger)),
    phases: count(ok.map((r) => r.phase)),
    // Candidates are what decide() saw before confirmation: each one is a correction or "looks
    // done" that would be said if it repeated. Check them against the video by hand.
    mistakeCandidates: ok.filter((r) => r.candidate === 'MISTAKE').map((r) => `${r.t.slice(11, 19)} ${r.sees}`),
    readyCandidates: ok.filter((r) => r.candidate === 'READY_TO_VERIFY').map((r) => `${r.t.slice(11, 19)} ${r.sees}`),
    said: ok.filter((r) => r.says).map((r) => `${r.t.slice(11, 19)} ${r.says}`),
    guardFlags: count(ok.flatMap((r) => r.guard ?? []).map((f) => f.split(':')[0])),
    actions: ok.filter((r) => r.change).map((r) => `${r.t.slice(11, 19)} ${r.change}`),
    objectsWithBox: ok.filter((r) => (r.objects ?? []).some((o) => o.endsWith('+box'))).length,
  };
  if (mode === 'shadow') {
    const paired = ok.filter((r) => r.heartbeat);
    summary.vsHeartbeat = {
      pairs: paired.length,
      samePhase: paired.filter((r) => r.phase === r.heartbeat.phase).length,
      sameCriteria: paired.filter((r) => JSON.stringify(r.criteria) === JSON.stringify(r.heartbeat.criteria)).length,
      liveOnlyAction: paired.filter((r) => r.change && !r.heartbeat.change).length,
      heartbeatOnlyAction: paired.filter((r) => !r.change && r.heartbeat.change).length,
      heartbeatLatencyMs: Math.round(paired.reduce((a, r) => a + r.heartbeat.latencyMs, 0) / (paired.length || 1)),
      disagreements: paired
        .filter((r) => r.phase !== r.heartbeat.phase)
        .map((r) => `${r.t.slice(11, 19)} live ${r.phase} vs heartbeat ${r.heartbeat.phase} | live "${r.sees}" | heartbeat "${r.heartbeat.observedState}"`),
    };
  }
  console.log(JSON.stringify(summary, null, 1));
}
