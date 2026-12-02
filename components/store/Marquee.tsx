const ITEMS = [
  "Wear your cravings",
  "Snacks to your room",
  "Pickup is free",
  "Midnight cravings, delivered",
];

/**
 * The shop's promises in one quiet line. It used to scroll forever; a still
 * line reads faster and doesn't pull the eye away from the products.
 */
export function Marquee() {
  return (
    <div className="no-scrollbar overflow-x-auto border-b border-line bg-surface-2">
      <p className="mx-auto flex w-max items-center gap-3 px-4 py-2 text-xs text-fg-2">
        {ITEMS.map((t, i) => (
          <span key={t} className="flex items-center gap-3 whitespace-nowrap">
            {i > 0 && <span aria-hidden className="size-1 rounded-full bg-fg-3" />}
            {t}
          </span>
        ))}
      </p>
    </div>
  );
}
