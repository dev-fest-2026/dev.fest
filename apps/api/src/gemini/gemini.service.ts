import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ApiError, GoogleGenAI, type Part } from '@google/genai';
import { z } from 'zod';

/** Which job a call does; each job has its own model setting (docs/ARCHITECTURE.md §7.1). */
export type GeminiJob = 'ingest' | 'verify' | 'observe';

const MODEL_ENV: Record<GeminiJob, string> = {
  ingest: 'GEMINI_INGEST_MODEL',
  verify: 'GEMINI_VERIFY_MODEL',
  observe: 'GEMINI_OBSERVE_MODEL',
};
/**
 * Defaults per job; env values (comma-separated, first = primary) override them.
 * Ingestion: benchmarked 2026-12-06 on text and diagram manuals — 3.5-flash was the only Flash
 * model with no failures and read diagrams far better than flash-lite (the busy-time fallback).
 * docs/ARCHITECTURE.md §7.1: ingest = Flash (Pro if quality is insufficient), verify = Flash,
 * observe = Flash-Lite if latency demands.
 */
const DEFAULT_MODELS: Record<GeminiJob, string[]> = {
  ingest: ['gemini-3.5-flash', 'gemini-3.5-flash-lite'],
  verify: ['gemini-3.5-flash', 'gemini-3.5-flash-lite'],
  observe: ['gemini-3.5-flash-lite'],
};

export class GeminiNotConfiguredError extends Error {
  constructor() {
    super('Gemini is not configured on the server (GEMINI_API_KEY is missing)');
  }
}

/**
 * The Gemini request budget (GEMINI_CALL_BUDGET) is used up, or only the verification reserve is
 * left and this is not a verification. Never retried; nothing is approved without the call.
 */
export class GeminiBudgetError extends Error {}

/** The model answered, but not with valid data — even after one repair attempt. */
export class GeminiOutputError extends Error {}

/** The model could not be reached or refused the call (network, quota, server error). */
export class GeminiCallError extends Error {
  constructor(
    message: string,
    readonly retryable: boolean,
  ) {
    super(message);
  }
}

export interface StructuredRequest<T> {
  job: GeminiJob;
  /** Trusted behaviour rules. Source content never goes here. */
  systemInstruction: string;
  /** User content: files and text, in order. */
  parts: Part[];
  schema: z.ZodType<T>;
  temperature?: number;
  timeoutMs?: number;
  /**
   * Retry a failed call once on the same model (default true). Off for looks: the heartbeat takes
   * the next look a few seconds later anyway, so a retry only delays it (up to 2× the timeout).
   */
  retry?: boolean;
}

export interface StructuredResult<T> {
  data: T;
  model: string;
  latencyMs: number;
  /** A fallback model answered because the primary was busy: its output deserves extra review. */
  fallback: boolean;
  /** Tokens billed for this result (all requests, repair included), when the API reports them. */
  tokens?: { prompt: number; output: number };
}

/**
 * The one place that talks to Gemini. Keys stay server-side. Every call uses structured output
 * from a Zod schema and the answer is validated again with the same schema: the API contract
 * and the model output cannot drift, and nothing unvalidated leaves this service.
 */
@Injectable()
export class GeminiService {
  private readonly logger = new Logger(GeminiService.name);
  private client?: GoogleGenAI;
  /**
   * Requests sent (every attempt: retries, repairs and fallbacks count). Starts at
   * GEMINI_BUDGET_ALREADY_USED, so a restart during a test run does not hand out the budget again.
   */
  private used: number;

  constructor(private readonly config: ConfigService) {
    this.used = Math.max(0, Math.floor(Number(config.get<string>('GEMINI_BUDGET_ALREADY_USED') ?? 0)) || 0);
    const { limit, verifyReserve } = this.usage();
    if (limit !== null)
      this.logger.log(
        `Request budget: ${limit} Gemini requests (${verifyReserve} kept for verification), ${this.used} already used`,
      );
  }

