import type { LiveSession } from '@guidelens/shared';

/**
 * EXPERIMENT (experiment/gemini-live-perception): one Gemini Live session per attempt, in the
 * browser, with an ephemeral token from the API (config locked there). Only tool calls are used;
 * the model's audio is never played. Plain TypeScript with an injected socket, so it is tested
 * without a network (liveSession.test.ts).
 *
 * - report(): sends "Report now." with the step text again (context trimming may have dropped the
 *   first copy), and resolves with the next report_observation call; one at a time.
 * - Calls the model makes on its own (proactive) are answered and ignored.
 * - A dropped connection or goAway reconnects with the resumption handle (same token: resuming is
 *   not a token use); with no handle a fresh token is fetched. Context is sent again either way.
 */
export interface SocketLike {
  readyState: number;
  send(data: string): void;
  close(): void;
  onopen: (() => void) | null;
  onclose: ((e: { code: number; reason: string }) => void) | null;
  onerror: (() => void) | null;
  onmessage: ((e: { data: unknown }) => void) | null;
}

export interface LiveSessionDeps {
  token: () => Promise<LiveSession>;
  connect: (url: string) => SocketLike;
  now: () => number;
  log?: (event: string, detail?: unknown) => void;
}

export interface LiveReport {
  args: unknown;
  latencyMs: number;
  framesSent: number;
  totalTokens: number | null;
}

type Pending = { at: number; resolve: (r: LiveReport) => void; reject: (e: Error) => void; timer: ReturnType<typeof setTimeout> };

const OPEN = 1;

/** The parts of a Live server message this client reads. */
interface ServerMessage {
  setupComplete?: unknown;
  sessionResumptionUpdate?: { newHandle?: string };
  usageMetadata?: { totalTokenCount?: number };
  goAway?: unknown;
  toolCall?: { functionCalls?: { id: string; name: string; args: unknown }[] };
}
const parse = async (data: unknown): Promise<ServerMessage> => {
  if (typeof data === 'string') return JSON.parse(data);
  if (data && typeof (data as Blob).text === 'function') return JSON.parse(await (data as Blob).text());
  return JSON.parse(new TextDecoder().decode(data as ArrayBuffer));
};

export class LiveSessionClient {
  private ws: SocketLike | null = null;
  private session: LiveSession | null = null;
  private handle: string | null = null;
  private ready: Promise<void> | null = null;
  private pending: Pending | null = null;
  private context: string | null = null;
  private framesSent = 0;
  private totalTokens: number | null = null;
  private closed = false;
  private requesting = false;
  reconnects = 0;

  constructor(private readonly deps: LiveSessionDeps) {}

  /** Opens (or reuses) the session. Rejects if the token or the setup fails. */
  start(): Promise<void> {
    if (this.closed) return Promise.reject(new Error('Live session closed'));
    this.ready ??= this.open().catch((e) => {
      this.ready = null;
      // A refused resume must not be retried forever: the next try takes a new token.
      if (this.handle) {
        this.handle = null;
        this.session = null;
      }
      this.deps.log?.('live:openFailed', (e as Error).message);
      throw e;
    });
    return this.ready;
  }

  private async open(): Promise<void> {
    if (!this.session || !this.handle) this.session = await this.deps.token();
    const { url, token } = this.session;
    const ws = this.deps.connect(`${url}?access_token=${encodeURIComponent(token)}`);
    this.ws = ws;
    await new Promise<void>((resolve, reject) => {
      ws.onopen = () => ws.send(JSON.stringify({ setup: this.handle ? { sessionResumption: { handle: this.handle } } : {} }));
      ws.onerror = () => reject(new Error('Live connection failed'));
      ws.onclose = (e) => {
        reject(new Error(`Live closed during setup (${e.code} ${e.reason})`));
        this.lost(ws, e);
      };
      ws.onmessage = (m) => {
        void parse(m.data).then((msg) => {
          if (msg.setupComplete) {
            ws.onclose = (e) => this.lost(ws, e);
            resolve();
          }
          this.handleMessage(ws, msg);
        });
      };
    });
    this.deps.log?.('live:open', { resumed: !!this.handle, reconnects: this.reconnects });
    if (this.context) this.sendText(this.context);
  }

