// HitBit E2E harness (Audit check 36).
//
// Transport + browser + assertion plumbing for the end-to-end
// suite in run.ts. The suite drives the REAL app — the shipped
// client bundle and the real server actions — in a real Chromium
// at a phone viewport, the way a user on a phone would.
//
// Two ways of reaching the app:
//
//  1. Hosted (HITBIT_E2E_BASE_URL set): the runner navigates
//     straight to that base URL and calls its ./actions endpoint
//     directly. Use this against any running instance of the app.
//
//  2. Muse sandbox (default when the env var is unset and the
//     sandbox API socket is present): the app is served by the
//     platform daemon over a unix socket, and this Chromium build
//     refuses plain loopback navigation, so — exactly like the
//     platform's own audit transport — the page is loaded under a
//     reserved .invalid origin and every request is intercepted
//     and forwarded to the daemon socket. Nothing about the app
//     or the flows differs between the two modes.
//
// The API client exists for harness duties only: reading the
// account summary (the same read the Delete account screen
// uses) and removing the throwaway sample business after the
// count-round flow (the app ships removeDailyScoopBusiness for
// exactly the sample business the suite creates; there is no
// in-app delete for a business). Every flow itself is driven
// through the UI.

import {
  chromium,
  type Browser,
  type BrowserContext,
  type Locator,
  type Page,
  type Route,
} from "playwright-core";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";

export const SOCKET_PATH =
  process.env.HITBIT_E2E_SOCKET ?? "/run/hatch/sandbox-api/api.sock";
export const HOSTED_BASE = process.env.HITBIT_E2E_BASE_URL ?? "";
export const SOCKET_ORIGIN = "https://hitbit-e2e.invalid";
export const SPACE_PATH = "/spaces/v2/hitbit/";

export const useSocketTransport = HOSTED_BASE === "" && existsSync(SOCKET_PATH);
export const BASE_URL = useSocketTransport
  ? `${SOCKET_ORIGIN}${SPACE_PATH}`
  : HOSTED_BASE.replace(/\/?$/, "/");

// ---- Actions API (harness duties only) -------------------------

type ApiInit = RequestInit & { unix?: string };

async function apiSocket(action: string, args: unknown): Promise<unknown> {
  const res = await fetch(`http://localhost${SPACE_PATH}actions`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ action, args }),
    unix: SOCKET_PATH,
  } as ApiInit);
  const body = (await res.json()) as { data?: unknown; error?: unknown };
  if (!res.ok || body.error) {
    throw new Error(
      `action ${action} failed: ${JSON.stringify(body.error ?? res.status)}`,
    );
  }
  return body.data;
}

async function apiHosted(action: string, args: unknown): Promise<unknown> {
  const res = await fetch(`${BASE_URL}actions`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ action, args }),
  });
  const body = (await res.json()) as { data?: unknown; error?: unknown };
  if (!res.ok || body.error) {
    throw new Error(
      `action ${action} failed: ${JSON.stringify(body.error ?? res.status)}`,
    );
  }
  return body.data;
}

export const api = useSocketTransport ? apiSocket : apiHosted;

export interface AccountSummary {
  backups: number;
  bitBusinesses: number;
  bitItems: number;
  hitItems: number;
  meals: number;
  receiptScans: number;
  role: string;
}

export async function accountSummary(): Promise<AccountSummary> {
  return (await api("getDeleteAccountSummary", {})) as AccountSummary;
}

/** Removes the throwaway sample business (and every row keyed to
    it) through the app's own shipped removal action. Idempotent:
    reports removed:false when no such business exists. */
export async function removeSampleBusiness(): Promise<{ removed: boolean }> {
  return (await api("removeDailyScoopBusiness", {})) as { removed: boolean };
}

// ---- Browser ----------------------------------------------------

