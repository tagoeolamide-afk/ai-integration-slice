import { AppHeader } from "@/components/app-header";

/**
 * Shown the instant a receipt is opened, while the server reads it. It needs its own boundary:
 * moving from the batch list to a receipt happens inside the batch's segment, where React keeps
 * the old page on screen instead of showing the batch-level loading screen.
 */
export default function Loading() {
  return (
    <>
      <AppHeader />
      <main
        aria-busy="true"
        aria-label="Loading receipt"
        className="mx-auto w-full max-w-[1040px] px-4 pb-28 pt-8 sm:px-8 sm:pt-10"
      >
        <div className="flex items-center justify-between gap-4">
          <span className="skeleton block h-4 w-28" />
          <span className="skeleton block h-8 w-24" />
        </div>
        <span className="skeleton mt-8 block h-3 w-44" />
        <span className="skeleton mt-3 block h-7 w-[min(300px,75%)]" />
        <div className="mt-8 grid gap-4 lg:grid-cols-[minmax(0,1fr)_340px] lg:items-start">
          <div className="rounded-2xl border border-line bg-surface p-5">
            <div className="grid grid-cols-1 gap-x-8 gap-y-5 sm:grid-cols-2">
              {[0, 1, 2, 3].map((i) => (
                <div key={i}>
                  <span className="skeleton block h-3 w-20" />
                  <span className="skeleton mt-2 block h-4 w-36" />
                </div>
              ))}
            </div>
            <div className="mt-6 space-y-3 border-t border-line pt-5">
              {[0, 1, 2].map((i) => (
                <div key={i} className="flex justify-between gap-4">
                  <span className="skeleton block h-3.5 w-[min(220px,55%)]" />
                  <span className="skeleton block h-3.5 w-16" />
                </div>
              ))}
            </div>
          </div>
          <div className="rounded-2xl border border-line bg-surface p-3">
            <span className="skeleton block aspect-[3/4] w-full !rounded-xl" />
          </div>
        </div>
      </main>
    </>
  );
}
