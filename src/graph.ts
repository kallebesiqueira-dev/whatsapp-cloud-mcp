import type { Config } from "./config.js";

export type FetchLike = (url: string, init?: RequestInit) => Promise<Response>;

export class GraphApiError extends Error {
  readonly status: number;
  readonly code: number | null;
  readonly details: string | null;

  constructor(message: string, status: number, code: number | null, details: string | null) {
    super(message);
    this.name = "GraphApiError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

/** Human hints for the Graph API errors people hit most often. */
const HINTS: Record<number, string> = {
  131047: "More than 24 hours since the user last wrote to you: send an approved template instead of free text.",
  131026: "The recipient can't receive this message (not on WhatsApp, old app version, or hasn't accepted the terms).",
  131030: "Recipient is not in the test number's allowed list. Add it in the Meta dashboard (WhatsApp > API Setup).",
  132001: "Template not found for this name/language. Check list_templates for the exact name and language code.",
  132000: "Wrong number of template parameters. Check the template body placeholders ({{1}}, {{2}}...).",
  131062: "This message can't go to a WhatsApp user id: one-time-password templates need the person's phone number.",
  131056: "Too many messages to the same user in a short time (pair rate limit). Slow down.",
  130429: "Cloud API throughput limit reached. The server retried with backoff; try again shortly.",
  131049: "Meta chose not to deliver this marketing message to keep ecosystem engagement healthy. Try later or use a utility template.",
  190: "Access token expired or invalid. Generate a new one (a System User token does not expire).",
  100: "Invalid parameter. Check the phone number id, WABA id and request fields.",
};

export function hintFor(code: number | null): string | null {
  return code != null ? (HINTS[code] ?? null) : null;
}

/** Graph throttling codes: Meta refused the call before doing anything, so it is always safe to retry. */
const THROTTLE_CODES = new Set([4, 17, 341, 80007, 130429]);
/** Transient server-side failures. Safe to retry only for reads, since a write may already have happened. */
const TRANSIENT_CODES = new Set([1, 2, 131000]);

export function isRetryable(error: GraphApiError, method = "GET"): boolean {
  if (error.status === 429 || (error.code != null && THROTTLE_CODES.has(error.code))) return true;
  // A POST that timed out or failed with 5xx may still have been delivered: retrying it
  // could send the customer the same message twice, so writes are never retried here.
  if (method !== "GET") return false;
  return error.status === 0 || error.status >= 500 || (error.code != null && TRANSIENT_CODES.has(error.code));
}

/** Hosts the access token may be sent to. */
const TOKEN_HOSTS = new Set(["graph.facebook.com", "lookaside.fbsbx.com"]);

interface GraphErrorBody {
  error?: { message?: string; code?: number; error_data?: { details?: string } };
}

export interface GraphOptions {
  fetchImpl?: FetchLike;
  /** Max attempts including the first (default 3). */
  maxAttempts?: number;
  /** Base backoff in ms, doubled each retry with jitter (default 500). */
  baseDelayMs?: number;
  sleep?: (ms: number) => Promise<void>;
}

const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export function createGraph(config: Pick<Config, "accessToken" | "graphVersion">, options: GraphOptions | FetchLike = {}) {
  const opts: GraphOptions = typeof options === "function" ? { fetchImpl: options } : options;
  const fetchImpl = opts.fetchImpl ?? fetch;
  const maxAttempts = Math.max(1, opts.maxAttempts ?? 3);
  const baseDelay = opts.baseDelayMs ?? 500;
  const sleep = opts.sleep ?? defaultSleep;
  const base = `https://graph.facebook.com/${config.graphVersion}`;

  async function once<T>(url: string, init: RequestInit): Promise<{ data: T } | { error: GraphApiError; retryAfterMs: number | null }> {
    const headers = new Headers(init.headers);
    headers.set("authorization", `Bearer ${config.accessToken}`);
    if (init.body && typeof init.body === "string") headers.set("content-type", "application/json");
    let response: Response;
    try {
      response = await fetchImpl(url, { ...init, headers, signal: init.signal ?? AbortSignal.timeout(30_000) });
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : String(cause);
      return { error: new GraphApiError(`Network error calling the Graph API: ${message}`, 0, null, null), retryAfterMs: null };
    }
    const data: unknown = await response.json().catch(() => ({}));
    if (response.ok) return { data: data as T };
    const error = (data as GraphErrorBody).error;
    const retryAfter = Number(response.headers.get("retry-after"));
    return {
      error: new GraphApiError(
        error?.message ?? `Graph API request failed with status ${response.status}`,
        response.status,
        typeof error?.code === "number" ? error.code : null,
        error?.error_data?.details ?? null,
      ),
      retryAfterMs: Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : null,
    };
  }

  function assertTokenHost(url: string): void {
    if (!TOKEN_HOSTS.has(new URL(url).hostname)) throw new Error("Refusing to send the access token outside Meta's API hosts.");
  }

  /** Downloads a received file (the media URL needs the token too), refusing anything over `limit` bytes. */
  async function download(url: string, limit: number): Promise<Buffer> {
    assertTokenHost(url);
    // On a redirect to another host, fetch drops the authorization header by itself.
    const response = await fetchImpl(url, {
      headers: { authorization: `Bearer ${config.accessToken}` },
      signal: AbortSignal.timeout(30_000),
    });
    if (!response.ok) throw new GraphApiError(`Could not download the file: HTTP ${response.status}`, response.status, null, null);
    const chunks: Uint8Array[] = [];
    let size = 0;
    for await (const chunk of (response.body ?? []) as AsyncIterable<Uint8Array>) {
      size += chunk.byteLength;
      if (size > limit) throw new Error(`The file is larger than ${Math.round(limit / 1024)} KB.`);
      chunks.push(chunk);
    }
    return Buffer.concat(chunks);
  }

  async function graph<T>(path: string, init: RequestInit = {}): Promise<T> {
    if (!path.startsWith("http") && !path.startsWith("/")) throw new Error(`Invalid Graph path: ${path}`);
    const url = path.startsWith("http") ? path : `${base}${path}`;
    assertTokenHost(url);
    const method = (init.method ?? "GET").toUpperCase();
    // Multipart bodies (FormData) can be re-sent; streams could not, but we never use them.
    for (let attempt = 1; ; attempt++) {
      const result = await once<T>(url, init);
      if ("data" in result) return result.data;
      const retry = attempt < maxAttempts && isRetryable(result.error, method);
      if (!retry) throw result.error;
      const backoff = baseDelay * 2 ** (attempt - 1);
      await sleep(Math.min(30_000, result.retryAfterMs ?? backoff + Math.random() * backoff * 0.25));
    }
  }

  return Object.assign(graph, { download });
}

export type Graph = ReturnType<typeof createGraph>;
