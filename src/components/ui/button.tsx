import { forwardRef, type ButtonHTMLAttributes } from "react";
import { Spinner } from "./spinner";

type Variant = "primary" | "secondary" | "ghost";

const variants: Record<Variant, string> = {
  primary:
    "bg-primary-60 text-white hover:bg-primary-70 disabled:bg-primary-40 shadow-[inset_0_1px_0_rgb(255_255_255/0.12)]",
  secondary:
    "bg-surface text-ink border border-line hover:border-line-strong hover:bg-surface-2 disabled:text-ink-3",
  ghost: "text-ink-2 hover:text-ink hover:bg-ink/[0.04] disabled:text-ink-3",
};

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  loading?: boolean;
  /** Text shown while loading; keeps the label honest about what is happening. */
  loadingText?: string;
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = "primary", loading = false, loadingText, className = "", children, disabled, ...props },
  ref,
) {
  return (
    <button
      ref={ref}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={`inline-flex h-12 select-none items-center justify-center gap-2 rounded-xl px-5 text-[15px] font-medium
        transition-[background-color,border-color,color,transform] duration-150 ease-out
        active:scale-[0.98] disabled:cursor-not-allowed disabled:active:scale-100
        focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-60
        ${variants[variant]} ${className}`}
      {...props}
    >
      {loading && <Spinner />}
      {loading && loadingText ? loadingText : children}
    </button>
  );
});
