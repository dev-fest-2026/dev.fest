import type { ConfigService } from '@nestjs/config';
import { ApiError } from '@google/genai';
import { z } from 'zod';
import { workflowDraftSchema } from '@guidelens/shared';
import { GeminiCallError, GeminiService, parseOutput, toGeminiSchema } from './gemini.service.js';

describe('parseOutput', () => {
  const schema = z.object({ n: z.number() });

  it('parses valid JSON that matches the schema', () => {
    expect(parseOutput('{"n":1}', schema)).toEqual({ success: true, data: { n: 1 } });
  });

  it('reports invalid JSON and schema mismatches in words', () => {
    expect(parseOutput('{oops', schema)).toEqual({ success: false, error: 'not valid JSON' });
    const mismatch = parseOutput('{"n":"x"}', schema);
    expect(mismatch.success).toBe(false);
    expect(!mismatch.success && mismatch.error).toMatch(/^n: /);
  });
});

describe('toGeminiSchema', () => {
  it('uses only JSON-Schema keywords Gemini supports', () => {
    const supported = new Set([
      'type', 'properties', 'required', 'items', 'enum', 'anyOf', 'description', 'additionalProperties',
      'minimum', 'maximum', 'minItems', 'maxItems', 'format', 'title',
    ]);
    const seen = new Set<string>();
    const walk = (node: unknown, inProperties = false): void => {
      if (Array.isArray(node)) return node.forEach((n) => walk(n));
      if (!node || typeof node !== 'object') return;
      for (const [key, value] of Object.entries(node)) {
        if (!inProperties) seen.add(key);
        walk(value, key === 'properties' && !inProperties);
      }
    };
    walk(toGeminiSchema(workflowDraftSchema));
    expect([...seen].filter((k) => !supported.has(k))).toEqual([]);
  });

  it('drops the $schema marker and the ±2^53 integer bounds', () => {
    const json = JSON.stringify(toGeminiSchema(workflowDraftSchema));
    expect(json).not.toContain('$schema');
    expect(json).not.toContain(String(Number.MAX_SAFE_INTEGER));
  });
});

describe('GeminiService model choice', () => {
  const schema = z.object({ ok: z.boolean() });
  const make = (env: Record<string, string>, generateContent: (args: { model: string }) => Promise<unknown>) => {
    const service = new GeminiService({ get: (key: string) => env[key] } as unknown as ConfigService);
    // Replace the SDK client: only models.generateContent is used.
    (service as unknown as { client: unknown }).client = { models: { generateContent } };
    return service;
  };
  const request = { job: 'ingest' as const, systemInstruction: 's', parts: [{ text: 'x' }], schema };

  it('reads a comma-separated list, with a default when unset', () => {
    expect(make({}, vi.fn()).modelsFor('ingest')).toEqual(['gemini-3.5-flash', 'gemini-3.5-flash-lite']);
    expect(make({ GEMINI_INGEST_MODEL: ' a , b ' }, vi.fn()).modelsFor('ingest')).toEqual(['a', 'b']);
  });

  it('falls back to the next model when one is busy', async () => {
    const calls: string[] = [];
    const service = make({ GEMINI_API_KEY: 'k', GEMINI_INGEST_MODEL: 'busy,spare' }, async ({ model }) => {
      calls.push(model);
      if (model === 'busy') throw new ApiError({ message: 'overloaded', status: 503 });
      return { text: '{"ok":true}' };
    });
    const result = await service.generateStructured(request);
    expect(result).toMatchObject({ data: { ok: true }, model: 'spare', fallback: true });
    expect(calls).toEqual(['busy', 'spare']); // no same-model retry when a fallback exists
  });

  it('does not fall back on a non-retryable refusal', async () => {
    const service = make({ GEMINI_API_KEY: 'k', GEMINI_INGEST_MODEL: 'gone,spare' }, async () => {
      throw new ApiError({ message: 'not found', status: 404 });
    });
    await expect(service.generateStructured(request)).rejects.toBeInstanceOf(GeminiCallError);
  });
});
