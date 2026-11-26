import { AppHeader } from "@/components/app-header";

/**
 * Shown the instant a batch page is opened, while the server reads the batch. Without it the
 * previous page stays on screen with no sign that anything happened.
 */
export default function Loading() {
  return (
    <>
      <AppHeader />
      <main
        aria-busy="true"
        aria-label="Loading batch"
        className="mx-auto w-full max-w-[860px] px-4 pb-28 pt-10 sm:px-8 sm:pt-14"
      >
        <span className="skeleton block h-3 w-40" />
        <span className="skeleton mt-3 block h-7 w-[min(320px,80%)]" />
        <span className="skeleton mt-3 block h-4 w-[min(440px,90%)]" />
        <div className="mt-8 rounded-2xl border border-line bg-surface p-5">
          <span className="skeleton block h-2 w-full" />
          <div className="mt-5 flex gap-8">
            {[0, 1, 2, 3].map((i) => (
              <span key={i} className="skeleton block h-9 w-14" />
            ))}
          </div>
        </div>
        <ul className="mt-4 divide-y divide-line overflow-hidden rounded-2xl border border-line bg-surface">
          {[0, 1, 2].map((i) => (
            <li key={i} className="flex items-center gap-3 px-4 py-3.5 sm:px-5">
              <span className="skeleton size-10 shrink-0" />
              <div className="flex-1">
                <span className="skeleton block h-3.5 w-[min(240px,60%)]" />
                <span className="skeleton mt-2 block h-3 w-[min(180px,45%)]" />
              </div>
              <span className="skeleton h-6 w-16 !rounded-full" />
            </li>
          ))}
        </ul>
      </main>
    </>
  );
}
