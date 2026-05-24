import type { CicdHttpStepInput } from "@vibe/host-protocol";

import type {
  HttpClientAdapter,
  HttpResponse,
} from "../adapters/http";
import type { InProcessRunner } from "../../process/types";

/**
 * Build the in-process runner for an `http` step. Emits a request /
 * response summary to the step log, applies the per-step timeout, and
 * returns exit code 0 on `expectStatus` match, 1 otherwise (including
 * timeout, network error, status mismatch).
 */
export function createHttpRunner(input: {
  step: CicdHttpStepInput;
  client: HttpClientAdapter;
}): InProcessRunner {
  const { step, client } = input;
  const timeoutMs = (step.requestTimeoutSeconds ?? 30) * 1_000;
  const expect = normaliseExpectStatus(step.expectStatus);

  return async ({ signal, log }) => {
    log(`[http] ${step.method} ${step.url}\n`);
    if (step.headers) {
      const headerLines = Object.entries(step.headers)
        .map(([k, v]) => `  ${k}: ${redactSensitive(k, v)}`)
        .join("\n");
      log(`[http] headers:\n${headerLines}\n`);
    }
    if (step.body != null) log(`[http] body: ${truncate(step.body, 4000)}\n`);
    log(`[http] timeout=${timeoutMs}ms expect=${describeExpect(expect)}\n`);

    // Compose the user's cancel signal with a per-step timeout signal.
    // Either firing aborts the underlying fetch.
    const innerController = new AbortController();
    const onParentAbort = () => innerController.abort("cancelled");
    if (signal.aborted) innerController.abort("cancelled");
    else signal.addEventListener("abort", onParentAbort, { once: true });
    const timeoutHandle = setTimeout(
      () => innerController.abort("timeout"),
      timeoutMs,
    );

    const startedAt = Date.now();
    let response: HttpResponse | null = null;
    let errorMessage: string | null = null;

    try {
      response = await client.send({
        method: step.method,
        url: step.url,
        headers: step.headers,
        body: step.body,
        signal: innerController.signal,
      });
    } catch (err) {
      errorMessage =
        err instanceof Error ? `${err.name}: ${err.message}` : String(err);
    } finally {
      clearTimeout(timeoutHandle);
      signal.removeEventListener?.("abort", onParentAbort);
    }

    const elapsedMs = Date.now() - startedAt;

    if (signal.aborted) {
      log(`\n[http] cancelled after ${elapsedMs}ms\n`);
      return {
        code: 137,
        signal: "SIGKILL",
        output: { ok: false, elapsedMs, error: "cancelled" },
      };
    }

    if (errorMessage || !response) {
      log(`\n[http] failed after ${elapsedMs}ms: ${errorMessage ?? "no response"}\n`);
      return {
        code: 1,
        signal: null,
        output: {
          ok: false,
          elapsedMs,
          error: errorMessage ?? "no response",
        },
      };
    }

    log(
      `\n[http] response: ${response.status} ${response.statusText} (${elapsedMs}ms)\n`,
    );
    if (Object.keys(response.headers).length > 0) {
      const headerLines = Object.entries(response.headers)
        .slice(0, 20)
        .map(([k, v]) => `  ${k}: ${truncate(v, 200)}`)
        .join("\n");
      log(`[http] response headers:\n${headerLines}\n`);
    }
    if (response.bodyText) {
      log(`[http] response body:\n${response.bodyText}\n`);
      if (response.bodyTruncated) log(`[http] (response body truncated)\n`);
    }

    const ok = matchesExpect(response.status, expect);
    const output: Record<string, unknown> = {
      ok,
      status: response.status,
      elapsedMs,
    };
    if (ok) {
      log(`[http] OK — status matched\n`);
      return { code: 0, signal: null, output };
    }
    log(
      `[http] FAIL — status ${response.status} not in ${describeExpect(expect)}\n`,
    );
    return { code: 1, signal: null, output };
  };
}

// ---- Internals ------------------------------------------------------

type Expect = { kind: "range" } | { kind: "list"; values: Set<number> };

function normaliseExpectStatus(
  value: CicdHttpStepInput["expectStatus"],
): Expect {
  if (value == null) return { kind: "range" };
  if (typeof value === "number") return { kind: "list", values: new Set([value]) };
  return { kind: "list", values: new Set(value) };
}

function matchesExpect(status: number, expect: Expect): boolean {
  if (expect.kind === "range") return status >= 200 && status < 300;
  return expect.values.has(status);
}

function describeExpect(expect: Expect): string {
  if (expect.kind === "range") return "200-299";
  return Array.from(expect.values).sort((a, b) => a - b).join(",");
}

function truncate(s: string, max: number): string {
  return s.length > max ? `${s.slice(0, max)}… (truncated ${s.length - max} chars)` : s;
}

/**
 * Mask authorization-ish header values in the log so secrets that
 * travel via webhook configs don't end up persisted in cleartext.
 * Names compared case-insensitively.
 */
function redactSensitive(name: string, value: string): string {
  const lower = name.toLowerCase();
  if (
    lower === "authorization" ||
    lower === "proxy-authorization" ||
    lower === "x-api-key" ||
    lower.endsWith("-token")
  ) {
    if (value.length <= 8) return "***";
    return `${value.slice(0, 4)}***${value.slice(-2)}`;
  }
  return value;
}
