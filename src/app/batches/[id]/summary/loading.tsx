import { AppHeader } from "@/components/app-header";

/** Shown the instant the summary is opened from the batch page (see the receipt loading screen for why it needs its own). */
export default function Loading() {
  return (
    <>
      <AppHeader />
      <main
        aria-busy="true"
        aria-label="Loading summary"
        className="mx-auto w-full max-w-[860px] px-4 pb-28 pt-8 sm:px-8 sm:pt-10"
      >
        <span className="skeleton block h-4 w-28" />
        <span className="skeleton mt-8 block h-7 w-[min(280px,70%)]" />
        <span className="skeleton mt-3 block h-4 w-[min(460px,90%)]" />
        <div className="mt-8 grid grid-cols-2 gap-px overflow-hidden rounded-2xl border border-line bg-line sm:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="bg-surface p-4">
              <span className="skeleton block h-3 w-16" />
              <span className="skeleton mt-2 block h-6 w-24" />
            </div>
          ))}
        </div>
        <div className="mt-4 rounded-2xl border border-line bg-surface p-5">
          <span className="skeleton block h-4 w-40" />
          <span className="skeleton mt-4 block h-3.5 w-full" />
          <span className="skeleton mt-2.5 block h-3.5 w-[92%]" />
          <span className="skeleton mt-2.5 block h-3.5 w-[70%]" />
        </div>
      </main>
    </>
  );
}
