import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LiveSessionClient, type SocketLike } from './liveSession';

class FakeSocket implements SocketLike {
  readyState = 0;
  sent: Record<string, unknown>[] = [];
  onopen: (() => void) | null = null;
  onclose: ((e: { code: number; reason: string }) => void) | null = null;
  onerror: (() => void) | null = null;
  onmessage: ((e: { data: unknown }) => void) | null = null;
  constructor(readonly url: string) {}
  send(data: string) {
    this.sent.push(JSON.parse(data));
  }
  close() {
    this.readyState = 3;
  }
  open() {
    this.readyState = 1;
    this.onopen?.();
  }
  server(msg: unknown) {
    this.onmessage?.({ data: JSON.stringify(msg) });
  }
  drop() {
    this.readyState = 3;
    this.onclose?.({ code: 1006, reason: 'lost' });
  }
}

const flush = () => new Promise((r) => setTimeout(r, 0));

function setup() {
  const sockets: FakeSocket[] = [];
  const token = vi.fn(async () => ({ token: 'tok', model: 'm', url: 'wss://live', expiresAt: '' }));
  let t = 0;
  const client = new LiveSessionClient({
    token,
    connect: (url) => {
      const s = new FakeSocket(url);
      sockets.push(s);
      return s;
    },
    now: () => t,
  });
  const openLast = async (handle?: string) => {
    await flush();
    const s = sockets.at(-1)!;
    s.open();
    s.server({ setupComplete: {} });
    if (handle) s.server({ sessionResumptionUpdate: { newHandle: handle } });
    await flush();
    return s;
  };
  return { client, sockets, token, openLast, tick: (ms: number) => (t += ms) };
}

describe('LiveSessionClient', () => {
  beforeEach(() => vi.useRealTimers());
  afterEach(() => vi.useRealTimers());

  it('connects with the ephemeral token and resolves a report with its latency', async () => {
    const { client, openLast, tick } = setup();
    const started = client.start();
    const s = await openLast();
    await started;
    expect(s.url).toBe('wss://live?access_token=tok');
    client.sendFrame('AAAA');
    const pending = client.report(5000);
    await flush();
    expect(s.sent.at(-1)).toEqual({ realtimeInput: { text: 'Report now.' } });
    tick(900);
    s.server({ toolCall: { functionCalls: [{ id: '1', name: 'report_observation', args: { x: 1 } }] } });
    await expect(pending).resolves.toMatchObject({ args: { x: 1 }, latencyMs: 900, framesSent: 1 });
  });

  it('ignores calls the model makes on its own, but still answers them', async () => {
    const { client, openLast } = setup();
    const started = client.start();
    const s = await openLast();
    await started;
    s.server({ toolCall: { functionCalls: [{ id: '9', name: 'report_observation', args: {} }] } });
    await flush();
    expect(s.sent.at(-1)).toMatchObject({ toolResponse: { functionResponses: [{ id: '9' }] } });
  });

  it('repeats the step text with every report, so context trimming never loses it', async () => {
    const { client, openLast } = setup();
    const ctx = client.setContext('STEP 1');
    const s = await openLast();
    await ctx;
    void client.report(5000).catch(() => undefined);
    await flush();
    expect(s.sent.at(-1)).toEqual({ realtimeInput: { text: "Report now.\nSTEP 1" } });
  });

  it('allows one pending report and times out', async () => {
    const { client, openLast } = setup();
    const started = client.start();
    await openLast();
    await started;
    const first = client.report(20);
    await expect(client.report(20)).rejects.toThrow('already pending');
    await expect(first).rejects.toThrow('timed out');
  });

  it('a lost connection fails the pending report, then resumes with the handle and re-sends the step', async () => {
    const { client, sockets, token, openLast } = setup();
    const ctx = client.setContext('STEP 1');
    const s1 = await openLast('h1');
    await ctx;
    const pending = client.report(5000);
    await flush();
    s1.drop();
    await expect(pending).rejects.toThrow('reconnecting');
    const again = client.start();
    const s2 = await openLast();
    await again;
    expect(sockets).toHaveLength(2);
    expect(token).toHaveBeenCalledTimes(1); // resumed with the same token
    expect(s2.sent[0]).toEqual({ setup: { sessionResumption: { handle: 'h1' } } });
    expect(s2.sent).toContainEqual({ realtimeInput: { text: 'STEP 1' } });
  });

  it('restart drops the session: new token, no resumption handle, pending report failed', async () => {
    const { client, sockets, token, openLast } = setup();
    const ctx = client.setContext('STEP 1');
    await openLast('h1');
    await ctx;
    const pending = client.report(5000);
    await flush();
    client.restart();
    await expect(pending).rejects.toThrow('restarted');
    const again = client.setContext('STEP 2');
    const s2 = await openLast();
    await again;
    expect(token).toHaveBeenCalledTimes(2);
    expect(s2.sent[0]).toEqual({ setup: {} });
    expect(s2.sent).toContainEqual({ realtimeInput: { text: 'STEP 2' } });
    expect(s2.sent).not.toContainEqual({ realtimeInput: { text: 'STEP 1' } });
    expect(sockets).toHaveLength(2);
  });

  it('a refused resume is not retried forever: the next try takes a new token', async () => {
    const { client, sockets, token, openLast } = setup();
    const started = client.start();
    const s1 = await openLast('h1');
    await started;
    s1.drop();
    const refused = client.start();
    await flush();
    sockets.at(-1)!.drop();
    await expect(refused).rejects.toThrow('closed during setup');
    const again = client.start();
    const s3 = await openLast();
    await again;
    expect(token).toHaveBeenCalledTimes(2);
    expect(s3.sent[0]).toEqual({ setup: {} });
  });

  it('drops frames while the session is down instead of queueing them', () => {
    const { client } = setup();
    expect(client.sendFrame('AAAA')).toBe(false);
  });
});
