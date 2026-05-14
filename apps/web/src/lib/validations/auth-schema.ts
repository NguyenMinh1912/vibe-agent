import { z } from "zod";

export const EmailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .email({ message: "Must be a valid email" })
  .max(254);

export const PasswordSchema = z
  .string()
  .min(8, { message: "Password must be at least 8 characters" })
  .max(128);

export const RegisterSchema = z.object({
  name: z.string().trim().min(1, { message: "Name is required" }).max(100),
  email: EmailSchema,
  password: PasswordSchema,
});
export type RegisterInput = z.infer<typeof RegisterSchema>;

export const LoginSchema = z.object({
  email: EmailSchema,
  password: z.string().min(1, { message: "Password is required" }).max(128),
});
export type LoginInput = z.infer<typeof LoginSchema>;

export type PublicUser = {
  id: string;
  email: string;
  name: string;
  role: "admin" | "member";
  /** Currently-selected host id, or null when the user has no selection. */
  activeHostId: string | null;
  /** Pointer to the current onboarding step, or null if never started. */
  onboardingStep: string | null;
  /** ISO timestamp when the user finished onboarding, or null if not yet. */
  onboardingCompletedAt: string | null;
};

export type AuthResponse = {
  user: PublicUser;
};
