import { Suspense } from "react";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/server/auth/session";
import { Logo } from "@/components/ui/logo";
import { SignInForm } from "./sign-in-form";
import { ProductPreview } from "./product-preview";

export const metadata: Metadata = { title: "Sign in · Tally" };


export default async function SignInPage() {
  if (await getCurrentUser()) redirect("/upload");
  return (
    <main className="grid min-h-dvh bg-paper lg:grid-cols-2">
      {/* Left: form column */}
      <section className="flex flex-col px-4 py-6 sm:px-10 sm:py-8 lg:px-[clamp(40px,8vw,86px)]">
        <Logo />
        <div className="flex flex-1 items-center py-12">
          <div className="mx-auto w-full max-w-[382px] lg:mx-0">
            <Suspense>
              <SignInForm />
            </Suspense>
          </div>
        </div>
        <p className="text-xs text-ink-3">
          Receipts you upload are processed by an AI model to extract expense data.
        </p>
      </section>

      {/* Right: inset rounded panel */}
      <div className="hidden p-[30px] pl-0 lg:block">
        <ProductPreview />
      </div>
    </main>
  );
}
