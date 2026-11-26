export function Logo({ className = "" }: { className?: string }) {
  return (
    <span className={`inline-flex items-center gap-2 ${className}`}>
      {/* Receipt mark: a slip with a torn edge */}
      <svg width="22" height="22" viewBox="0 0 22 22" aria-hidden="true">
        <rect width="22" height="22" rx="6" fill="var(--primary-60)" />
        <path
          d="M7 5.5h8v10.25l-1.33-.9-1.34.9-1.33-.9-1.33.9-1.34-.9L7 15.75V5.5Z"
          fill="#fff"
        />
        <path d="M9 8.5h4M9 11h2.5" stroke="var(--primary-60)" strokeWidth="1.2" strokeLinecap="round" />
      </svg>
      <span className="text-[15px] font-semibold tracking-heading text-ink">Tally</span>
    </span>
  );
}