  /**
   * Request budget for a controlled test (e.g. 20 on the free tier). Unset = no limit. Counted in
   * memory from GEMINI_BUDGET_ALREADY_USED. GEMINI_VERIFY_RESERVE requests are kept for
   * verification: other jobs stop when only the reserve is left.
   */
  usage(): { used: number; limit: number | null; remaining: number | null; verifyReserve: number } {
    const raw = Number(this.config.get<string>('GEMINI_CALL_BUDGET'));
    const limit = Number.isInteger(raw) && raw > 0 ? raw : null;
    const reserve = Math.max(0, Math.floor(Number(this.config.get<string>('GEMINI_VERIFY_RESERVE') ?? 0)) || 0);
    return { used: this.used, limit, remaining: limit === null ? null : Math.max(0, limit - this.used), verifyReserve: reserve };
  }

  private spend(job: GeminiJob): void {
    const { remaining, verifyReserve, limit } = this.usage();
    if (remaining !== null && remaining <= 0)
      throw new GeminiBudgetError(`The AI request budget for this run is used up (${limit} requests).`);
    if (remaining !== null && job !== 'verify' && remaining <= verifyReserve)
      throw new GeminiBudgetError(`Only ${remaining} AI requests are left, kept for checking steps.`);
    this.used++;
    this.logger.log(`[budget] ${job} request ${this.used}${limit ? ` of ${limit}` : ''}`);
  }

  get configured(): boolean {
    return !!this.config.get<string>('GEMINI_API_KEY');
  }

  /** The job's models in order of preference (first = primary, the rest = fallbacks when busy). */
  modelsFor(job: GeminiJob): string[] {
    const listed = (this.config.get<string>(MODEL_ENV[job]) ?? '')
      .split(',')
      .map((m) => m.trim())
      .filter(Boolean);
    return listed.length > 0 ? listed : DEFAULT_MODELS[job];
  }

  /** Tries the job's models in order; moves to the next one only when a model is busy or unreachable. */
  async generateStructured<T>(req: StructuredRequest<T>): Promise<StructuredResult<T>> {
    const models = this.modelsFor(req.job);
    for (const [index, model] of models.entries()) {
      const isLast = index === models.length - 1;
      try {
        return { ...(await this.generateWith(model, req, isLast && req.retry !== false ? 2 : 1)), fallback: index > 0 };
      } catch (error) {
        if (isLast || !(error instanceof GeminiCallError && error.retryable)) throw error;
        this.logger.warn(`[${req.job}] ${model} unavailable (${error.message}); falling back to ${models[index + 1]}`);
      }
    }
    throw new GeminiNotConfiguredError(); // unreachable: models is never empty
  }

  private async generateWith<T>(
    model: string,
    req: StructuredRequest<T>,
    tries: number,
  ): Promise<Omit<StructuredResult<T>, 'fallback'>> {
    const started = Date.now();

    let parts = req.parts;
    const tokens = { prompt: 0, output: 0 };
    let output = await this.call(model, req, parts, tries, tokens);
    let parsed = parseOutput(output, req.schema);

    if (!parsed.success) {
      // One bounded repair: show the model what was wrong with its answer.
      this.logger.warn(`[${req.job}] ${model} returned invalid output, repairing: ${parsed.error}`);
      parts = [
        ...req.parts,
        { text: `Your previous answer was invalid: ${parsed.error}\nReturn the corrected JSON only.` },
      ];
      output = await this.call(model, req, parts, tries, tokens);
      parsed = parseOutput(output, req.schema);
    }

    const latencyMs = Date.now() - started;
    if (!parsed.success) {
      this.logger.error(`[${req.job}] ${model} output invalid after repair (${latencyMs} ms): ${parsed.error}`);
      throw new GeminiOutputError(`The model's answer did not match the expected format: ${parsed.error}`);
    }
    this.logger.log(`[${req.job}] ${model} ok in ${latencyMs} ms (${tokens.prompt} + ${tokens.output} tokens)`);
    return { data: parsed.data, model, latencyMs, tokens };
  }

