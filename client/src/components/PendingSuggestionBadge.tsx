export default function PendingSuggestionBadge({ count }: { count: number }) {
  if (count < 1) return null;

  return (
    <span
      className="inline-flex min-w-5 items-center justify-center rounded-full bg-red-600 px-1.5 py-0.5 text-[10px] font-bold leading-none text-white"
      role="status"
      aria-label={`${count} pending suggestions`}
    >
      {count > 99 ? "99+" : count}
    </span>
  );
}
