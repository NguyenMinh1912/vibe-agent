/**
 * HTTP client adapter for the `http` CI/CD step. A thin seam so unit
 * tests can stub network calls without monkeypatching globals. The
 * default implementation uses Node's built-in `fetch` (undici under
 * the hood since Node 18) — swap with a mock in tests.
 */

export interface HttpRequest {
  method: string;
  url: string;
  headers?: Record<string, string>;
  /** Stringified body. Caller is responsible for JSON encoding. */
  body?: string;
  signal: AbortSignal;
}

export interface HttpResponse {
  status: number;
  statusText: string;
  headers: Record<string, string>;
  /** Truncated body text (raw bytes -> UTF-8 best-effort). */
  bodyText: string;
  /** True if the body was longer than the cap and we truncated. */
  bodyTruncated: boolean;
}

export interface HttpClientAdapter {
  send(req: HttpRequest): Promise<HttpResponse>;
}

/** Default response body cap so giant responses don't blow the logfile. */
export const DEFAULT_RESPONSE_BODY_CAP = 64 * 1024;

export function createDefaultHttpClient(opts: {
  /** Cap response body size (bytes) appended to the step log. */
  responseBodyCap?: number;
} = {}): HttpClientAdapter {
  const cap = opts.responseBodyCap ?? DEFAULT_RESPONSE_BODY_CAP;
  return {
    async send(req) {
      const res = await fetch(req.url, {
        method: req.method,
        headers: req.headers,
        body: req.body,
        signal: req.signal,
      });

      const headers: Record<string, string> = {};
      res.headers.forEach((value, key) => {
        headers[key] = value;
      });

      const reader = res.body?.getReader();
      let bodyText = "";
      let bodyTruncated = false;
      if (reader) {
        const decoder = new TextDecoder("utf-8", { fatal: false });
        let received = 0;
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          if (received >= cap) {
            bodyTruncated = true;
            await reader.cancel();
            break;
          }
          const slice =
            received + value.length > cap
              ? value.subarray(0, cap - received)
              : value;
          received += slice.length;
          bodyText += decoder.decode(slice, { stream: true });
          if (received >= cap) {
            bodyTruncated = true;
            await reader.cancel();
            break;
          }
        }
        bodyText += decoder.decode();
      }

      return {
        status: res.status,
        statusText: res.statusText,
        headers,
        bodyText,
        bodyTruncated,
      };
    },
  };
}