  /** One request; with tries = 2, retried once on network trouble, rate limits and server errors. */
  private async call<T>(
    model: string,
    req: StructuredRequest<T>,
    parts: Part[],
    tries: number,
    tokens: { prompt: number; output: number },
  ): Promise<string> {
    const ai = this.getClient();
    for (let attempt = 1; ; attempt++) {
      this.spend(req.job);
      try {
        const response = await ai.models.generateContent({
          model,
          contents: [{ role: 'user', parts }],
          config: {
            systemInstruction: req.systemInstruction,
            responseMimeType: 'application/json',
            responseJsonSchema: toGeminiSchema(req.schema),
            temperature: req.temperature ?? 0,
            abortSignal: AbortSignal.timeout(req.timeoutMs ?? 120_000),
          },
        });
        tokens.prompt += response.usageMetadata?.promptTokenCount ?? 0;
        tokens.output += (response.usageMetadata?.candidatesTokenCount ?? 0) + (response.usageMetadata?.thoughtsTokenCount ?? 0);
        return response.text ?? '';
      } catch (error) {
        const retryable = isRetryable(error);
        const reason = describeError(error);
        if (retryable && attempt < tries) {
          this.logger.warn(`[${req.job}] ${model} request ${this.used} failed (${reason}); retrying once`);
          await new Promise((resolve) => setTimeout(resolve, 1500));
          continue;
        }
        this.logger.warn(`[${req.job}] ${model} request ${this.used} failed (${reason})`);
        throw new GeminiCallError(reason, retryable);
      }
    }
  }

  private getClient(): GoogleGenAI {
    const apiKey = this.config.get<string>('GEMINI_API_KEY');
    if (!apiKey) throw new GeminiNotConfiguredError();
    this.client ??= new GoogleGenAI({ apiKey });
    return this.client;
  }
}

/** Zod → JSON Schema in the subset Gemini accepts (drops `$schema` and the ±2^53 integer bounds). */
export function toGeminiSchema(schema: z.ZodType): unknown {
  const json = z.toJSONSchema(schema, { target: 'draft-2020-12' }) as Record<string, unknown>;
  delete json.$schema;
  return stripSafeIntBounds(json);
}

function stripSafeIntBounds(node: unknown): unknown {
  if (Array.isArray(node)) return node.map(stripSafeIntBounds);
  if (!node || typeof node !== 'object') return node;
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(node)) {
    if ((key === 'minimum' || key === 'maximum') && Math.abs(value as number) === Number.MAX_SAFE_INTEGER) continue;
    out[key] = stripSafeIntBounds(value);
  }
  return out;
}

export function parseOutput<T>(
  text: string,
  schema: z.ZodType<T>,
): { success: true; data: T } | { success: false; error: string } {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return { success: false, error: 'not valid JSON' };
  }
  const result = schema.safeParse(json);
  if (result.success) return { success: true, data: result.data };
  const issues = result.error.issues
    .slice(0, 5)
    .map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`)
    .join('; ');
  return { success: false, error: issues };
}

function isRetryable(error: unknown): boolean {
  if (error instanceof ApiError) return error.status === 429 || error.status >= 500;
  // Timeouts and network failures.
  return error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError' || error.name === 'TypeError');
}

function describeError(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 429) return 'Gemini rate limit or quota reached. Try again in a minute.';
    if (error.status >= 500) return 'Gemini is temporarily unavailable. Try again.';
    return `Gemini refused the request (${error.status}): ${error.message}`;
  }
  if (error instanceof Error && error.name === 'TimeoutError') return 'Gemini took too long to answer. Try again.';
  return 'Could not reach Gemini. Check the network and try again.';
}
