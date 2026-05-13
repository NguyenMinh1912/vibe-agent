import type { RegisterPushTokenInput } from "@/lib/validations/push-token-schema";

import { apiFetch } from "./fetch";

export function registerPushTokenRequest(
  input: RegisterPushTokenInput,
): Promise<{ token: string }> {
  return apiFetch<{ token: string }>("/api/v1/push-tokens", {
    method: "POST",
    json: input,
  });
}

export function revokePushTokenRequest(token?: string): Promise<void> {
  return apiFetch<void>("/api/v1/push-tokens", {
    method: "DELETE",
    json: token ? { token } : undefined,
  });
}
