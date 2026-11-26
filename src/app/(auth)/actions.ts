"use server";

import { redirect } from "next/navigation";
import { query } from "@/server/db";
import { burnPasswordCheck, hashPassword, verifyPassword } from "@/server/auth/password";
import { createSession, destroySession } from "@/server/auth/session";

export type AuthResult =
  | { ok: true }
  | { ok: false; formError?: string; fieldErrors?: { email?: string; password?: string } };

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MIN_PASSWORD = 8;
const MAX_PASSWORD = 200;

const GENERIC_ERROR = "Something went wrong on our side. Please try again in a moment.";
const WRONG_CREDENTIALS = "That email and password don’t match an account. Check both and try again.";

// The browser validates too; these checks are the ones that count.
function validate(mode: "sign-in" | "sign-up", email: string, password: string) {
  const fieldErrors: { email?: string; password?: string } = {};
  if (!email) fieldErrors.email = "Enter your email address.";
  else if (!EMAIL_RE.test(email) || email.length > 254) fieldErrors.email = "Enter a valid email, like name@company.com.";
  if (!password) fieldErrors.password = mode === "sign-up" ? "Create a password." : "Enter your password.";
  else if (password.length > MAX_PASSWORD) fieldErrors.password = `Use at most ${MAX_PASSWORD} characters.`;
  else if (mode === "sign-up" && password.length < MIN_PASSWORD)
    fieldErrors.password = `Use at least ${MIN_PASSWORD} characters.`;
  return Object.keys(fieldErrors).length ? fieldErrors : null;
}

export async function signIn(emailRaw: string, password: string): Promise<AuthResult> {
  const email = String(emailRaw ?? "").trim().toLowerCase();
  const fieldErrors = validate("sign-in", email, String(password ?? ""));
  if (fieldErrors) return { ok: false, fieldErrors };

  try {
    const [user] = await query<{ id: string; password_hash: string }>(
      "SELECT id, password_hash FROM users WHERE email = $1",
      [email],
    );
    if (!user) {
      await burnPasswordCheck(password);
      return { ok: false, formError: WRONG_CREDENTIALS };
    }
    if (!(await verifyPassword(password, user.password_hash))) return { ok: false, formError: WRONG_CREDENTIALS };
    await createSession(user.id);
    return { ok: true };
  } catch (err) {
    console.error("[auth] sign-in failed:", err);
    return { ok: false, formError: GENERIC_ERROR };
  }
}

export async function signUp(emailRaw: string, password: string): Promise<AuthResult> {
  const email = String(emailRaw ?? "").trim().toLowerCase();
  const fieldErrors = validate("sign-up", email, String(password ?? ""));
  if (fieldErrors) return { ok: false, fieldErrors };

  try {
    const hash = await hashPassword(password);
    const rows = await query<{ id: string }>(
      "INSERT INTO users (email, password_hash) VALUES ($1, $2) ON CONFLICT (email) DO NOTHING RETURNING id",
      [email, hash],
    );
    if (!rows[0]) return { ok: false, formError: "An account with this email already exists." };
    await createSession(rows[0].id);
    return { ok: true };
  } catch (err) {
    console.error("[auth] sign-up failed:", err);
    return { ok: false, formError: GENERIC_ERROR };
  }
}

export async function signOut(): Promise<void> {
  await destroySession();
  redirect("/sign-in");
}
