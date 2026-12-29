import { accessSync, constants, existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { loadConfig, type Config } from "./config.js";
import { createGraph, GraphApiError, hintFor, type FetchLike } from "./graph.js";
import { createWhatsApp } from "./whatsapp.js";

export interface Check {
  state: "ok" | "warn" | "fail" | "info";
  label: string;
  detail: string;
}

const explain = (error: unknown) => {
  const hint = error instanceof GraphApiError ? hintFor(error.code) : null;
  return `${(error as Error).message}${hint ? ` → ${hint}` : ""}`;
};

function writable(file: string): boolean {
  try {
    if (existsSync(file)) accessSync(file, constants.W_OK);
    else {
      let dir = dirname(resolve(file));
      while (!existsSync(dir) && dirname(dir) !== dir) dir = dirname(dir);
      accessSync(dir, constants.W_OK);
    }
    return true;
  } catch {
    return false;
  }
}

/** Read-only checkup of the whole setup. Never sends a message and never prints a secret. */
export async function runDoctor(env: NodeJS.ProcessEnv = process.env, fetchImpl: FetchLike = fetch): Promise<Check[]> {
  const checks: Check[] = [];
  const add = (state: Check["state"], label: string, detail: string) => void checks.push({ state, label, detail });

  let config: Config;
  try {
    config = loadConfig({ ...env, WHATSAPP_DEMO: undefined }); // always check the real account
  } catch (error) {
    add("fail", "Settings", (error as Error).message);
    return checks;
  }
  add("ok", "Settings", `required variables are set (Graph API ${config.graphVersion})`);

  const graph = createGraph(config, { fetchImpl, maxAttempts: 2 });
  const wa = createWhatsApp(config, { fetchImpl, graph: { maxAttempts: 2 } });

  try {
    const info = await wa.phoneInfo();
    add("ok", "Token and phone number", `${info.display_phone_number ?? config.phoneNumberId} · ${info.verified_name ?? "no verified name"}`);
    const quality = String(info.quality_rating ?? "UNKNOWN");
    const limit = info.whatsapp_business_manager_messaging_limit;
    add(quality === "RED" ? "fail" : quality === "YELLOW" ? "warn" : "ok", "Quality rating", `${quality}${limit ? ` · limit ${String(limit)}` : ""}`);
  } catch (error) {
    add("fail", "Token and phone number", explain(error));
  }

  try {
    const { data } = await graph<{ data?: { is_valid?: boolean; expires_at?: number; scopes?: string[] } }>(
      `/debug_token?input_token=${encodeURIComponent(config.accessToken)}`,
    );
    if (data?.is_valid) {
      const missing = ["whatsapp_business_messaging", "whatsapp_business_management"].filter((s) => data.scopes && !data.scopes.includes(s));
      if (missing.length) add("fail", "Token permissions", `missing ${missing.join(", ")}`);
      if (data.expires_at) {
        const hours = Math.round((data.expires_at * 1000 - Date.now()) / 3_600_000);
        add("warn", "Token lifetime", `expires in about ${hours} h. For production, use a System User token, which doesn't expire`);
      } else add("ok", "Token lifetime", "does not expire");
    }
  } catch {
    /* some tokens can't inspect themselves; the check above already proved whether it works */
  }

  if (!config.wabaId) {
    add("warn", "Templates", "WHATSAPP_BUSINESS_ACCOUNT_ID is not set: you can't list templates, and they aren't checked before sending");
  } else {
    try {
      const list = await wa.listTemplates();
      const approved = list.filter((t) => t.status === "APPROVED").length;
      add(approved ? "ok" : "warn", "Templates", `${approved} approved of ${list.length}${approved ? "" : ": without one you can't start a conversation"}`);
    } catch (error) {
      add("fail", "Templates", explain(error));
    }
  }

  const { port, appSecret, verifyToken, path } = config.webhook;
  if (!port && config.transport !== "http") {
    add("info", "Inbox", "off: the agent can send but not read replies. Set WHATSAPP_WEBHOOK_PORT and WHATSAPP_APP_SECRET to turn it on");
  } else {
    if (!appSecret) add("fail", "Inbox", "WHATSAPP_APP_SECRET is missing: every incoming event would be refused");
    else if (!verifyToken) add("warn", "Inbox", `on at ${path}, but without WHATSAPP_WEBHOOK_VERIFY_TOKEN Meta can't confirm the address`);
    else add("ok", "Inbox", `set up at ${path}`);
    if (config.wabaId) {
      try {
        const apps = await graph<{ data?: unknown[] }>(`/${config.wabaId}/subscribed_apps`);
        if (apps.data?.length) add("ok", "Meta delivers events", "an app is subscribed to this WhatsApp account");
        else add("fail", "Meta delivers events", "no app is subscribed to this WhatsApp account, so no message will arrive. Subscribe it with POST /{WABA_ID}/subscribed_apps");
      } catch (error) {
        add("warn", "Meta delivers events", `could not check: ${explain(error)}`);
      }
    }
    if (!config.suppressionFile) {
      add(
        "warn",
        "Opt-outs",
        config.inboxFile
          ? "STOP replies are only rebuilt from the inbox file. Set WHATSAPP_OPTOUT_FILE to keep them for good"
          : "STOP replies are forgotten on restart. Set WHATSAPP_OPTOUT_FILE",
      );
    }
  }

  for (const [name, file] of [
    ["WHATSAPP_INBOX_FILE", config.inboxFile],
    ["WHATSAPP_OPTOUT_FILE", config.suppressionFile],
    ["WHATSAPP_AUDIT_FILE", config.auditFile],
    ["WHATSAPP_IDEMPOTENCY_FILE", config.idempotencyFile],
  ] as const) {
    if (file && !writable(file)) add("fail", name, `can't write to ${file}`);
  }

  const allowed = config.allowedRecipients.length;
  add("info", "Who it may message", allowed ? `${allowed} allowed contact(s)` : "anyone. Set WHATSAPP_ALLOWED_RECIPIENTS while testing");
  if (config.dryRun) add("info", "Dry run", "on: messages are checked but never sent");
  return checks;
}

const MARK = { ok: "✓", warn: "!", fail: "✗", info: "·" } as const;

export function formatDoctor(checks: Check[]): string {
  const count = (s: Check["state"]) => checks.filter((c) => c.state === s).length;
  const verdict = count("fail")
    ? `${count("fail")} problem(s) to fix.`
    : count("warn")
      ? `Ready, with ${count("warn")} thing(s) to improve.`
      : "Everything is ready.";
  return [...checks.map((c) => `${MARK[c.state]} ${c.label}: ${c.detail}`), "", verdict, ""].join("\n");
}
