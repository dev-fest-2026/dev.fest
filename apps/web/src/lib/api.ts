/** Base URL of the API, e.g. http://localhost:4000/api (inlined at build time). */
export const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000/api';
/** Empty when the API is on this site (NEXT_PUBLIC_API_URL=/api, behind Firebase Hosting). */
const API_ORIGIN = API_URL.startsWith('/') ? '' : new URL(API_URL).origin;

/** An API path such as `/api/media/<id>/content` as a URL for <img>/<video> (relative on the same site). */
export function apiUrl(path: string): string {
  return API_ORIGIN ? new URL(path, API_ORIGIN).toString() : path;
}

/** A non-2xx answer from the API. `body` is the parsed JSON error, when there was one. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly body?: unknown,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

function messageFrom(body: unknown, status: number): string {
  if (body && typeof body === 'object' && 'message' in body) {
    const m = (body as { message: unknown }).message;
    if (typeof m === 'string') return m;
    if (Array.isArray(m)) return m.join(', ');
  }
  if (status === 0) return 'Cannot reach the server. Check your connection.';
  return `Request failed (${status})`;
}

/** JSON request to the API with the session cookie. Throws ApiError on failure. */
export async function api<T>(path: string, init: RequestInit & { json?: unknown } = {}): Promise<T> {
  const { json, headers, ...rest } = init;
  let res: Response;
  try {
    res = await fetch(`${API_URL}${path}`, {
      ...rest,
      credentials: 'include',
      headers: {
        ...(json !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...headers,
      },
      body: json !== undefined ? JSON.stringify(json) : rest.body,
    });
  } catch {
    throw new ApiError(0, messageFrom(undefined, 0));
  }
  if (res.status === 204) return undefined as T;
  const body: unknown = await res.json().catch(() => undefined);
  if (!res.ok) throw new ApiError(res.status, messageFrom(body, res.status), body);
  return body as T;
}

/**
 * multipart upload with progress (fetch has no upload progress), with the session cookie.
 * `onProgress` gets 0..1.
 */
export function uploadFile<T>(
  path: string,
  file: File,
  onProgress?: (fraction: number) => void,
  signal?: AbortSignal,
): Promise<T> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `${API_URL}${path}`);
    xhr.withCredentials = true;
    xhr.responseType = 'json';
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) onProgress?.(e.loaded / e.total);
    };
    xhr.onload = () => {
      const body: unknown = xhr.response;
      if (xhr.status >= 200 && xhr.status < 300) resolve(body as T);
      else reject(new ApiError(xhr.status, messageFrom(body, xhr.status), body));
    };
    xhr.onerror = () => reject(new ApiError(0, messageFrom(undefined, 0)));
    xhr.onabort = () => reject(new DOMException('Upload cancelled', 'AbortError'));
    signal?.addEventListener('abort', () => xhr.abort());
    const form = new FormData();
    form.append('file', file);
    xhr.send(form);
  });
}

/**
 * Runs `attempt` again when the network drops or the server fails (status 0 or 5xx),
 * waiting a little longer each time. Answers such as 4xx are final and thrown at once.
 */
export async function withRetry<T>(attempt: () => Promise<T>, { tries = 3, delayMs = 1000 } = {}): Promise<T> {
  for (let n = 1; ; n++) {
    try {
      return await attempt();
    } catch (error) {
      const retryable = error instanceof ApiError && (error.status === 0 || error.status >= 500);
      if (!retryable || n >= tries) throw error;
      await new Promise((resolve) => setTimeout(resolve, delayMs * n));
    }
  }
}
