"use client";

import { forwardRef, useId, useState, type InputHTMLAttributes, type ReactNode } from "react";

interface TextFieldProps extends Omit<InputHTMLAttributes<HTMLInputElement>, "id"> {
  label: string;
  error?: string;
  hint?: string;
  /** Right-aligned element on the label row, e.g. "Forgot password?" */
  labelAside?: ReactNode;
}

export const TextField = forwardRef<HTMLInputElement, TextFieldProps>(function TextField(
  { label, error, hint, labelAside, type = "text", className = "", ...props },
  ref,
) {
  const id = useId();
  const describedBy = error ? `${id}-error` : hint ? `${id}-hint` : undefined;
  const isPassword = type === "password";
  const [reveal, setReveal] = useState(false);

  return (
    <div className={className}>
      <div className="mb-1.5 flex items-baseline justify-between">
        <label htmlFor={id} className="text-[13px] font-medium text-ink">
          {label}
        </label>
        {labelAside}
      </div>
      <div className="relative">
        <input
          ref={ref}
          id={id}
          type={isPassword && reveal ? "text" : type}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy}
          className={`h-12 w-full rounded-xl border bg-surface px-3.5 text-[15px] text-ink outline-none
            transition-[border-color,box-shadow] duration-150 placeholder:text-ink-3 
            ${isPassword ? "pr-12" : ""}
            ${
              error
                ? "border-danger/60 focus:border-danger focus:shadow-[0_0_0_3px_rgb(180_35_24/0.12)]"
                : "border-line hover:border-line-strong focus:border-primary-60 focus:shadow-[0_0_0_3px_rgb(31_96_216/0.16)]"
            }`}
          {...props}
        />
        {isPassword && (
          <button
            type="button"
            onClick={() => setReveal((r) => !r)}
            aria-label={reveal ? "Hide password" : "Show password"}
            title={reveal ? "Hide password" : "Show password"}
            className="absolute inset-y-1.5 right-1.5 grid w-9 place-items-center rounded-lg text-ink-3 transition-colors
              hover:bg-ink/[0.04] hover:text-ink focus-visible:outline-2 focus-visible:outline-primary-60"
          >
            {reveal ? <EyeOffIcon /> : <EyeIcon />}
          </button>
        )}
      </div>
      {error ? (
        <p id={`${id}-error`} className="mt-1.5 text-[13px] text-danger">
          {error}
        </p>
      ) : hint ? (
        <p id={`${id}-hint`} className="mt-1.5 text-[13px] text-ink-3">
          {hint}
        </p>
      ) : null}
    </div>
  );
});

function EyeIcon() {
  return (
    <svg className="size-[18px]" viewBox="0 0 20 20" fill="none" aria-hidden="true">
      <path
        d="M1.75 10S4.75 4.25 10 4.25 18.25 10 18.25 10 15.25 15.75 10 15.75 1.75 10 1.75 10Z"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
      <circle cx="10" cy="10" r="2.75" stroke="currentColor" strokeWidth="1.5" />
    </svg>
  );
}

function EyeOffIcon() {
  return (
    <svg className="size-[18px]" viewBox="0 0 20 20" fill="none" aria-hidden="true">
      <path
        d="M8.2 4.45A8 8 0 0 1 10 4.25c5.25 0 8.25 5.75 8.25 5.75a14.6 14.6 0 0 1-2.1 2.85M5.3 5.85C3.05 7.4 1.75 10 1.75 10S4.75 15.75 10 15.75a7.7 7.7 0 0 0 4.1-1.2"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path d="M8.05 8.1a2.75 2.75 0 0 0 3.85 3.85" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
      <path d="M2.75 2.75l14.5 14.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  );
}
