import type { ApiMeta, ApiResponse } from "@/types/api.types";

export class ApiClientError extends Error {
  readonly code: string;
  readonly status: number;
  readonly details?: unknown;

  constructor(
    code: string,
    message: string,
    status: number,
    details?: unknown,
  ) {
    super(message);
    this.name = "ApiClientError";
    this.code = code;
    this.status = status;
    this.details = details;
  }
}

type ApiFetchInit = RequestInit & {
  json?: unknown;
};

export async function apiFetch<T>(
  path: string,
  init: ApiFetchInit = {},
): Promise<T> {
  const { json, headers, body, ...rest } = init;
  const res = await fetch(path, {
    ...rest,
    credentials: "same-origin",
    headers: {
      ...(json !== undefined ? { "Content-Type": "application/json" } : {}),
      ...headers,
    },
    body: json !== undefined ? JSON.stringify(json) : body,
  });

  let envelope: ApiResponse<T> | null = null;
  const text = await res.text();
  if (text) {
    try {
      envelope = JSON.parse(text) as ApiResponse<T>;
    } catch {
      envelope = null;
    }
  }

  if (!envelope) {
    if (res.ok) return undefined as T;
    throw new ApiClientError(
      "INTERNAL",
      `Request failed with status ${res.status}`,
      res.status,
    );
  }

  if (envelope.ok) return envelope.data;

  throw new ApiClientError(
    envelope.error.code,
    envelope.error.message,
    res.status,
    envelope.error.details,
  );
}

export async function apiFetchWithMeta<T>(
  path: string,
  init: ApiFetchInit = {},
): Promise<{ data: T; meta: ApiMeta | undefined }> {
  const { json, headers, body, ...rest } = init;
  const res = await fetch(path, {
    ...rest,
    credentials: "same-origin",
    headers: {
      ...(json !== undefined ? { "Content-Type": "application/json" } : {}),
      ...headers,
    },
    body: json !== undefined ? JSON.stringify(json) : body,
  });

  let envelope: ApiResponse<T> | null = null;
  const text = await res.text();
  if (text) {
    try {
      envelope = JSON.parse(text) as ApiResponse<T>;
    } catch {
      envelope = null;
    }
  }

  if (!envelope) {
    throw new ApiClientError(
      "INTERNAL",
      `Request failed with status ${res.status}`,
      res.status,
    );
  }

  if (envelope.ok) return { data: envelope.data, meta: envelope.meta };

  throw new ApiClientError(
    envelope.error.code,
    envelope.error.message,
    res.status,
    envelope.error.details,
  );
}
