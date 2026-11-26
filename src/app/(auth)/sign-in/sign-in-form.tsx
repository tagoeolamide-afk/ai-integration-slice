"use client";

import { useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { TextField } from "@/components/ui/text-field";
import { signIn, signUp, type AuthResult } from "../actions";

type Mode = "sign-in" | "sign-up";
type FieldErrors = { email?: string; password?: string };

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MIN_PASSWORD = 8;

const COPY = {
  "sign-in": {
    title: "Sign in to Tally",
    subtitle: "Pick up where you left off with your receipts.",
    submit: "Sign in",
    submitting: "Signing in…",
    switchPrompt: "New to Tally?",
    switchAction: "Create an account",
  },
  "sign-up": {
    title: "Create your account",
    subtitle: "Upload receipts and get a clean expense summary in naira.",
    submit: "Create account",
    submitting: "Creating account…",
    switchPrompt: "Already have an account?",
    switchAction: "Sign in",
  },
} as const;

function validate(mode: Mode, email: string, password: string): FieldErrors {
  const errors: FieldErrors = {};
  if (!email.trim()) errors.email = "Enter your email address.";
  else if (!EMAIL_RE.test(email.trim())) errors.email = "Enter a valid email, like name@company.com.";

  if (!password) errors.password = mode === "sign-up" ? "Create a password." : "Enter your password.";
  else if (mode === "sign-up" && password.length < MIN_PASSWORD)
    errors.password = `Use at least ${MIN_PASSWORD} characters.`;
  return errors;
}

export function SignInForm() {
  const router = useRouter();

  const [mode, setMode] = useState<Mode>("sign-in");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const emailRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);

  const copy = COPY[mode];

  function switchMode() {
    setMode((m) => (m === "sign-in" ? "sign-up" : "sign-in"));
    setFieldErrors({});
    setFormError(null);
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setFormError(null);
    const errors = validate(mode, email, password);
    setFieldErrors(errors);
    if (errors.email) return emailRef.current?.focus();
    if (errors.password) return passwordRef.current?.focus();

    setSubmitting(true);
    let result: AuthResult;
    try {
      result = mode === "sign-in" ? await signIn(email, password) : await signUp(email, password);
    } catch {
      result = { ok: false, formError: "We couldn’t reach the server. Check your connection and try again." };
    }
    if (result.ok) {
      router.replace("/upload");
      router.refresh();
      return; // keep the button in its loading state while the next page loads
    }
    setSubmitting(false);
    setFormError(result.formError ?? null);
    if (result.fieldErrors) {
      setFieldErrors(result.fieldErrors);
      if (result.fieldErrors.email) emailRef.current?.focus();
      else if (result.fieldErrors.password) passwordRef.current?.focus();
    }
  }

  return (
    <div>
      <h1 className="text-[28px] font-semibold leading-[1.15] text-ink">{copy.title}</h1>
      <p className="mt-1.5 text-sm text-ink-2">{copy.subtitle}</p>

      <form onSubmit={onSubmit} noValidate className="mt-8 space-y-4">
        {formError && (
          <div
            role="alert"
            className="flex gap-2.5 rounded-lg border border-danger/20 bg-danger-soft px-3 py-2.5 text-[13px] leading-5 text-danger"
          >
            <svg className="mt-0.5 size-4 shrink-0" viewBox="0 0 16 16" fill="none" aria-hidden="true">
              <circle cx="8" cy="8" r="6.25" stroke="currentColor" strokeWidth="1.5" />
              <path d="M8 4.75v3.75" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
              <circle cx="8" cy="11" r=".85" fill="currentColor" />
            </svg>
            <span>
              {formError}
              {mode === "sign-up" && (
                <>
                  {" "}
                  <button type="button" onClick={switchMode} className="font-medium underline underline-offset-2">
                    Sign in instead
                  </button>
                </>
              )}
            </span>
          </div>
        )}

        <TextField
          ref={emailRef}
          label="Email"
          type="email"
          name="email"
          autoComplete="email"
          inputMode="email"
          spellCheck={false}
          placeholder="name@company.com"
          value={email}
          onChange={(e) => {
            setEmail(e.target.value);
            if (fieldErrors.email) setFieldErrors((f) => ({ ...f, email: undefined }));
          }}
          error={fieldErrors.email}
          disabled={submitting}
        />

        <TextField
          ref={passwordRef}
          label="Password"
          type="password"
          name="password"
          autoComplete={mode === "sign-up" ? "new-password" : "current-password"}
          value={password}
          onChange={(e) => {
            setPassword(e.target.value);
            if (fieldErrors.password) setFieldErrors((f) => ({ ...f, password: undefined }));
          }}
          error={fieldErrors.password}
          hint={mode === "sign-up" ? `At least ${MIN_PASSWORD} characters.` : undefined}
          disabled={submitting}
        />

        <Button type="submit" className="mt-2 w-full" loading={submitting} loadingText={copy.submitting}>
          {copy.submit}
        </Button>
      </form>

      <p className="mt-6 text-center text-sm text-ink-2">
        {copy.switchPrompt}{" "}
        <button
          type="button"
          onClick={switchMode}
          disabled={submitting}
          className="font-medium text-primary-60 underline-offset-2 hover:underline focus-visible:underline focus-visible:outline-none"
        >
          {copy.switchAction}
        </button>
      </p>
    </div>
  );
}
