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
  131056: "Too many messages to the same user in a short time (pair rate limit). Slow down.",
  190: "Access token expired or invalid. Generate a new one (a System User token does not expire).",
  100: "Invalid parameter. Check the phone number id, WABA id and request fields.",
};

export function hintFor(code: number | null): string | null {
  return code != null ? (HINTS[code] ?? null) : null;
}

interface GraphErrorBody {
  error?: { message?: string; code?: number; error_data?: { details?: string } };
}

export function createGraph(config: Pick<Config, "accessToken" | "graphVersion">, fetchImpl: FetchLike = fetch) {
  const base = `https://graph.facebook.com/${config.graphVersion}`;

  return async function graph<T>(path: string, init: RequestInit = {}): Promise<T> {
    const headers = new Headers(init.headers);
    headers.set("authorization", `Bearer ${config.accessToken}`);
    if (init.body && typeof init.body === "string") headers.set("content-type", "application/json");
    const response = await fetchImpl(path.startsWith("http") ? path : `${base}${path}`, { ...init, headers });
    const data: unknown = await response.json().catch(() => ({}));
    if (!response.ok) {
      const error = (data as GraphErrorBody).error;
      const code = typeof error?.code === "number" ? error.code : null;
      throw new GraphApiError(
        error?.message ?? `Graph API request failed with status ${response.status}`,
        response.status,
        code,
        error?.error_data?.details ?? null,
      );
    }
    return data as T;
  };
}

export type Graph = ReturnType<typeof createGraph>;