  private handleMessage(ws: SocketLike, msg: ServerMessage) {
    if (msg.sessionResumptionUpdate?.newHandle) this.handle = msg.sessionResumptionUpdate.newHandle;
    if (typeof msg.usageMetadata?.totalTokenCount === 'number') this.totalTokens = msg.usageMetadata.totalTokenCount;
    if (msg.goAway) {
      this.deps.log?.('live:goAway', msg.goAway);
      this.reconnect(ws);
    }
    for (const call of msg.toolCall?.functionCalls ?? []) {
      ws.send(JSON.stringify({ toolResponse: { functionResponses: [{ id: call.id, name: call.name, response: { ok: true } }] } }));
      const p = this.pending;
      if (call.name !== 'report_observation' || !p) {
        this.deps.log?.('live:unprompted');
        continue;
      }
      clearTimeout(p.timer);
      this.pending = null;
      p.resolve({ args: call.args, latencyMs: Math.round(this.deps.now() - p.at), framesSent: this.framesSent, totalTokens: this.totalTokens });
      this.framesSent = 0;
    }
  }

  private lost(ws: SocketLike, e: { code: number; reason: string }) {
    if (ws !== this.ws || this.closed) return;
    this.deps.log?.('live:closed', { code: e.code, reason: e.reason });
    this.reconnect(ws);
  }

  private reconnect(ws: SocketLike) {
    if (ws !== this.ws || this.closed) return;
    this.ws = null;
    this.ready = null;
    this.reconnects++;
    this.fail('Live session reconnecting');
    try {
      ws.close();
    } catch {
      /* already closed */
    }
  }

  private fail(message: string) {
    const p = this.pending;
    if (!p) return;
    clearTimeout(p.timer);
    this.pending = null;
    p.reject(new Error(message));
  }

  private sendText(text: string) {
    if (this.ws?.readyState === OPEN) this.ws.send(JSON.stringify({ realtimeInput: { text } }));
  }

  /** The step the session must report on; kept and re-sent after a reconnect. */
  async setContext(text: string): Promise<void> {
    this.context = text;
    await this.start();
    this.sendText(text);
  }

  /** A JPEG frame (base64) into the stream. Dropped, not queued, while the session is down. */
  sendFrame(base64Jpeg: string): boolean {
    if (this.ws?.readyState !== OPEN) return false;
    this.ws.send(JSON.stringify({ realtimeInput: { video: { data: base64Jpeg, mimeType: 'image/jpeg' } } }));
    this.framesSent++;
    return true;
  }

  /** Asks for a report now. One at a time; rejects on timeout or a lost connection. */
  async report(timeoutMs: number): Promise<LiveReport> {
    // Claimed before the first await, so two callers can never both get through.
    if (this.pending || this.requesting) throw new Error('A Live report is already pending');
    this.requesting = true;
    try {
      await this.start();
    } finally {
      this.requesting = false;
    }
    return new Promise<LiveReport>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending = null;
        reject(new Error('Live report timed out'));
      }, timeoutMs);
      this.pending = { at: this.deps.now(), resolve, reject, timer };
      this.sendText(this.context ? `Report now.\n${this.context}` : 'Report now.');
    });
  }

  /**
   * Drops this session and starts clean on the next use: new token, no resumption handle, so the
   * model has no earlier context (fix for sticky states in long sessions; see observer.ts).
   */
  restart(): void {
    const ws = this.ws;
    this.ws = null;
    this.ready = null;
    this.handle = null;
    this.session = null;
    this.context = null;
    this.fail('Live session restarted');
    ws?.close();
    this.deps.log?.('live:restart');
  }

  close(): void {
    this.closed = true;
    this.fail('Live session closed');
    this.ws?.close();
    this.ws = null;
  }
}
