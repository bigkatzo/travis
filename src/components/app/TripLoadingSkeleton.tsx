export function TripLoadingSkeleton() {
  const block = "motion-safe:animate-pulse bg-[#222531]";
  return (
    <div
      className="fixed inset-0 z-[105] overflow-hidden bg-[#171921] px-5 pt-[max(1.5rem,env(safe-area-inset-top))]"
      role="status"
      aria-label="Loading trip"
      aria-busy="true"
      data-trip-loading=""
    >
      <div aria-hidden="true" className="mx-auto flex w-full max-w-[960px] flex-col gap-4">
        <div className={`${block} h-[42dvh] min-h-[220px] rounded-[24px]`} />
        <div className={`${block} mt-2 h-6 w-2/5 rounded-lg`} />
        <div className={`${block} h-24 rounded-[18px]`} />
        <div className={`${block} h-24 rounded-[18px]`} />
      </div>
    </div>
  );
}
