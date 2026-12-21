/**
 * Dashboard route-transition skeleton — shown by the App Router while a
 * dashboard page streams in, so navigation never flashes an empty frame.
 */
export default function DashboardLoading() {
  return (
    <div className="space-y-5" aria-busy="true" aria-label="Loading page">
      <div className="animate-pulse">
        <div className="h-7 w-56 rounded bg-white/[0.06]" />
        <div className="mt-2.5 h-3.5 w-80 max-w-full rounded bg-white/[0.04]" />
      </div>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="card animate-pulse p-5">
            <div className="h-3 w-24 rounded bg-white/[0.06]" />
            <div className="mt-4 h-7 w-16 rounded bg-white/[0.06]" />
            <div className="mt-3 h-3 w-32 rounded bg-white/[0.04]" />
          </div>
        ))}
      </div>
      <div className="grid gap-4 xl:grid-cols-3">
        <div className="card animate-pulse p-5 xl:col-span-2">
          <div className="h-4 w-40 rounded bg-white/[0.06]" />
          <div className="mt-5 h-48 rounded-lg bg-white/[0.04]" />
        </div>
        <div className="card animate-pulse p-5">
          <div className="h-4 w-32 rounded bg-white/[0.06]" />
          <div className="mt-5 h-48 rounded-lg bg-white/[0.04]" />
        </div>
      </div>
    </div>
  );
}
