import type {
  AuthResponse,
  LoginInput,
  PublicUser,
  RegisterInput,
} from "@/lib/validations/auth-schema";

import { apiFetch } from "./fetch";

export function registerRequest(input: RegisterInput): Promise<AuthResponse> {
  return apiFetch<AuthResponse>("/api/v1/auth/register", {
    method: "POST",
    json: input,
  });
}

export function loginRequest(input: LoginInput): Promise<AuthResponse> {
  return apiFetch<AuthResponse>("/api/v1/auth/login", {
    method: "POST",
    json: input,
  });
}

export function logoutRequest(): Promise<{ success: true }> {
  return apiFetch<{ success: true }>("/api/v1/auth/logout", { method: "POST" });
}

export function meRequest(): Promise<{ user: PublicUser }> {
  return apiFetch<{ user: PublicUser }>("/api/v1/auth/me", { method: "GET" });
}
