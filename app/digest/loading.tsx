export default function DigestLoading() {
  return (
    <div
      role="status"
      aria-label="Đang tải Hôm nay"
      className="mx-auto flex min-h-dvh w-full max-w-180 flex-col px-4 pt-[max(1.25rem,env(safe-area-inset-top))] pb-[max(1.5rem,env(safe-area-inset-bottom))] sm:px-6"
    >
      <div className="flex items-center justify-between gap-3">
        <div className="skeleton-shimmer h-8 w-32 rounded-lg" />
        <div className="skeleton-shimmer h-9 w-36 rounded-lg" />
      </div>
      <div className="skeleton-shimmer mt-3 h-4 w-48 rounded-full" />
      <div className="mt-8 space-y-4">
        <div className="skeleton-shimmer h-4 w-24 rounded-full" />
        <div className="divide-y divide-border rounded-2xl border border-border bg-card px-4">
          <div className="flex items-center justify-between py-4">
            <div className="skeleton-shimmer h-5 w-44 rounded-full" />
            <div className="skeleton-shimmer h-4 w-20 rounded-full" />
          </div>
          <div className="flex items-center justify-between py-4">
            <div className="skeleton-shimmer h-5 w-36 rounded-full" />
            <div className="skeleton-shimmer h-4 w-16 rounded-full" />
          </div>
          <div className="flex items-center justify-between py-4">
            <div className="skeleton-shimmer h-5 w-40 rounded-full" />
            <div className="skeleton-shimmer h-4 w-20 rounded-full" />
          </div>
        </div>
      </div>
      <div className="mt-auto pt-6">
        <div className="skeleton-shimmer h-11 w-full rounded-xl" />
      </div>
    </div>
  );
}
