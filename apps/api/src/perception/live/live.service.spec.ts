import { ConflictException, UnprocessableEntityException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import type { LiveReportInput, PublicUser } from '@guidelens/shared';
import { LiveService } from './live.service.js';

const STEP_ID = '00000000-0000-4000-8000-000000000002';
const user = { id: 'u1' } as PublicUser;
const context = {
  step: {
    id: STEP_ID,
    title: 'Raise the thumb',
    instruction: 'Raise the thumb.',
    expectedResult: 'Thumb up.',
    requiredObjects: ['hand'],
    verificationCriteria: [{ id: 'c1', condition: 'The thumb is raised.', mandatory: true }],
  },
  commonMistakes: [],
  previousStep: null,
  nextStep: null,
};
// The Live session's part report (stage 1); the judge (stage 2) is a mocked text call.
const report = {
  visibility: 'GOOD',
  activity: 'IDLE',
  objects: [{ label: 'hand', presence: 'PRESENT', box2d: [100, 100, 500, 500] }],
  parts: [{ object: 'hand', part: 'thumb', evidence: 'left side', state: 'folded', sure: true, point: [300, 150], box2d: [250, 100, 350, 200] }],
  change: null,
};
const judgement = (status: string, evidence: string) => ({
  partChecks: [],
  criteria: [{ criterionId: 'c1', status, evidence }],
  stepStarted: true,
  mistake: null,
  viewRequest: null,
  guide: null,
});

function make(currentStepId = STEP_ID, checking = false, ctx: unknown = context, judged = judgement('SATISFIED', 'The thumb is not raised.')) {
  const attempts = {
    get: vi.fn(async () => ({ internId: 'u1', status: 'in_progress', currentStepId })),
    context: vi.fn(async () => ctx),
  };
  const config = { get: vi.fn(() => undefined) };
  const verification = { isChecking: vi.fn(() => checking) };
  const gemini = { generateStructured: vi.fn(async () => ({ data: judged, model: 'judge', latencyMs: 900, fallback: false })) };
  return new LiveService(attempts as never, config as never, verification as never, gemini as never);
}
const input = (over: Partial<LiveReportInput> = {}): LiveReportInput => ({
  stepId: STEP_ID,
  report,
  memory: null,
  trigger: 'CHANGE',
  moving: false,
  mode: 'live',
  latencyMs: 1200,
  framesSent: 2,
  totalTokens: 400,
  shadowOf: null,
  ...over,
});

describe('LiveService.session', () => {
  it('locks context trimming into the token (default 20K tokens, down to half)', async () => {
    const service = make();
    const create = vi.fn(async (_: unknown) => ({ name: 'tok' }));
    (service as unknown as { client: unknown }).client = { authTokens: { create } };
    (service as unknown as { config: { get: (k: string) => string | undefined } }).config = { get: (k) => (k === 'GEMINI_API_KEY' ? 'k' : undefined) };
    await service.session('a', user);
    const cfg = (create.mock.calls[0]![0] as { config: { liveConnectConstraints: { config: { contextWindowCompression: unknown } } } }).config.liveConnectConstraints.config;
    expect(cfg.contextWindowCompression).toEqual({ triggerTokens: '20000', slidingWindow: { targetTokens: '10000' } });
  });
});

describe('LiveService.context', () => {
  it('answers 409, not a crash, when the attempt has no current step', async () => {
    await expect(make(STEP_ID, false, { ...context, step: null }).context('a', user)).rejects.toBeInstanceOf(ConflictException);
  });
});

describe('LiveService.report', () => {
  it('refuses a report for a step the attempt has left', async () => {
    await expect(make('another-step').report('a', input(), user)).rejects.toBeInstanceOf(ConflictException);
  });

  it('refuses reports while a formal check runs', async () => {
    await expect(make(STEP_ID, true).report('a', input(), user)).rejects.toBeInstanceOf(ConflictException);
  });

  it('rejects a malformed report and a late one', async () => {
    const service = make();
    await expect(service.report('a', input({ report: { ...report, activity: 'WAITING' } }), user)).rejects.toBeInstanceOf(
      UnprocessableEntityException,
    );
    await expect(service.report('a', input({ latencyMs: 60_000 }), user)).rejects.toBeInstanceOf(UnprocessableEntityException);
  });

  it('guards a self-contradicting SATISFIED, so it can never become "looks done"', async () => {
    const result = await make().report('a', input(), user);
    expect(result.memory.lastCriteria).toEqual({ c1: 'NOT_VISIBLE' });
    expect(result.phase).not.toBe('READY_TO_VERIFY');
    expect(result.stepId).toBe(STEP_ID);
  });

  it('needs confirmations before "looks done", like /observe', async () => {
    const service = make(STEP_ID, false, context, judgement('SATISFIED', 'Thumb raised.'));
    const up = { ...report, parts: [{ ...report.parts[0]!, state: 'extended' }] };
    const first = await service.report('a', input({ report: up }), user);
    expect(first.phase).toBe('IN_PROGRESS');
    const second = await service.report('a', input({ report: up, memory: first.memory }), user);
    expect(second.phase).toBe('READY_TO_VERIFY');
  });

  it('sends Live only the objects to look for, never the expected result', async () => {
    const ctx = await make().context('a', user);
    expect(ctx.text).toContain('hand');
    expect(ctx.text).not.toMatch(/Thumb up|raised/i);
  });
});
