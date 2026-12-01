/**
 * Shared skeleton for every admin page. Admin routes are dynamic, so without
 * this Suspense boundary a click would wait for the server render before
 * committing. Static blocks, no shimmer: the wait is short.
 */
export default function AdminLoading() {
  return (
    <div className="flex flex-col gap-6" aria-busy="true" aria-label="Loading">
      <div className="flex flex-col gap-2">
        <div className="h-7 w-48 rounded-control bg-surface-2" />
        <div className="h-4 w-72 max-w-full rounded bg-surface" />
      </div>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="h-[92px] rounded-card border border-line bg-surface" />
        ))}
      </div>
      <div className="h-[420px] rounded-panel border border-line bg-surface" />
    </div>
  );
}
