import type {
  InstallCapabilitiesDTO,
  InstallJobDTO,
  StartLocalInstallInput,
} from "@/lib/validations/install-job-schema";

import { apiFetch } from "./fetch";

export function getInstallCapabilitiesRequest(): Promise<InstallCapabilitiesDTO> {
  return apiFetch<InstallCapabilitiesDTO>(
    "/api/v1/hosts/local-install/capabilities",
    { method: "GET" },
  );
}

export function startLocalInstallRequest(
  input: StartLocalInstallInput,
): Promise<InstallJobDTO> {
  return apiFetch<InstallJobDTO>("/api/v1/hosts/local-install", {
    method: "POST",
    json: input,
  });
}

export function cancelLocalInstallRequest(jobId: string): Promise<void> {
  return apiFetch<void>(`/api/v1/hosts/local-install/${jobId}/cancel`, {
    method: "POST",
  });
}

/** URL for the SSE feed of an install job. */
export function installJobStreamUrl(jobId: string): string {
  return `/api/v1/hosts/local-install/${jobId}/stream`;
}
