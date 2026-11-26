"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Logo } from "@/components/ui/logo";
import { signOut } from "@/app/(auth)/actions";

const NAV = [
  { href: "/upload", label: "Upload", match: (p: string) => p.startsWith("/upload") },
  { href: "/batches", label: "Batches", match: (p: string) => p.startsWith("/batches") },
];

/** Signed-in shell header. Without `email` (loading screens) the account area is a placeholder. */
export function AppHeader({ email }: { email?: string }) {
  const pathname = usePathname();
  return (
    <header className="sticky top-0 z-30 border-b border-line bg-paper/85 backdrop-blur">
      <div className="mx-auto flex h-16 max-w-[1120px] items-center justify-between gap-4 px-4 sm:px-8">
        <div className="flex items-center gap-6 sm:gap-8">
          <Link href="/upload" className="rounded-md focus-visible:outline-2 focus-visible:outline-primary-60">
            <Logo />
          </Link>
          <nav aria-label="Main" className="flex items-center gap-1">
            {NAV.map((item) => {
              const active = item.match(pathname);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  aria-current={active ? "page" : undefined}
                  className={`rounded-lg px-3 py-1.5 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-primary-60 ${
                    active ? "bg-primary-10 text-primary-70" : "text-ink-2 hover:bg-ink/[0.04] hover:text-ink"
                  }`}
                >
                  {item.label}
                </Link>
              );
            })}
          </nav>
        </div>
        {email === undefined ? (
          <div className="flex items-center gap-3" aria-hidden="true">
            <span className="skeleton hidden h-3.5 w-40 md:block" />
            <span className="skeleton size-8 !rounded-full" />
          </div>
        ) : (
        <div className="flex items-center gap-3">
          <span className="hidden text-sm text-ink-2 md:inline">{email}</span>
          <span
            aria-hidden="true"
            className="grid size-8 place-items-center rounded-full bg-primary-20 text-[13px] font-semibold text-primary-80"
          >
            {email[0]?.toUpperCase()}
          </span>
          <form action={signOut}>
            <button
              type="submit"
              className="rounded-lg px-2.5 py-1.5 text-sm font-medium text-ink-2 hover:bg-ink/[0.04] hover:text-ink focus-visible:outline-2 focus-visible:outline-primary-60"
            >
              Sign out
            </button>
          </form>
        </div>
        )}
      </div>
    </header>
  );
}