async function fulfillViaSocket(route: Route): Promise<void> {
  const req = route.request();
  const url = new URL(req.url());
  try {
    const headers = new Headers();
    for (const name of ["accept", "content-type", "range"]) {
      const v = req.headers()[name];
      if (v !== undefined) headers.set(name, v);
    }
    const init: ApiInit = {
      method: req.method(),
      headers,
      unix: SOCKET_PATH,
      redirect: "manual",
    };
    const body = req.postDataBuffer();
    if (body && req.method() !== "GET" && req.method() !== "HEAD") {
      init.body = body;
    }
    const res = await fetch(
      `http://localhost${url.pathname}${url.search}`,
      init,
    );
    const buf = Buffer.from(await res.arrayBuffer());
    const outHeaders: Record<string, string> = {};
    res.headers.forEach((v, k) => {
      if (
        !["content-encoding", "content-length", "transfer-encoding", "connection"].includes(k)
      ) {
        outHeaders[k] = v;
      }
    });
    await route.fulfill({ status: res.status, headers: outHeaders, body: buf });
  } catch {
    await route.abort("failed").catch(() => {});
  }
}

export async function launchBrowser(): Promise<Browser> {
  const args = ["--no-sandbox"];
  // The Muse Chromium build needs its WebGL domain policy file
  // named at launch (the platform audit passes the same flags).
  // Skipped automatically when the file is absent (stock Chromium
  // elsewhere).
  const policyPath =
    "/var/lib/hatch-browser/rootfs-base/usr/share/hatch/chromium/webgl-allowed-domains.txt";
  if (existsSync(policyPath)) {
    const policy = readFileSync(policyPath);
    args.push(
      `--hatch-webgl-allowed-domains-file=${policyPath}`,
      `--hatch-webgl-allowed-domains-sha256=${createHash("sha256").update(policy).digest("hex")}`,
    );
  }
  const executablePath =
    process.env.HITBIT_E2E_CHROMIUM ??
    (existsSync("/opt/meta-chromium/chrome")
      ? "/opt/meta-chromium/chrome"
      : undefined);
  return chromium.launch({
    ...(executablePath ? { executablePath } : {}),
    args,
  });
}

/** A fresh phone-sized context (the app is device-first) with the
    socket transport installed when in sandbox mode. */
export async function newPage(browser: Browser): Promise<Page> {
  const context: BrowserContext = await browser.newContext({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
    userAgent:
      "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1",
  });
  if (useSocketTransport) {
    await context.route("**/*", async (route) => {
      const u = route.request().url();
      if (u.startsWith(SOCKET_ORIGIN)) return fulfillViaSocket(route);
      if (u.startsWith("data:") || u.startsWith("blob:") || u === "about:blank") {
        return route.continue();
      }
      // No third-party requests in the sandbox run (fonts etc.) —
      // the app must work without them, and the suite proves it.
      return route.abort("blockedbyclient");
    });
  }
  const page = await context.newPage();
  page.setDefaultTimeout(30_000);
  page.setDefaultNavigationTimeout(60_000);
  return page;
}

export async function openApp(page: Page): Promise<void> {
  await page.goto(BASE_URL, { waitUntil: "domcontentloaded" });
  // The entry chooser is the app's front door on every launch.
  await page
    .getByRole("button", { name: "HIT — Household Inventory Tracker" })
    .waitFor({ state: "visible", timeout: 30_000 });
}

// ---- Assertions --------------------------------------------------

export interface Assertion {
  label: string;
  pass: boolean;
  detail?: string;
}

export class Flow {
  readonly assertions: Assertion[] = [];
  constructor(
    readonly id: string,
    readonly title: string,
  ) {}

  check(label: string, pass: boolean, detail?: string): void {
    this.assertions.push({ label, pass, ...(detail ? { detail } : {}) });
    if (!pass) {
      throw new Error(`assertion failed: ${label}${detail ? ` — ${detail}` : ""}`);
    }
  }

  /** Waits for a locator to be visible; records the assertion. */
  async visible(label: string, locator: Locator, timeout = 30_000): Promise<void> {
    try {
      await locator.first().waitFor({ state: "visible", timeout });
      this.check(label, true);
    } catch {
      this.check(label, false, "not visible before timeout");
    }
  }

  /** Waits until a locator's text matches; records the assertion. */
  async textMatches(
    label: string,
    locator: Locator,
    pattern: RegExp,
    timeout = 30_000,
  ): Promise<void> {
    try {
      await locator
        .first()
        .filter({ hasText: pattern })
        .waitFor({ state: "visible", timeout });
      this.check(label, true);
    } catch {
      this.check(label, false, `no visible match for ${pattern}`);
    }
  }

  get passed(): boolean {
    return this.assertions.every((a) => a.pass);
  }
}
