"use client";

import { useRouter } from "next/navigation";
import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
} from "react";

import {
  loginRequest,
  logoutRequest,
  registerRequest,
  revokePushTokenRequest,
} from "@/lib/api-client";
import type {
  LoginInput,
  PublicUser,
  RegisterInput,
} from "@/lib/validations/auth-schema";

type AuthContextValue = {
  user: PublicUser | null;
  login: (input: LoginInput) => Promise<PublicUser>;
  register: (input: RegisterInput) => Promise<PublicUser>;
  logout: () => Promise<void>;
};

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({
  initialUser,
  children,
}: {
  initialUser: PublicUser | null;
  children: React.ReactNode;
}) {
  const router = useRouter();
  const [user, setUser] = useState<PublicUser | null>(initialUser);

  const login = useCallback(async (input: LoginInput) => {
    const { user: next } = await loginRequest(input);
    setUser(next);
    return next;
  }, []);

  const register = useCallback(async (input: RegisterInput) => {
    const { user: next } = await registerRequest(input);
    setUser(next);
    return next;
  }, []);

  const logout = useCallback(async () => {
    // Revoke push tokens before the session cookie is cleared so the
    // request is still authenticated. Best-effort — a network failure
    // here shouldn't block the user from signing out.
    await revokePushTokenRequest().catch(() => undefined);
    await logoutRequest();
    setUser(null);
    router.replace("/login");
    router.refresh();
  }, [router]);

  const value = useMemo<AuthContextValue>(
    () => ({ user, login, register, logout }),
    [user, login, register, logout],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuth must be used inside <AuthProvider>");
  }
  return ctx;
}

export function useOptionalAuth(): AuthContextValue | null {
  return useContext(AuthContext);
}
